import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { detectFailureStatus } from '../src/failure-detector.js';
import {
    DONE,
    UPSTREAM_429,
    chunkedSseResponse,
    completion,
    encodeFrame,
    errorCompletion,
    jsonResponse,
    labelled,
    sseResponse,
    streamFrame,
} from './fixtures.mjs';

describe('non-streaming responses', () => {
    it('reports the status embedded in a TauriTavern error completion', async () => {
        const response = jsonResponse(errorCompletion(labelled(UPSTREAM_429)));
        assert.equal(await detectFailureStatus(response), 429);
    });

    it('accepts a localized error label', async () => {
        const response = jsonResponse(errorCompletion(labelled(UPSTREAM_429, 'API 错误')));
        assert.equal(await detectFailureStatus(response), 429);
    });

    it('reports other embedded statuses', async () => {
        const text = labelled('Vertex AI endpoint failed with status 503: The model is overloaded.');
        assert.equal(await detectFailureStatus(jsonResponse(errorCompletion(text))), 503);
    });

    it('does not report a normal completion', async () => {
        assert.equal(await detectFailureStatus(jsonResponse(completion('Hello there.'))), null);
    });

    it('does not report a reply that only mentions the failure text', async () => {
        const quoted = `The log said: ${UPSTREAM_429}`;
        assert.equal(await detectFailureStatus(jsonResponse(completion(quoted))), null);

        const laterLine = `[Note]\nsecond line\n${UPSTREAM_429}`;
        assert.equal(await detectFailureStatus(jsonResponse(completion(laterLine))), null);
    });

    it('does not report an error completion without an upstream status', async () => {
        const text = labelled('Google AI Studio: API key not valid.');
        assert.equal(await detectFailureStatus(jsonResponse(errorCompletion(text))), null);
    });

    it('leaves the response unread', async () => {
        const body = errorCompletion(labelled(UPSTREAM_429));
        const response = jsonResponse(body);
        await detectFailureStatus(response);
        assert.deepEqual(await response.json(), body);
    });
});

describe('streaming responses', () => {
    for (const [format, frame] of Object.entries(streamFrame)) {
        it(`reports the status in a ${format} error frame`, async () => {
            const response = sseResponse(frame(labelled(UPSTREAM_429)), DONE);
            assert.equal(await detectFailureStatus(response), 429);
        });
    }

    it('does not report a normal stream', async () => {
        const response = sseResponse(streamFrame.gemini('Hello'), streamFrame.gemini(' there'), DONE);
        assert.equal(await detectFailureStatus(response), null);
    });

    it('does not report a failure that follows content', async () => {
        const response = sseResponse(
            streamFrame.gemini('Hello'),
            streamFrame.gemini(labelled(UPSTREAM_429)),
            DONE,
        );
        assert.equal(await detectFailureStatus(response), null);
    });

    it('does not report an empty stream', async () => {
        assert.equal(await detectFailureStatus(sseResponse(DONE)), null);
        assert.equal(await detectFailureStatus(chunkedSseResponse([])), null);
    });

    it('decides on the first event without waiting for the stream to end', async () => {
        const response = chunkedSseResponse([encodeFrame(streamFrame.gemini('Hello'))], { close: false });
        assert.equal(await detectFailureStatus(response), null);
        await response.body.cancel();
    });

    it('reads an event split across chunks', async () => {
        const text = encodeFrame(streamFrame.gemini(labelled(UPSTREAM_429))) + encodeFrame(DONE);
        const middle = Math.floor(text.length / 3);
        const response = chunkedSseResponse([text.slice(0, middle), text.slice(middle, middle * 2), text.slice(middle * 2)]);
        assert.equal(await detectFailureStatus(response), 429);
    });

    it('reads CRLF line endings and skips events without data', async () => {
        const frame = JSON.stringify(streamFrame.openai(labelled(UPSTREAM_429)));
        const response = chunkedSseResponse([`: keep-alive\r\n\r\nevent: message\r\ndata: ${frame}\r\n\r\n`]);
        assert.equal(await detectFailureStatus(response), 429);
    });

    it('leaves the stream unread', async () => {
        const frames = [streamFrame.claude(labelled(UPSTREAM_429)), DONE];
        const response = sseResponse(...frames);
        await detectFailureStatus(response);
        assert.equal(await response.text(), frames.map(encodeFrame).join(''));
    });

    it('rejects when the stream fails before the first event', async () => {
        const failure = new DOMException('The operation was aborted.', 'AbortError');
        const body = new ReadableStream({
            start(controller) {
                controller.error(failure);
            },
        });
        const response = new Response(body, { headers: { 'content-type': 'text/event-stream' } });
        await assert.rejects(detectFailureStatus(response), { name: 'AbortError' });
    });
});

describe('responses with an error status', () => {
    it('reports the status embedded in a TauriTavern quiet-request error', async () => {
        const response = jsonResponse({ error: { message: UPSTREAM_429 } }, 502);
        assert.equal(await detectFailureStatus(response), 429);
    });

    it('reports the HTTP status when the body has no embedded status', async () => {
        assert.equal(await detectFailureStatus(jsonResponse({ error: { message: 'Too Many Requests' } }, 429)), 429);
        assert.equal(await detectFailureStatus(new Response('Bad Gateway', { status: 502 })), 502);
        assert.equal(await detectFailureStatus(new Response(null, { status: 503 })), 503);
    });

    it('reports the status embedded in a plain-text body', async () => {
        assert.equal(await detectFailureStatus(new Response(UPSTREAM_429, { status: 500 })), 429);
    });

    it('leaves the response unread', async () => {
        const response = jsonResponse({ error: { message: UPSTREAM_429 } }, 502);
        await detectFailureStatus(response);
        assert.deepEqual(await response.json(), { error: { message: UPSTREAM_429 } });
    });
});
