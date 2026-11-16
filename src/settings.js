/**
 * @typedef {object} RetrySettings
 * @property {boolean} enabled
 * @property {number} maxRetries Retries allowed after the first attempt.
 * @property {number} retryDelaySeconds Wait before each retry.
 * @property {number[]} retryStatusCodes Upstream HTTP statuses that trigger a retry.
 */

/** Key under SillyTavern's `extension_settings`. */
export const SETTINGS_KEY = 'tt_auto_retry';

export const LIMITS = Object.freeze({
    maxRetries: Object.freeze({ min: 1, max: 100 }),
    retryDelaySeconds: Object.freeze({ min: 0, max: 300 }),
});

const isWithin = ({ min, max }, value) => value >= min && value <= max;
const isHttpErrorStatus = (value) => Number.isInteger(value) && value >= 400 && value <= 599;

/** The single definition of every setting: its default and what counts as a valid value. */
const FIELDS = Object.freeze({
    enabled: {
        defaultValue: true,
        isValid: (value) => typeof value === 'boolean',
    },
    maxRetries: {
        defaultValue: 10,
        isValid: (value) => Number.isInteger(value) && isWithin(LIMITS.maxRetries, value),
    },
    retryDelaySeconds: {
        defaultValue: 2,
        isValid: (value) => Number.isFinite(value) && isWithin(LIMITS.retryDelaySeconds, value),
    },
    retryStatusCodes: {
        defaultValue: [429],
        isValid: (value) => Array.isArray(value) && value.length > 0 && value.every(isHttpErrorStatus),
    },
});

/**
 * @param {keyof RetrySettings} key
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidSetting(key, value) {
    return FIELDS[key].isValid(value);
}

/**
 * Builds a complete settings object from stored data. A missing or invalid field takes its default,
 * so settings saved by an older version or edited by hand cannot break the retry loop.
 *
 * @param {unknown} stored
 * @returns {RetrySettings}
 */
export function normalizeSettings(stored) {
    const source = stored !== null && typeof stored === 'object' ? stored : {};
    const entries = Object.entries(FIELDS).map(([key, { defaultValue, isValid }]) => [
        key,
        structuredClone(isValid(source[key]) ? source[key] : defaultValue),
    ]);
    return /** @type {RetrySettings} */ (Object.fromEntries(entries));
}

/**
 * Returns the live settings object, registered in SillyTavern's extension settings so it is saved
 * with them.
 *
 * @param {Record<string, unknown>} extensionSettings
 * @returns {RetrySettings}
 */
export function loadSettings(extensionSettings) {
    const settings = normalizeSettings(extensionSettings[SETTINGS_KEY]);
    extensionSettings[SETTINGS_KEY] = settings;
    return settings;
}

/**
 * Parses user input such as "429, 503" into unique status codes.
 *
 * @param {string} text
 * @returns {number[] | null} null when the input is empty or any entry is not an HTTP error status.
 */
export function parseStatusCodes(text) {
    const tokens = text.split(/[\s,，、;；]+/).filter(Boolean);
    if (!tokens.every((token) => /^\d{3}$/.test(token))) {
        return null;
    }

    const codes = [...new Set(tokens.map(Number))];
    return isValidSetting('retryStatusCodes', codes) ? codes : null;
}
