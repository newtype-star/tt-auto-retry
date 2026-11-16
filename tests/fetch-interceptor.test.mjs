import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { installFetchInterceptor } from '../src/fetch-interceptor.js';
import { DONE, UPSTREAM_429, completion, errorCompletion, jsonResponse, labelled, sseResponse, streamFrame } from './fixtures.mjs';

const ORIGIN = 'http://localhost';
const GENERATE_URL = '/api/backends/chat-completions/generate';
const SETTINGS = Object.freeze({ enabled: true, maxRetries: 3, retryDelaySeconds: 0, retryStatusCodes: [429] });

const rateLimited = () => jsonResponse(errorCompletion(labelled(UPSTREAM_429)));
const succeeded = () => jsonResponse(completion('Hello'));

/** A window stand-in whose fetch answers with the scripted responses in order. */
function createHarness(responses, settings = SETTINGS) {
    const calls = [];
    const notifications = [];
    const record = (name) => (payload) => notifications.push(payload === undefined ? [name] : [name, payload]);
    const target = {
        location: new URL(`${ORIGIN}/`),
        fetch: async (input, init) => {
            calls.push({ input, init });
            return responses[calls.length - 1]();
        },
    };

    installFetchInterceptor({
        target,
        getSettings: () => settings,
        createNotifier: () => ({
            retrying: record('retrying'),
            succeeded: record('succeeded'),
            exhausted: record('exhausted'),
            dismissProgress: record('dismissProgress'),
        }),
    });

    return { target, calls, notifications };
}

const post = (body = '{}') => ({ method: 'POST', body });

describe('installFetchInterceptor', () => {
    it('retries a rate-limited generate request and returns the successful response', async () => {
        const { target, calls, notifications } = createHarness([rateLimited, rateLimited, succeeded]);

        const response = await target.fetch(GENERATE_URL, post('{"stream":false}'));

        assert.deepEqual(await response.json(), completion('Hello'));
        assert.equal(calls.length, 3);
        assert.ok(calls.every((call) => call.input === GENERATE_URL && call.init.body === '{"stream":false}'));
        assert.deepEqual(notifications, [
            ['retrying', { status: 429, retry: 1, maxRetries: 3, delaySeconds: 0 }],
            ['retrying', { status: 429, retry: 2, maxRetries: 3, delaySeconds: 0 }],
            ['succeeded', 2],
            ['dismissProgress'],
        ]);
    });

    it('retries a rate-limited streaming request', async () => {
        const failedStream = () => sseResponse(streamFrame.gemini(labelled(UPSTREAM_429)), DONE);
        const stream = () => sseResponse(streamFrame.gemini('Hello'), DONE);
        const { target, calls } = createHarness([failedStream, stream]);

        const response = await target.fetch(GENERATE_URL, post('{"stream":true}'));

        assert.equal(calls.length, 2);
        assert.match(await response.text(), /"text":"Hello"/);
    });

    it('returns the last failure once the retries are used up', async () => {
        const { target, calls, notifications } = createHarness([rateLimited, rateLimited, rateLimited, rateLimited]);

        const response = await target.fetch(GENERATE_URL, post());

        assert.equal(calls.length, SETTINGS.maxRetries + 1);
        assert.deepEqual(await response.json(), errorCompletion(labelled(UPSTREAM_429)));
        assert.deepEqual(notifications.slice(-2), [
            ['exhausted', { status: 429, retries: 3 }],
            ['dismissProgress'],
        ]);
    });

    it('sends a successful request once and stays silent', async () => {
        const { target, calls, notifications } = createHarness([succeeded]);

        await target.fetch(GENERATE_URL, post());

        assert.equal(calls.length, 1);
        assert.deepEqual(notifications, [['dismissProgress']]);
    });

    it('dismisses the progress toast when the request is aborted while waiting', async () => {
        const controller = new AbortController();
        const { target, calls, notifications } = createHarness(
            [rateLimited, succeeded],
            { ...SETTINGS, retryDelaySeconds: 60 },
        );

        const pending = target.fetch(GENERATE_URL, { ...post(), signal: controller.signal });
        setImmediate(() => controller.abort());

        await assert.rejects(pending, { name: 'AbortError' });
        assert.equal(calls.length, 1);
        assert.deepEqual(notifications.at(-1), ['dismissProgress']);
    });

    it('retries a Request object by sending a fresh clone each time', async () => {
        const { target, calls } = createHarness([rateLimited, succeeded]);
        const request = new Request(`${ORIGIN}${GENERATE_URL}`, post('{"n":1}'));

        await target.fetch(request);

        assert.equal(calls.length, 2);
        assert.deepEqual(await Promise.all(calls.map((call) => call.input.text())), ['{"n":1}', '{"n":1}']);
    });

    it('passes other requests straight through', async () => {
        const passThrough = [
            ['/api/chats/get', post()],
            [GENERATE_URL, { method: 'GET' }],
            [GENERATE_URL, undefined],
            [`https://example.com${GENERATE_URL}`, post()],
            ['http://[invalid', post()],
        ];

        for (const [input, init] of passThrough) {
            const { target, calls, notifications } = createHarness([rateLimited, succeeded]);
            const response = await target.fetch(input, init);

            assert.deepEqual(await response.json(), errorCompletion(labelled(UPSTREAM_429)), String(input));
            assert.deepEqual(calls, [{ input, init }]);
            assert.deepEqual(notifications, []);
        }
    });

    it('passes a request with a stream body through, since it cannot be sent again', async () => {
        const { target, calls } = createHarness([rateLimited, succeeded]);

        await target.fetch(GENERATE_URL, { method: 'POST', body: new ReadableStream(), duplex: 'half' });

        assert.equal(calls.length, 1);
    });

    it('passes everything through while disabled', async () => {
        const { target, calls, notifications } = createHarness([rateLimited, succeeded], { ...SETTINGS, enabled: false });

        await target.fetch(GENERATE_URL, post());

        assert.equal(calls.length, 1);
        assert.deepEqual(notifications, []);
    });

    it('reads the settings again for each request', async () => {
        const settings = { ...SETTINGS, enabled: false };
        const { target, calls } = createHarness([rateLimited, rateLimited, succeeded], settings);

        await target.fetch(GENERATE_URL, post());
        settings.enabled = true;
        await target.fetch(GENERATE_URL, post());

        assert.equal(calls.length, 3);
    });

    it('installs only once per target', async () => {
        const { target, calls } = createHarness([rateLimited, rateLimited, rateLimited, rateLimited, succeeded]);
        installFetchInterceptor({
            target,
            getSettings: () => SETTINGS,
            createNotifier: () => assert.fail('a second interceptor must not be installed'),
        });

        await target.fetch(GENERATE_URL, post());

        assert.equal(calls.length, SETTINGS.maxRetries + 1);
    });
});
