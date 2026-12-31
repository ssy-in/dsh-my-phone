# 测试

全部用 Node 直接跑，**不需要 `node_modules`**（插件零依赖），也不需要编译。

## 离线回归

```bash
node test/widget-dom-test.mjs   # 悬浮球、弹窗、气泡、手势、剪贴板反馈、横屏与桌面交互
node test/package-assets-test.mjs # npm 图标清单与 PWA 分辨率
node test/panel-test.js         # 面板 HTTP 接口与快照字段（29）
node test/feed-test.mjs         # 消息中心分流、分级、会话名截断（47）
node test/parallel-approval-test.mjs # 同组独立处理、重复通知、跨会话及收起
node test/approval-test.mjs     # 授权提醒：文案、合并、ack、截断
node test/mobile-snapshot-test.mjs # 手机只读快照、增量提醒、设备撤权与恢复
node test/remote-poll-test.mjs  # 慢网、超时、撤权后的迟到响应及恢复
node test/entry-sync-test.mjs   # 外网开关、卸载、延迟监听、重复清理
node test/tunnel-lifecycle-test.mjs # 模拟隧道超时、重启、迟到事件与清理
node test/mobile-pwa-test.mjs   # 补丁层与 PWA 注入行：三行注入、不重复推、只在手机形态生效（29）
node test/passkey-test.mjs      # 长期凭据的签发 / 校验 / 作废（22）
node test/audio-test.mjs        # 三档音效与音量映射（16）
node test/state-test.js         # state.json 读写、迁移、设备合并与旧 id 解析（14）
node test/modes-test.js         # 电脑 / 手机两种形态的判定与只读边界（13）
node test/public-assets-test.mjs # 公网可取的静态资源 + manifest 与图标尺寸（13）
node test/inject-index-test.mjs # 注入行拼进真实宿主 index.html 后不破坏结构（10）
node test/alert-test.mjs        # 提醒分级、合并窗口、静默（10）
node test/entry-test.mjs        # 扫码地址规则：外网开→https，关→IP（8）
node test/session-test.mjs      # DSH 新旧认证入口都能取得本地浏览器会话
node test/proxy-test.mjs        # 回环首页、升级后空闲 16 秒、401 恢复；--tls 另需 TEST_KEY、TEST_CERT、NODE_EXTRA_CA_CERTS，见发布工作流
node test/error-page-test.mjs   # 认证与网络故障分类、重试与防重复提交
node test/signature-test.mjs    # 模拟自动下载及系统签名验证，不访问外网
node test/icon-public-test.mjs  # 公网口静态图标白名单（6）
node test/title-compat-test.mjs # 标题、首条消息、续跑、继承过滤和旧版兼容
node test/event-fields-test.mjs # 事件字段名守卫（读错就是静默失效）（6）
node test/stale-host-test.js    # 旧隧道域名拦截（5）
node test/sse-real.mjs          # 真 http.Server 上的 SSE 推送（4）
node test/notification-events-test.mjs # 子任务标题、续跑、父子交错、完成、停止、重试节流及持续外网故障
node test/tdz-scan.mjs          # 静态扫描渲染路径上「先用后声明」
```

`tdz-scan.mjs` 是为一次真实事故加的：某个变量在渲染路径上被引用、声明却写在 300 行之后，每次渲染都抛 `Cannot access '...' before initialization`，错误边界把整颗悬浮球换成兜底小球，表现为「只剩一个小 logo，点一下闪一下大 logo」。`node --check` 只查语法，抓不到这类运行时 TDZ。

两个可能「看起来红但其实不是」的项：

- `widget-test` 的「非回环 Host → 403」在 Node 24 下会失败 —— 新版 `fetch` 会改写 `Host` 头。
- `mobile-css-live-test` 需要本机有 Edge/Chrome；起不来时自动跳过并记 `0/0`。它跑三档：手机（`?m=1`）→ 16px/manipulation；桌面 1280 → 13px/auto；**桌面拉窄到 390 且不带手机标记 → 仍是 13px/auto**（证明补丁层不吃桌面）。

## 自检（会起临时宿主）

```bash
node test/dev-boot.js --selftest
```

用 `dev-session.js` 在活动库里建一个临时会话，按真实加载路径跑一遍 `imported` / `applied`、端口监听、配对票据、设备信任、SSE、护栏断言。唯一的红项通常是 `✗ 带凭据代理到真实 DSH — HTTP 502`，因为临时环境没有上游 DSH，属预期。

## 探针（需要活着的宿主）

`test/probes/` 下都是**一次性排查脚本**，需要参数或真实实例，直接跑会报错退出，这是正常的：

```bash
node test/probes/probe-live.mjs 8081
node test/probes/probe-live-phone.mjs 8081 https://xxx.trycloudflare.com
node test/probes/probe-tunnel.mjs https://xxx.trycloudflare.com
node test/probes/probe-origin.mjs      # 手机发 Origin: null 时配对仍 303
node test/probes/probe-fresh.mjs       # 改完客户端代码，刷新页面就能看到
```

它们产出的 `*.png` / `*.json` 已被 `.gitignore` 忽略。

## 两个坑

1. **Node 版本**：脚本用 ESM，Node ≥ 18 即可。Windows 上 `node` 不在 PATH 时用绝对路径。
2. **临时宿主**：不要用 `Start-Process` 启动 `dsh.cmd`（PowerShell 会当 JS 读，报 `SyntaxError: Invalid token`）。先设 `ELECTRON_RUN_AS_NODE=1`，再用 exe 直接跑 `cli.js`：

```powershell
$env:DSH_HOME = "H:\\path\\to\\.dshtest"
$env:ELECTRON_RUN_AS_NODE = "1"
& "H:\\deepseek\\DSH.exe" "H:\\deepseek\\resources\\app.asar\\dsh\\node_modules\\@deepseek-ai\\dsh-desktop-host\\lib\\cli.js" web --no-open --port 14000
```

面板路由挂在**宿主 web 服务器端口**（上面这个 `14000`）上，不是插件自己的管理口（默认 8080）。
