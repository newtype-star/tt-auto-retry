import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

import { KEY_PREFIX, MESSAGES, createMessageFormatter } from '../src/messages.js';

const readProjectFile = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const placeholders = (text) => [...text.matchAll(/\$\{\d+\}/g)].map(([match]) => match).sort();

const manifest = JSON.parse(await readProjectFile('manifest.json'));
const locales = await Promise.all(Object.entries(manifest.i18n).map(async ([locale, path]) => ({
    locale,
    data: JSON.parse(await readProjectFile(path)),
})));
const panelKeys = [...(await readProjectFile('settings.html')).matchAll(/data-i18n="([^"]+)"/g)].map(([, key]) => key);
const codeKeys = Object.keys(MESSAGES).map((key) => KEY_PREFIX + key);

describe('createMessageFormatter', () => {
    const untranslated = (text) => text;

    it('fills the placeholders of the source text when there is no translation', () => {
        const message = createMessageFormatter(untranslated);
        assert.equal(message('retrying', 429, 2, 10, 1.5), 'API returned 429. Retry 2/10 in 1.5s.');
        assert.equal(message('title'), 'Auto Retry');
    });

    it('looks the message up under its prefixed key and fills the translation', () => {
        const lookups = [];
        const message = createMessageFormatter((text, key) => {
            lookups.push([text, key]);
            return '${1} then ${0}';
        });

        assert.equal(message('exhausted', 10, 429), '429 then 10');
        assert.deepEqual(lookups, [[MESSAGES.exhausted, 'tt_auto_retry.exhausted']]);
    });
});

for (const { locale, data } of locales) {
    describe(`locale ${locale}`, () => {
        it('translates every message and every panel text, and nothing else', () => {
            assert.deepEqual(Object.keys(data).sort(), [...new Set([...codeKeys, ...panelKeys])].sort());
        });

        it('keeps the placeholders of each message', () => {
            for (const [key, source] of Object.entries(MESSAGES)) {
                assert.deepEqual(placeholders(data[KEY_PREFIX + key]), placeholders(source), key);
            }
        });
    });
}
