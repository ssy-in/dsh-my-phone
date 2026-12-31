# DSH My Phone

[![npm](https://img.shields.io/npm/v/dsh-my-phone.svg)](https://www.npmjs.com/package/dsh-my-phone) [![license](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

**把家里电脑上的 DSH 装进口袋。** 手机扫一次码就能接着对话 —— 不用装 App，不用注册账号。

> **English** · Scan a QR code from your phone and keep talking to the DSH session running on your desktop. No app, no account, no client to install — just a web page that is the real DSH UI, with a mobile-specific UI layer, gesture navigation, orientation switching, back-button guard and multi-level alerts.

> **请勿分享二维码或配对链接。** 获得配对权限的人可以查看对话，并以你的权限操作电脑。
> 局域网和外网访问默认开启，不用时请在「高级」中关闭。局域网使用明文 HTTP，仅在可信网络中使用。
> 完整风险清单见 [SECURITY.md](./SECURITY.md)。

---

## 功能预览 · Preview

| 连接 · Connect | 消息 · Activity | 设置 · Settings |
| :---: | :---: | :---: |
| ![连接手机 · Connect your phone](https://raw.githubusercontent.com/ssy-in/dsh-my-phone/v2.1.0/docs/screenshots/v210-connect.svg) | ![查看消息 · Review activity](https://raw.githubusercontent.com/ssy-in/dsh-my-phone/v2.1.0/docs/screenshots/v210-activity.svg) | ![手机设置 · Mobile settings](https://raw.githubusercontent.com/ssy-in/dsh-my-phone/v2.1.0/docs/screenshots/v210-settings.svg) |

界面示意，使用示例数据。 · Illustrations with sample data.

## 2.1.0 更新 · What’s new

- 修复新版 DSH 配对后出现的 503，改善断线恢复。<br>
  Fixed the pairing error (503) on newer DSH versions and improved reconnection.
- 支持中英切换、手机备注和悬浮球自定义。<br>
  Switch languages, rename your phone and customize the floating button.
- 点击气泡收起，显示消息时点悬浮球直达日志。<br>
  Tap a notification to dismiss it or tap the floating button to open Activity.

## 它解决什么

人在公司，DSH 在家里电脑上。想接着问两句，不用远程桌面、不用 VNC、不用装客户端 —— 手机上打开一个网页，看到的就是**原生 DSH 界面**。

```
手机浏览器 ──▶ DSH My Phone（配对凭据）──▶ 本机 DSH（官方会话）
```

## 主要能力

- **移动端 UI 专项优化（这一版的重点）**：整套补丁层注入宿主页面 —— 弹窗改成贴底抽屉（横屏仍居中）、可点目标放大、字号抬一档、刘海与手势条留位、输入框字号顶到 16px（iOS 不再聚焦放大）、软键盘弹起时悬浮球不被盖住、长按不弹系统菜单。
- **对话体验优化**：输入时不再因键盘动画反复重排（`#root` 高度在键盘动画期间按兵不动，只按转屏/全屏重算）、`visualViewport` 事件合并到一帧一次、触碰滚动不再被文档级监听拖慢。
- **全屏手势导航**：右划开左侧栏、左划开右侧面板，过阈值即触发（不跟手）；底部弹窗可下拉跟手关闭；贴边留 40px 防误触，并挡住 QQ 浏览器 / 夸克的「左滑退回上一页」。
- **横竖屏都能用**：横屏全屏 / 恢复竖屏一键切换，转屏后布局立刻按新尺寸重算。
- **返回键误触保护**：手机上第一下返回只弹提示，3 秒内再按才离开（微信内置浏览器同样生效）。
- **多重消息提示**：等授权、等你回答、跑太久、正在重试、上下文快满、一轮完成……都会在悬浮球旁**自动弹气泡**，按紧急程度分三档（停留 10 / 6 / 3 秒）配不同提示音，另有只算「要你判断」的红点；手机端「消息/日志」页签可翻全部历史。
- **两种入口**：局域网（同 Wi-Fi，不经第三方，最安全）与外网（Cloudflare 隧道，公司/外地可用）。
- **一台设备一份凭据**，可单独吊销；设备按「机型 + 浏览器」认，系统升级或浏览器更新后重扫不会多出一台。

## 快速开始

```bash
# 1. 装进当前 profile（已发布到 npm）
dsh plugin add dsh-my-phone --profile desktop

#   或者装本地源码：
#   dsh plugin add ./dsh-my-phone --profile desktop

# 2. 重启 DSH，打开设置页
#    http://127.0.0.1:8080/__myphone/   （只能在本机打开）
```

1. 在电脑上点 DSH 悬浮球，打开「连接」。如未显示二维码，点「生成二维码」。独立管理页需要手动生成。
2. 手机和电脑在同一网络时选局域网，否则选外网。用手机扫码，确认是自己的电脑后再授权。
3. 保持电脑上的 DSH 运行。下次可直接打开原地址；外网地址变化后需要重新扫码。

二维码 3 分钟内有效，只能使用一次。更换二维码后旧码立即失效。

### 外网（在公司用家里电脑）

1. Windows 首次开启时自动下载并验证 `cloudflared` 的数字签名。其他系统或系统验签不可用时，请手动配置已核验的 `cloudflaredPath`。
2. 等 10~30 秒出现 `https://xxx.trycloudflare.com`
3. 手机打开这个地址（或直接扫码），点一次「信任这台电脑」

> ⚠️ 快速隧道地址每次重启都会变；要固定地址需要自己的域名 + Cloudflare 命名隧道。

## 界面

手机上有三个页签：**消息/日志 / 连接 / 高级**；电脑上点右下角悬浮图标弹出同一套面板。

| 连接 | 消息/日志 |
|---|---|
| ![连接页](https://raw.githubusercontent.com/ssy-in/dsh-my-phone/main/docs/screenshots/03-connect.png) | ![消息页](https://raw.githubusercontent.com/ssy-in/dsh-my-phone/main/docs/screenshots/02-messages.png) |
| 局域网 / 外出两张码可切换，默认给局域网那张 | 全部提醒历史，按时间倒序，P0/P1/P2 三色标签 |

| 高级 | 气泡提醒 |
|---|---|
| ![高级页](https://raw.githubusercontent.com/ssy-in/dsh-my-phone/main/docs/screenshots/01-advanced.png) | ![气泡提醒](https://raw.githubusercontent.com/ssy-in/dsh-my-phone/main/docs/screenshots/04-bubble-approval.png) |
| 入口开关、已配对设备（备注 / 断开 / 删除）、音效设置 | 悬浮球旁自动弹出，点球看详情 |

## 提醒分三档

| 等级 | 什么情况 | 气泡停留 | 提示音 |
|---|---|---|---|
| **P0 重要** | 等授权、等你回答、新设备首连、一轮完成或最终失败、模型不可用、外网持续 60 秒未连上 | 10 秒 | 五声 |
| **P1 留意** | 同一台设备再连、确认正在重试、运行过久、外网入口自动关闭 | 6 秒 | 三声 |
| **P2 普通** | 上下文用量达到 90% / 95%、手动切换入口开关 | 3 秒 | 一声 |

上下文整理、模式与会话切换、新会话、设备变动、配对、界面自检和外网短暂波动只留日志。同一会话的同一轮每 180 秒最多提醒一次重试；同类事件短时间不重复弹。红点只算「要你判断」的（授权的必算，其余算没看过的 P0/P1），P2 不进红点。音量与音色在「高级」页调（0% 真静音、50% 原声、100% 是 2.5 倍）。

## 配置

状态存在 `~/.dsh/.dsh-my-phone/state.json`：

| 字段 | 默认 | 说明 |
|---|---|---|
| `lanEnabled` | `true` | 局域网入口（装好即可用；不用时请关掉） |
| `lanPort` | `8080` | 管理页端口（仅 `127.0.0.1`；被占用时自动往后试 12 个） |
| `publicPort` | `8081` | 公网入口端口（仅在开启时监听，同样自动避让） |
| `tunnelEnabled` | `true` | 外网隧道（手机不在同一 WiFi 时才有用） |
| `cloudflaredPath` | `''` | cloudflared 可执行文件路径 |
| `maxDevices` | `8` | 最多可配对设备数 |
| `autoOffMinutes` | `30` | 连续多久没有访问就自动收回入口，`0` = 不自动关 |

> 这个文件含本机签名密钥，**等同于密码，不要外传**。

## 安全设计（三条原则）

1. **不碰密钥文件**。不解析 `.credentials.yaml`；新版 DSH 从官方 `webserver/entry-url` 入口取启动令牌，旧版走 `ctx.connection.authenticatedUrl()`，再换取官方会话 cookie。
2. **管理面与访问面物理分离**。管理页只绑 `127.0.0.1`，公网监听器收到该路径直接 404。
3. **凭据可吊销**。一台设备一枚 HMAC 令牌，删掉设备立刻失效，不需要换全局口令。

威胁模型、逐环节攻击面与实测结果见 [SECURITY.md](./SECURITY.md)。

## 已知限制

- 快速隧道地址不固定（每次重启都会变）。
- 手机端不能保证自动锁横屏：浏览器只在全屏 + 系统允许时才让锁方向，iOS 基本不行。「横屏全屏」按钮会尽力试一次，并明确告诉你成没成。
- 系统/外壳级侧滑（安卓系统手势、微信外壳左滑、iOS Safari 边缘回退）拦不住，靠「返回键两击确认」兜底。
- 外网隧道的回源是明文，Cloudflare 侧可见 —— 外网模式下别聊敏感内容。
- 手机浏览器清除本地凭据后，可能需要重新扫码。

## 连不上怎么查

1. 在悬浮面板的消息页查看排查日志，确认是配对、网络还是 DSH 认证失败。
2. `~/.dsh/.dsh-my-phone/pair.log`：每次配对尝试一行（时间、方式、失败原因、来源、UA）。
3. `~/.dsh/.dsh-my-phone/error.log`：服务异常时记录错误堆栈，请勿直接公开日志。

## 架构与开发

三个部件各管一段，互不依赖宿主的渲染时序：

| 部件 | 在哪 | 职责 |
|---|---|---|
| `src/widget.js` | `GET /__myphone/widget.js`（按 mtime 现读） | 悬浮球 + 弹窗的全部交互，纯 DOM，自己挂到 `<html>` |
| 注入行 | 宿主 `webserver/index-inject` | 加一行 `<script>` + 手机补丁 CSS + PWA `<link>` |
| `src/mobile.css` | 随注入行下发 | 只在窄屏/横屏生效的移动端补丁层 |

零依赖、无构建步骤：改了直接生效（桌面端刷新页面即可）。各文件职责见 [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)。

```bash
node --check src/*.js             # 语法
node test/tdz-scan.mjs            # 静态扫描「先用后声明」
node test/dev-boot.js --selftest  # 在临时宿主里跑完整加载流程
```

测试清单与单个文件怎么跑见 [TESTING.md](./TESTING.md)。唯一用到的环境变量是 `DSH_HOME`（默认 `~/.dsh`）。

## 版本

| 版本 | 里程碑 |
|---|---|
| 1.0 | 局域网 + 隧道 + 扫码配对，悬浮球面板 |
| 1.5 | 界面从 React 改成纯 DOM，弹窗自带连接/高级两页 |
| 1.8 | 三级提醒（气泡 + 音效 + 红点）、消息中心、技术动态 |
| 1.8.5–1.8.65 | 提醒可靠性与视觉打磨：声音跟消息走、去抖、指纹重绘 |
| **2.0** | **移动端专项：手势抽屉、返回键两击、键盘与横屏、贴底抽屉、PWA 图标** |

逐条变更见 [CHANGELOG.md](./CHANGELOG.md)。

## License

MIT
