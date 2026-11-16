/**
 * @typedef {object} RetryPolicy
 * @property {number} maxRetries Retries allowed after the first attempt.
 * @property {number} delayMs Wait before each retry.
 * @property {readonly number[]} statusCodes Failure statuses that trigger a retry.
 */

/**
 * @typedef {object} RetryOutcome
 * @property {Response} response The response of the last attempt, unread.
 * @property {number} retries Retries performed.
 * @property {number | null} failureStatus Failure status of the last attempt; null when it is not a failure.
 * @property {boolean} exhausted True when the last attempt still failed with a retryable status.
 */

/**
 * Sends a request and sends it again while it fails with a retryable status.
 *
 * @param {object} options
 * @param {() => Promise<Response>} options.send Sends one attempt.
 * @param {(response: Response) => Promise<number | null>} options.detectFailureStatus
 * @param {RetryPolicy} options.policy
 * @param {AbortSignal | null} options.signal Aborting it ends the wait between attempts.
 * @param {(event: { failureStatus: number, retry: number }) => void} options.onRetry Called before each wait.
 * @returns {Promise<RetryOutcome>}
 */
export async function fetchWithRetry({ send, detectFailureStatus, policy, signal, onRetry }) {
    for (let retries = 0; ; retries += 1) {
        const response = await send();
        const failureStatus = await detectFailureStatus(response);
        const retryable = failureStatus !== null && policy.statusCodes.includes(failureStatus);

        if (!retryable || retries === policy.maxRetries) {
            return { response, retries, failureStatus, exhausted: retryable };
        }

        await response.body?.cancel();
        onRetry({ failureStatus, retry: retries + 1 });
        await sleep(policy.delayMs, signal);
    }
}

/**
 * @param {number} ms
 * @param {AbortSignal | null} signal
 * @returns {Promise<void>} Rejects with an AbortError as soon as the signal aborts.
 */
export function sleep(ms, signal) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(createAbortError());
            return;
        }

        const onAbort = () => {
            clearTimeout(timer);
            reject(createAbortError());
        };
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
        }, ms);

        signal?.addEventListener('abort', onAbort, { once: true });
    });
}

/** The error an aborted fetch rejects with, so callers treat an aborted wait the same way. */
function createAbortError() {
    return new DOMException('The operation was aborted.', 'AbortError');
}
