# 架构

零依赖、无构建步骤。宿主加载插件后，插件只做三件事：开端口、注入一行脚本、注入一份补丁 CSS。

```
手机浏览器 ──▶ 公网口(8081) / 局域网口 ──▶ 凭据校验 ──▶ 本机 DSH（官方会话）
                    │
                    └─ 管理页只绑 127.0.0.1:8080
```

## 服务端 `src/`

| 文件 | 职责 |
|---|---|
| `index.js` | 插件入口：装配状态 / 会话 / 网关 / 面板，往宿主 `webserver/index-inject` 推注入行（脚本、补丁 CSS、PWA `<link>`），并在注入表被重复采集时做去重 |
| `gate.js` | 两个监听器与全部路由：配对、凭据校验、代理转发、公网静态白名单、CSRF 头校验 |
| `panel.js` | 面板 HTTP 接口（挂在**宿主** web 服务器上）：快照、开关、设备管理、二维码、SSE 推送 `/__myphone/panel/stream`（仅回环） |
| `session.js` | 持有宿主官方会话：调 `ctx.connection.authenticatedUrl()`，**不读密钥文件**；接口不可用时直接报错退出 |
| `state.js` | `~/.dsh/.dsh-my-phone/state.json` 读写、迁移、设备合并（按「机型 + 浏览器」认，旧 id 记进 `akaIds` 仍可解析）、`0600` + 原子写入 |
| `pair.js` | 一次性票据（144 bit / 3 分钟 / 扫一次即废）与设备令牌 HMAC 签名 / 校验 |
| `qr.js` | 极简 QR 编码器（字节模式、纠错 M、版本 1–10），只为把地址变成能扫的码 |
| `pages.js` | 管理页、扫码页、信任页、错误页的 HTML 与 404 页 |
| `tunnel.js` | Cloudflare 快速隧道：自动下载 `cloudflared`（镜像 + 断点续传 + 文件头/体积校验）、起停、每 10 秒探活、退避重连 |
| `audio.js` | 音效引擎（三档），走 `window.__dshMyPhoneAudio` 单例，跨重渲染不丢 |
| `pwa.js` | PWA manifest 文本、图标路由表、要注入 `<head>` 的那几行 —— `panel.js` 与 `gate.js` 都从这里取，避免两份定义漂移 |
| `modes.js` | 会话四个模式旋钮（permission / sandbox / approval / plan）的中文翻译 |
| `diag.js` | 手机端「网络自检」页：在手机浏览器里探测「手机到 Cloudflare」这一段（服务端看不见的那段） |
| `mobile.css` | **移动端补丁层**：只在 `max-width: 767px` 与横屏档生效，覆盖弹窗贴底、可点目标、字号、安全区 |
| `widget.js` | 悬浮球 + 弹窗 + 气泡 + 手势 + 返回键保护（纯 DOM，自己挂到 `<html>`，不碰宿主 React 树） |

## 客户端 `src/widget.js` 为什么是纯 DOM

宿主每次重渲染都会换掉插槽子树，React portal 的容器也会被顺带摘走，表现就是「球闪一下、然后只剩一个兜底小球」。所以这条路让**宿主只注入一行 `<script src="/__myphone/widget.js">`**，脚本自己建 DOM、自己管生命周期 —— 「球闪一下就没」「点了没反应」这类跟宿主重渲染赛跑的问题，从根上没有了。

`widget.js` 按 mtime 现读，改完刷新页面即生效，不用重启宿主。

**数据刷新**：优先推送 —— `GET /__myphone/panel/stream`（SSE，`gate.onChange()` 有变更就发一帧，25 秒心跳）；连不上（老浏览器、反向代理缓冲）就退回轮询（球 6 秒、面板打开时 2 秒、后台约 18 秒）。两条路读同一份 `snapshot()`。

## 测试

见 [TESTING.md](../TESTING.md)。
