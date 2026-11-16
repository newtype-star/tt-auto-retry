import { LIMITS, isValidSetting, parseStatusCodes } from './settings.js';

/** @typedef {import('./settings.js').RetrySettings} RetrySettings */
/** @typedef {import('./messages.js').MessageFormatter} MessageFormatter */

const TEMPLATE_URL = new URL('../settings.html', import.meta.url);

const parseNumber = (text) => (text.trim() === '' ? NaN : Number(text));

const numberBinding = (limits, invalidMessageKey) => ({
    limits,
    invalidMessage: [invalidMessageKey, limits.min, limits.max],
    read: (input) => parseNumber(input.value),
    write: (input, value) => {
        input.value = String(value);
    },
});

/**
 * How each setting is read from and written to its input, found by `data-setting`.
 * `invalidMessage` holds the arguments of the message shown when the input is rejected.
 */
const BINDINGS = Object.freeze({
    enabled: {
        read: (input) => input.checked,
        write: (input, value) => {
            input.checked = value;
        },
    },
    maxRetries: numberBinding(LIMITS.maxRetries, 'invalid_max_retries'),
    retryDelaySeconds: numberBinding(LIMITS.retryDelaySeconds, 'invalid_retry_delay'),
    retryStatusCodes: {
        invalidMessage: ['invalid_status_codes'],
        read: (input) => parseStatusCodes(input.value),
        write: (input, value) => {
            input.value = value.join(', ');
        },
    },
});

/**
 * Adds the settings panel to the container and keeps `settings` in step with its inputs.
 * The panel's texts carry `data-i18n` keys, which the host translates when the panel is attached.
 *
 * @param {object} options
 * @param {HTMLElement} options.container
 * @param {RetrySettings} options.settings Updated in place when an input changes to a valid value.
 * @param {() => void} options.onChange Called after a setting changed.
 * @param {MessageFormatter} options.notifyInvalid Called with a message key and its values when an input is rejected.
 */
export async function mountSettingsPanel({ container, settings, onChange, notifyInvalid }) {
    const template = document.createElement('template');
    template.innerHTML = await loadTemplate();
    const panel = template.content.firstElementChild;

    for (const [key, binding] of Object.entries(BINDINGS)) {
        const input = panel.querySelector(`[data-setting="${key}"]`);
        if (binding.limits) {
            input.min = String(binding.limits.min);
            input.max = String(binding.limits.max);
        }
        binding.write(input, settings[key]);

        input.addEventListener('change', () => {
            const value = binding.read(input);
            if (isValidSetting(key, value)) {
                settings[key] = value;
                onChange();
            } else {
                notifyInvalid(...binding.invalidMessage);
            }
            // Shows the stored value: the accepted input in its normal form, or the previous value.
            binding.write(input, settings[key]);
        });
    }

    container.append(panel);
}

async function loadTemplate() {
    const response = await fetch(TEMPLATE_URL);
    if (!response.ok) {
        throw new Error(`[tt-auto-retry] Failed to load ${TEMPLATE_URL.pathname}: HTTP ${response.status}`);
    }
    return response.text();
}
