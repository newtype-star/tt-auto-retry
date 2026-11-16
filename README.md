# Auto Retry（自动重试）

**简体中文** · [English](README.en.md)

[TauriTavern](https://github.com/Darkatse/TauriTavern) 的前端扩展：聊天补全请求被上游接口以 429 拒绝时，自动等待并重新发送，直到成功或达到重试上限。

适用于上游服务时不时返回 429（请求过多 / 配额暂时用尽）的情况，例如 Google AI Studio 和 Vertex AI。

## 安装

在 TauriTavern 的“扩展”面板里选择“安装扩展”，填入：

```
https://github.com/newtype-star/tt-auto-retry
```

安装后重新加载，扩展设置里会出现“自动重试”面板。

## 设置

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| 启用 | 开 | 关闭后所有请求原样通过 |
| 最多重试次数 | 10 | 首次请求之外最多再发几次，范围 1–100 |
| 每次重试前等待（秒） | 2 | 范围 0–300，填 0 表示立即重试 |
| 触发重试的状态码 | 429 | 可填多个，用逗号分隔，例如 `429, 503` |

界面语言跟随 TauriTavern 的语言设置，提供英文、简体中文、繁体中文。

## 行为

- 对所有聊天补全渠道生效，流式和非流式请求都处理。
- 重试期间显示进度提示，例如“接口返回 429，2 秒后进行第 3/10 次重试”。
- 等待期间点“停止”会立即中止，不再发送请求。
- 流式请求只在回复尚未开始输出时重试；输出到一半才失败的请求不重试。
- 重试次数用尽后，把最后一次的错误原样交还给 TauriTavern，表现与未安装扩展时相同。

## 工作原理

扩展包装主窗口的 `fetch`，只处理发往 `/api/backends/chat-completions/generate` 的 POST 请求。

TauriTavern 的这个路由不会把上游的 HTTP 状态码传给前端：后端把失败写成一句文本 `<渠道名> endpoint failed with status <状态码>: <消息>`，路由再把它包装成一条普通的回复（非流式是 HTTP 200 的补全结果，流式是事件流的第一帧，后台请求是 HTTP 502 的错误对象）。扩展在响应内容里识别这句文本并取出状态码，状态码在设置的列表里就重试。

## 局限

- **依赖一句错误文本**：TauriTavern 如果修改上面那句文本的措辞，需要同步修改 `src/failure-detector.js` 顶部的正则。本扩展按 TauriTavern 2.4.0 的源码编写。
- **只能识别带状态码的失败**：400、401、403 以及超时、连接失败等网络错误，后端文本里没有状态码，填进列表也不会触发重试。
- **Agent Mode 不生效**：开启 Agent Mode 的聊天走后端的另一条链路，不经过这个请求。
- **iframe 内的请求不生效**：同源 iframe 里的脚本用自己的 `fetch` 直接发起的生成请求不经过主窗口。
- **原版 SillyTavern 未经验证**：代码会回退到直接读取 HTTP 状态码，但没有在原版 SillyTavern 上测试过。

## 开发

测试使用 Node.js 自带的测试运行器，没有依赖；在 Node.js 24 上运行通过。

```sh
npm test
```

| 文件 | 职责 |
| --- | --- |
| `index.js` | 入口：加载设置、安装拦截、挂载面板 |
| `src/failure-detector.js` | 从响应里识别失败并取出上游状态码 |
| `src/retry.js` | 重试循环和可中止的等待 |
| `src/fetch-interceptor.js` | 包装 `fetch`，判断哪些请求需要处理 |
| `src/settings.js` | 设置的默认值、校验和解析 |
| `src/settings-panel.js`、`settings.html` | 设置面板 |
| `src/messages.js`、`locales/` | 提示文字及其翻译 |
| `src/notifier.js` | 重试进度提示 |

## 许可

[MIT](LICENSE)
