# Auto Retry

[简体中文](README.md) · **English**

A frontend extension for [TauriTavern](https://github.com/Darkatse/TauriTavern). When the upstream API rejects a chat completion request with 429, the extension waits and sends the request again, until it succeeds or the retry limit is reached.

It is meant for providers that return 429 (too many requests / quota temporarily exhausted) from time to time, such as Google AI Studio and Vertex AI.

## Install

In TauriTavern's Extensions panel, choose "Install extension" and enter:

```
https://github.com/newtype-star/tt-auto-retry
```

Reload after installing. An "Auto Retry" panel appears in the extension settings.

## Settings

| Option | Default | Description |
| --- | --- | --- |
| Enabled | on | When off, every request passes through unchanged |
| Maximum retries | 10 | Requests sent after the first one, from 1 to 100 |
| Wait before each retry (seconds) | 2 | From 0 to 300; 0 retries immediately |
| Status codes that trigger a retry | 429 | Several codes separated by commas, for example `429, 503` |

The interface follows TauriTavern's language setting. English, Simplified Chinese and Traditional Chinese are provided.

## Behavior

- Applies to every chat completion source, for streaming and non-streaming requests.
- Shows progress while retrying, for example "API returned 429. Retry 3/10 in 2s."
- Pressing Stop during a wait ends it at once; no further request is sent.
- A streaming request is retried only if the reply has not started. A request that fails after output has begun is not retried.
- When the retries are used up, the last error is handed to TauriTavern unchanged, as if the extension were not installed.

## How it works

The extension wraps the main window's `fetch` and handles only POST requests to `/api/backends/chat-completions/generate`.

This TauriTavern route does not pass the upstream HTTP status to the frontend. The backend writes the failure as the text `<Provider> endpoint failed with status <code>: <message>`, and the route wraps that text as an ordinary reply: an HTTP 200 completion for non-streaming requests, the first frame of the event stream for streaming requests, and an HTTP 502 error object for background requests. The extension finds this text in the response, reads the status code, and retries if the code is in the configured list.

## Limitations

- **Depends on one error text.** If TauriTavern changes the wording of the text above, the pattern at the top of `src/failure-detector.js` has to change with it. The extension was written against the TauriTavern 2.4.0 source.
- **Only failures that carry a status code are recognized.** For 400, 401, 403, and network errors such as timeouts or connection failures, the backend text has no status code, so listing them has no effect.
- **Agent Mode is not covered.** A chat with Agent Mode enabled runs through a separate backend path and does not send this request.
- **Requests from iframes are not covered.** A script in a same-origin iframe that calls its own `fetch` bypasses the main window.
- **Plain SillyTavern is untested.** The code falls back to the HTTP status itself, but it has not been tested on plain SillyTavern.

## Development

The tests use the test runner built into Node.js and have no dependencies. They pass on Node.js 24.

```sh
npm test
```

| File | Responsibility |
| --- | --- |
| `index.js` | Entry: loads settings, installs the interceptor, mounts the panel |
| `src/failure-detector.js` | Recognizes a failure in a response and reads the upstream status |
| `src/retry.js` | Retry loop and abortable wait |
| `src/fetch-interceptor.js` | Wraps `fetch` and decides which requests to handle |
| `src/settings.js` | Defaults, validation and parsing of settings |
| `src/settings-panel.js`, `settings.html` | Settings panel |
| `src/messages.js`, `locales/` | Messages and their translations |
| `src/notifier.js` | Retry progress toasts |

## License

[MIT](LICENSE)
