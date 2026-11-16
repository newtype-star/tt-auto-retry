// Response shapes produced by TauriTavern's generate route (src/tauri/main/routes/ai-routes.js)
// when the upstream provider answers with an HTTP error.

export const UPSTREAM_429 = 'Google AI Studio endpoint failed with status 429: Resource has been exhausted (e.g. check quota).';

export const labelled = (message, label = 'API Error') => `[${label}]\n${message}`;

const JSON_HEADERS = { 'content-type': 'application/json' };
const SSE_HEADERS = { 'content-type': 'text/event-stream; charset=utf-8' };

export function jsonResponse(body, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

/** A complete event stream: each frame becomes one `data:` event. */
export function sseResponse(...frames) {
    return new Response(frames.map(encodeFrame).join(''), { headers: SSE_HEADERS });
}

/** An event stream delivered in the given text chunks; stays open unless `close` is set. */
export function chunkedSseResponse(chunks, { close = true } = {}) {
    const encoder = new TextEncoder();
    const body = new ReadableStream({
        start(controller) {
            for (const chunk of chunks) {
                controller.enqueue(encoder.encode(chunk));
            }
            if (close) {
                controller.close();
            }
        },
    });
    return new Response(body, { headers: SSE_HEADERS });
}

export function encodeFrame(frame) {
    return `data: ${typeof frame === 'string' ? frame : JSON.stringify(frame)}\n\n`;
}

export function errorCompletion(text) {
    return {
        id: 'tauritavern-error-1763340000',
        object: 'chat.completion',
        model: 'gemini-2.5-pro',
        choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    };
}

export function completion(text) {
    return {
        id: 'chatcmpl-1',
        object: 'chat.completion',
        model: 'gemini-2.5-pro',
        choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
    };
}

/** Stream frames in the provider formats the route emits. */
export const streamFrame = Object.freeze({
    gemini: (text) => ({ candidates: [{ index: 0, content: { parts: [{ text }] } }] }),
    claude: (text) => ({ delta: { text } }),
    cohere: (text) => ({ type: 'content-delta', delta: { message: { content: { text } } } }),
    openai: (text) => ({
        id: 'chunk-1',
        object: 'chat.completion.chunk',
        model: 'gpt',
        choices: [{ index: 0, delta: { content: text }, finish_reason: null }],
    }),
});

export const DONE = '[DONE]';
