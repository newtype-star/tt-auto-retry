import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { SETTINGS_KEY, isValidSetting, loadSettings, normalizeSettings, parseStatusCodes } from '../src/settings.js';

const DEFAULTS = { enabled: true, maxRetries: 10, retryDelaySeconds: 2, retryStatusCodes: [429] };

describe('normalizeSettings', () => {
    it('returns the defaults when nothing is stored', () => {
        for (const stored of [undefined, null, 'text', 42]) {
            assert.deepEqual(normalizeSettings(stored), DEFAULTS);
        }
    });

    it('keeps valid stored values', () => {
        const stored = { enabled: false, maxRetries: 5, retryDelaySeconds: 0.5, retryStatusCodes: [429, 503] };
        assert.deepEqual(normalizeSettings(stored), stored);
    });

    it('replaces each invalid field with its default and keeps the others', () => {
        const stored = { enabled: 'yes', maxRetries: 0, retryDelaySeconds: 1, retryStatusCodes: [] };
        assert.deepEqual(normalizeSettings(stored), { ...DEFAULTS, retryDelaySeconds: 1 });
    });

    it('drops fields it does not know', () => {
        assert.deepEqual(normalizeSettings({ ...DEFAULTS, legacy: true }), DEFAULTS);
    });

    it('does not share arrays with the stored object or the defaults', () => {
        const stored = { retryStatusCodes: [503] };
        normalizeSettings(stored).retryStatusCodes.push(500);
        normalizeSettings(undefined).retryStatusCodes.push(500);

        assert.deepEqual(stored.retryStatusCodes, [503]);
        assert.deepEqual(normalizeSettings(undefined), DEFAULTS);
    });
});

describe('loadSettings', () => {
    it('registers the normalized settings and returns the registered object', () => {
        const extensionSettings = { [SETTINGS_KEY]: { maxRetries: 4 } };
        const settings = loadSettings(extensionSettings);

        assert.deepEqual(settings, { ...DEFAULTS, maxRetries: 4 });
        assert.equal(extensionSettings[SETTINGS_KEY], settings);
    });
});

describe('isValidSetting', () => {
    it('accepts values inside the limits', () => {
        assert.ok(isValidSetting('maxRetries', 1));
        assert.ok(isValidSetting('maxRetries', 100));
        assert.ok(isValidSetting('retryDelaySeconds', 0));
        assert.ok(isValidSetting('retryDelaySeconds', 2.5));
    });

    it('rejects values outside the limits or of the wrong type', () => {
        assert.ok(!isValidSetting('maxRetries', 0));
        assert.ok(!isValidSetting('maxRetries', 101));
        assert.ok(!isValidSetting('maxRetries', 2.5));
        assert.ok(!isValidSetting('maxRetries', NaN));
        assert.ok(!isValidSetting('retryDelaySeconds', -1));
        assert.ok(!isValidSetting('retryDelaySeconds', Infinity));
        assert.ok(!isValidSetting('retryStatusCodes', [200]));
        assert.ok(!isValidSetting('retryStatusCodes', null));
    });
});

describe('parseStatusCodes', () => {
    it('parses codes separated by commas or spaces', () => {
        assert.deepEqual(parseStatusCodes('429'), [429]);
        assert.deepEqual(parseStatusCodes(' 429, 503 500 '), [429, 503, 500]);
        assert.deepEqual(parseStatusCodes('429，503；500'), [429, 503, 500]);
    });

    it('removes duplicates', () => {
        assert.deepEqual(parseStatusCodes('429, 429, 503'), [429, 503]);
    });

    it('rejects empty input and anything that is not an HTTP error status', () => {
        for (const text of ['', ' , ', 'abc', '429, x', '42', '4290', '200', '600', '429.5', '-429']) {
            assert.equal(parseStatusCodes(text), null, JSON.stringify(text));
        }
    });
});
