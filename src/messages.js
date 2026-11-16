/**
 * English source text of every message produced in code. `${n}` marks the n-th value.
 * Translations live in locales/*.json under `tt_auto_retry.<key>`, next to the panel texts that
 * settings.html references through `data-i18n`.
 */
export const MESSAGES = Object.freeze({
    title: 'Auto Retry',
    retrying: 'API returned ${0}. Retry ${1}/${2} in ${3}s.',
    retrying_now: 'API returned ${0}. Retrying now (${1}/${2}).',
    succeeded: 'Retry ${0} succeeded.',
    exhausted: 'Still failing with ${1} after ${0} retries.',
    invalid_max_retries: 'Retries must be a whole number from ${0} to ${1}.',
    invalid_retry_delay: 'Delay must be from ${0} to ${1} seconds.',
    invalid_status_codes: 'Status codes must be whole numbers from 400 to 599, separated by commas.',
});

export const KEY_PREFIX = 'tt_auto_retry.';

/**
 * @typedef {(key: keyof typeof MESSAGES, ...values: unknown[]) => string} MessageFormatter
 */

/**
 * @param {(text: string, key: string) => string} translate The host's lookup: the translation
 * stored under `key`, or `text` when the current locale has none.
 * @returns {MessageFormatter}
 */
export function createMessageFormatter(translate) {
    return (key, ...values) => translate(MESSAGES[key], KEY_PREFIX + key)
        .replace(/\$\{(\d+)\}/g, (_, index) => String(values[index]));
}
