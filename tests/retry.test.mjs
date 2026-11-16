import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { fetchWithRetry, sleep } from '../src/retry.js';

const POLICY = Object.freeze({ maxRetries: 3, delayMs: 0, statusCodes: [429] });

/** Sends the scripted statuses in order; null stands for a successful response. */
function scriptedRequest(statuses) {
    const sent = [];
    return {
        sent,
        send: async () => {
            const response = new Response(`attempt ${sent.length + 1}`, { status: statuses[sent.length] ?? 200 });
            sent.push(response);
            return response;
        },
        detectFailureStatus: async (response) => (response.ok ? null : response.status),
    };
}

function run(request, overrides = {}) {
    const retryEvents = [];
    const outcome = fetchWithRetry({
        send: request.send,
        detectFailureStatus: request.detectFailureStatus,
        policy: POLICY,
        signal: null,
        onRetry: (event) => retryEvents.push(event),
        ...overrides,
    });
    return { outcome, retryEvents };
}

describe('fetchWithRetry', () => {
    it('returns a successful first attempt without retrying', async () => {
        const request = scriptedRequest([200]);
        const { outcome, retryEvents } = run(request);

        assert.deepEqual(
            { ...(await outcome), response: undefined },
            { response: undefined, retries: 0, failureStatus: null, exhausted: false },
        );
        assert.equal(request.sent.length, 1);
        assert.deepEqual(retryEvents, []);
    });

    it('retries until an attempt succeeds and returns that response unread', async () => {
        const request = scriptedRequest([429, 429, 200]);
        const { outcome, retryEvents } = run(request);
        const { response, retries, failureStatus, exhausted } = await outcome;

        assert.equal(await response.text(), 'attempt 3');
        assert.deepEqual({ retries, failureStatus, exhausted }, { retries: 2, failureStatus: null, exhausted: false });
        assert.deepEqual(retryEvents, [
            { failureStatus: 429, retry: 1 },
            { failureStatus: 429, retry: 2 },
        ]);
    });

    it('stops after the allowed retries and returns the last failure unread', async () => {
        const request = scriptedRequest([429, 429, 429, 429, 429]);
        const { outcome } = run(request);
        const { response, retries, failureStatus, exhausted } = await outcome;

        assert.equal(request.sent.length, POLICY.maxRetries + 1);
        assert.equal(await response.text(), 'attempt 4');
        assert.deepEqual({ retries, failureStatus, exhausted }, { retries: 3, failureStatus: 429, exhausted: true });
    });

    it('does not retry a failure whose status is not configured', async () => {
        const request = scriptedRequest([500]);
        const { outcome } = run(request);
        const { retries, failureStatus, exhausted } = await outcome;

        assert.equal(request.sent.length, 1);
        assert.deepEqual({ retries, failureStatus, exhausted }, { retries: 0, failureStatus: 500, exhausted: false });
    });

    it('stops retrying when a later attempt fails with a status that is not configured', async () => {
        const request = scriptedRequest([429, 400]);
        const { outcome } = run(request);
        const { retries, failureStatus, exhausted } = await outcome;

        assert.deepEqual({ retries, failureStatus, exhausted }, { retries: 1, failureStatus: 400, exhausted: false });
    });

    it('releases the body of every response it retries', async () => {
        const request = scriptedRequest([429, 429, 200]);
        const { outcome } = run(request);
        await outcome;

        const [first, second, last] = request.sent;
        await assert.rejects(first.text());
        await assert.rejects(second.text());
        assert.equal(last.bodyUsed, false);
    });

    it('rejects with an AbortError and sends nothing more when aborted during the wait', async () => {
        const request = scriptedRequest([429, 200]);
        const controller = new AbortController();
        const { outcome } = run(request, {
            policy: { ...POLICY, delayMs: 60_000 },
            signal: controller.signal,
            onRetry: () => controller.abort(),
        });

        await assert.rejects(outcome, { name: 'AbortError' });
        assert.equal(request.sent.length, 1);
    });

    it('propagates a failure of the request itself', async () => {
        const failure = new TypeError('network down');
        const { outcome } = run(scriptedRequest([]), { send: () => Promise.reject(failure) });
        await assert.rejects(outcome, failure);
    });
});

describe('sleep', () => {
    it('resolves after the delay', async () => {
        await sleep(1, null);
    });

    it('rejects at once when the signal is already aborted', async () => {
        await assert.rejects(sleep(60_000, AbortSignal.abort()), { name: 'AbortError' });
    });
});
