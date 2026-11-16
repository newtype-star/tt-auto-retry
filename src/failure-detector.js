/**
 * Recognizes a failed chat completion response and reports the upstream HTTP status behind it.
 *
 * TauriTavern does not expose the upstream status as the HTTP status of its generate route. Its
 * backend formats the failure as "<Provider> endpoint failed with status <code>: <message>", and the
 * route delivers that text in one of three forms:
 *   - quiet requests:         HTTP 502 with `{ error: { message } }`
 *   - non-streaming requests: HTTP 200 completion whose assistant text is "[API Error]\n<message>"
 *   - streaming requests:     HTTP 200 event stream whose first frame carries that assistant text
 * The "[API Error]" label is localized, so only its bracketed shape is matched. Where the text sits
 * inside the JSON depends on the provider format, so every string in the payload is examined.
 *
 * Plain SillyTavern reports a failure through the HTTP status itself; that status is used when the
 * body carries no embedded one.
 */

const STATUS_PHRASE = String.raw`[^\n]*\bendpoint failed with status (\d{3})\b`;
const ERROR_MESSAGE = new RegExp(`^${STATUS_PHRASE}`);
const LABELLED_ERROR_MESSAGE = new RegExp(String.raw`^\[[^\]\n]+\]\n${STATUS_PHRASE}`);

const EVENT_BOUNDARY = /\r\n\r\n|\n\n|\r\r/;
const LINE_BREAK = /\r\n|\n|\r/;
const DATA_FIELD = 'data:';

/**
 * Reads from a clone, so the response stays unread for its consumer. For a stream, only the first
 * event is read: a failure that arrives after content has started is not reported.
 *
 * @param {Response} response
 * @returns {Promise<number | null>} The upstream status of the failure, or null for a response that
 * is not a recognized failure.
 */
export async function detectFailureStatus(response) {
    if (!response.ok) {
        const body = await response.clone().text();
        return findStatus(parseJson(body) ?? body, ERROR_MESSAGE) ?? response.status;
    }

    if (response.body === null) {
        return null;
    }

    const payload = isEventStream(response)
        ? await readFirstEventData(response.clone().body)
        : await response.clone().text();
    return findStatus(parseJson(payload), LABELLED_ERROR_MESSAGE);
}

function isEventStream(response) {
    return (response.headers.get('content-type') ?? '').includes('text/event-stream');
}

/** @returns {unknown} The parsed value, or undefined when the text is not JSON. */
function parseJson(text) {
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}

/**
 * Finds the first string in a JSON value that matches the pattern and returns its captured status.
 *
 * @param {unknown} value
 * @param {RegExp} pattern
 * @returns {number | null}
 */
function findStatus(value, pattern) {
    if (typeof value === 'string') {
        const match = pattern.exec(value);
        return match ? Number(match[1]) : null;
    }

    if (value === null || typeof value !== 'object') {
        return null;
    }

    for (const child of Object.values(value)) {
        const status = findStatus(child, pattern);
        if (status !== null) {
            return status;
        }
    }

    return null;
}

/**
 * Reads the data of the first server-sent event that has any, then stops reading.
 *
 * @param {ReadableStream<Uint8Array>} stream
 * @returns {Promise<string>} Empty when the stream ends without a data event.
 */
async function readFirstEventData(stream) {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
        for (;;) {
            const { done, value } = await reader.read();
            buffer += decoder.decode(value, { stream: !done });

            for (let boundary; (boundary = EVENT_BOUNDARY.exec(buffer)) !== null;) {
                const data = eventData(buffer.slice(0, boundary.index));
                if (data !== null) {
                    return data;
                }
                buffer = buffer.slice(boundary.index + boundary[0].length);
            }

            if (done) {
                return eventData(buffer) ?? '';
            }
        }
    } finally {
        // Cancelling rejects only when the stream has already failed, and read() reports that failure.
        reader.cancel().catch(() => {});
    }
}

/** @returns {string | null} The data of one event block, or null when the block has no data field. */
function eventData(block) {
    const dataLines = block.split(LINE_BREAK).filter((line) => line.startsWith(DATA_FIELD));
    if (dataLines.length === 0) {
        return null;
    }

    return dataLines.map((line) => line.slice(DATA_FIELD.length).replace(/^ /, '')).join('\n');
}
