import { installFetchInterceptor } from './src/fetch-interceptor.js';
import { createMessageFormatter } from './src/messages.js';
import { createRetryNotifier } from './src/notifier.js';
import { loadSettings } from './src/settings.js';
import { mountSettingsPanel } from './src/settings-panel.js';

const { extensionSettings, saveSettingsDebounced, translate } = globalThis.SillyTavern.getContext();
const settings = loadSettings(extensionSettings);
const message = createMessageFormatter(translate);

// TauriTavern routes /api/* inside its own fetch patch, which must be in place before it is wrapped.
// The host object is absent on plain SillyTavern, where there is nothing to wait for.
await globalThis.__TAURITAVERN__?.ready;

installFetchInterceptor({
    target: window,
    getSettings: () => settings,
    createNotifier: () => createRetryNotifier(globalThis.toastr, message),
});

const settingsColumn = document.getElementById('extensions_settings2');
if (!settingsColumn) {
    throw new Error('[tt-auto-retry] Extension settings column #extensions_settings2 is unavailable');
}

await mountSettingsPanel({
    container: settingsColumn,
    settings,
    onChange: saveSettingsDebounced,
    notifyInvalid: (key, ...values) => globalThis.toastr.warning(message(key, ...values), message('title')),
});
