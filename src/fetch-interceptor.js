import { detectFailureStatus } from './failure-detector.js';
import { fetchWithRetry } from './retry.js';

/** @typedef {import('./settings.js').RetrySettings} RetrySettings */
/** @typedef {ReturnType<typeof import('./notifier.js').createRetryNotifier>} RetryNotifier */

const GENERATE_PATH = '/api/backends/chat-completions/generate';
const INSTALLED = Symbol.for('tt-auto-retry.fetch-interceptor');

/**
 * Wraps `target.fetch` so chat completion requests are retried according to the settings.
 * Every other request, and every request while the extension is disabled, goes straight through.
 *
 * @param {object} options
 * @param {{ fetch: typeof fetch, location: { href: string, origin: string } }} options.target
 * @param {() => RetrySettings} options.getSettings Read once per request.
 * @param {() => RetryNotifier} options.createNotifier Creates the notifier of one request.
 */
export function installFetchInterceptor({ target, getSettings, createNotifier }) {
    // A second wrapper would multiply the retries of the first.
    if (target[INSTALLED]) {
        return;
    }
    target[INSTALLED] = true;

    const innerFetch = target.fetch.bind(target);

    target.fetch = function autoRetryFetch(input, init) {
        const settings = getSettings();
        if (!settings.enabled || !isReplayableGenerateRequest(input, init, target.location)) {
            return innerFetch(input, init);
        }

        const request = input instanceof Request ? input : null;
        return fetchGenerateWithRetry({
            // A Request body can be read once, so each attempt sends its own clone.
            send: () => innerFetch(request ? request.clone() : input, init),
            signal: init?.signal ?? request?.signal ?? null,
            settings,
            notifier: createNotifier(),
        });
    };
}

/**
 * @param {object} options
 * @param {() => Promise<Response>} options.send
 * @param {AbortSignal | null} options.signal
 * @param {RetrySettings} options.settings
 * @param {RetryNotifier} options.notifier
 * @returns {Promise<Response>}
 */
async function fetchGenerateWithRetry({ send, signal, settings, notifier }) {
    const { maxRetries, retryDelaySeconds } = settings;

    try {
        const { response, retries, failureStatus, exhausted } = await fetchWithRetry({
            send,
            detectFailureStatus,
            signal,
            policy: {
                maxRetries,
                delayMs: retryDelaySeconds * 1000,
                statusCodes: [...settings.retryStatusCodes],
            },
            onRetry: ({ failureStatus: status, retry }) => {
                notifier.retrying({ status, retry, maxRetries, delaySeconds: retryDelaySeconds });
            },
        });

        if (exhausted) {
            notifier.exhausted({ status: failureStatus, retries });
        } else if (retries > 0 && failureStatus === null) {
            notifier.succeeded(retries);
        }

        return response;
    } finally {
        notifier.dismissProgress();
    }
}

function isReplayableGenerateRequest(input, init, location) {
    const request = input instanceof Request ? input : null;
    const method = init?.method ?? request?.method ?? 'GET';
    if (method.toUpperCase() !== 'POST') {
        return false;
    }

    // A stream body is consumed by the first attempt and cannot be sent again.
    if (init?.body instanceof ReadableStream) {
        return false;
    }

    const url = resolveUrl(request ? request.url : input, location.href);
    return url !== null && url.origin === location.origin && url.pathname === GENERATE_PATH;
}

/** @returns {URL | null} null for input that fetch itself will reject. */
function resolveUrl(value, base) {
    try {
        return new URL(value, base);
    } catch {
        return null;
    }
}
