/** @typedef {import('./messages.js').MessageFormatter} MessageFormatter */

/** Stays on screen until dismissed, because a wait can outlast the default toast timeout. */
const STICKY = Object.freeze({ timeOut: 0, extendedTimeOut: 0 });

/**
 * Reports the retry progress of one request as toasts.
 *
 * @param {{ info: Function, success: Function, warning: Function, clear: Function }} toastr
 * @param {MessageFormatter} message
 */
export function createRetryNotifier(toastr, message) {
    let progressToast = null;

    function dismissProgress() {
        if (progressToast !== null) {
            toastr.clear(progressToast);
            progressToast = null;
        }
    }

    return {
        /** @param {{ status: number, retry: number, maxRetries: number, delaySeconds: number }} event */
        retrying({ status, retry, maxRetries, delaySeconds }) {
            dismissProgress();
            const text = delaySeconds > 0
                ? message('retrying', status, retry, maxRetries, delaySeconds)
                : message('retrying_now', status, retry, maxRetries);
            progressToast = toastr.info(text, message('title'), STICKY);
        },

        /** @param {number} retries */
        succeeded(retries) {
            toastr.success(message('succeeded', retries), message('title'));
        },

        /** @param {{ status: number, retries: number }} event */
        exhausted({ status, retries }) {
            toastr.warning(message('exhausted', retries, status), message('title'));
        },

        dismissProgress,
    };
}
