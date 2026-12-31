# DSH My Phone

[![npm](https://img.shields.io/npm/v/dsh-my-phone.svg)](https://www.npmjs.com/package/dsh-my-phone) [![license](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

**把家里电脑上的 DSH 装进口袋。** 手机扫一次码就能接着对话 —— 不用装 App，不用注册账号。

> **English** · Scan a QR code from your phone and keep talking to the DSH session running on your desktop. No app, no account, no client to install — just a web page that is the real DSH UI, with a mobile-specific UI layer, gesture navigation, orientation switching, back-button guard and multi-level alerts.

> **请勿分享二维码或配对链接。** 获得配对权限的人可以查看对话，并以你的权限操作电脑。
> 局域网和外网访问默认开启，不用时请在「高级」中关闭。局域网使用明文 HTTP，仅在可信网络中使用。
> 完整风险清单见 [SECURITY.md](./SECURITY.md)。

---

## 功能预览 · Preview

| ![DSH My Phone · 界面 1 / Screen 1](https://raw.githubusercontent.com/ssy-in/dsh-my-phone/main/docs/screenshots/03-connect.png) | ![DSH My Phone · 界面 2 / Screen 2](https://raw.githubusercontent.com/ssy-in/dsh-my-phone/main/docs/screenshots/02-messages.png) |
| :---: | :---: |

| ![DSH My Phone · 界面 3 / Screen 3](https://raw.githubusercontent.com/ssy-in/dsh-my-phone/main/docs/screenshots/01-advanced.png) | ![DSH My Phone · 界面 4 / Screen 4](https://raw.githubusercontent.com/ssy-in/dsh-my-phone/main/docs/screenshots/04-bubble-approval.png) |
| :---: | :---: |

**Keep pairing links and QR codes private.** Paired devices can read conversations and operate your computer with your permissions. Both access modes are on by default. Turn off unused access in **Advanced**. Local HTTP is unencrypted; use trusted networks only. [Security guide](./SECURITY.md)

## 快速开始 · Quick start

1. 在电脑上的 DSH 中安装并启用 **DSH My Phone**，重启 DSH。<br>
   Install and enable **DSH My Phone** on your computer, then restart DSH.
2. 点击悬浮球，在「连接」里选择局域网或外网，生成二维码。<br>
   Click the floating button, open **Connect**, choose local or remote access, and generate a QR code.
3. 用自己的手机扫码，确认信任这台电脑。保持电脑开机、DSH 运行。<br>
   Scan with your phone and confirm that you trust this computer. Keep your computer awake and DSH running.

## 日常使用 · Everyday use

| 功能 · Feature | 中文 | English |
| --- | --- | --- |
| 连接 · Connect | 同一网络优先用局域网。外出可用 Cloudflare 中继，避免传输敏感内容。 | Use local access on the same network. Away from home, use the Cloudflare relay only for non-sensitive traffic. |
| 消息 · Activity | 查看任务进度和授权提醒。点气泡收起，气泡显示时点悬浮球查看消息。 | Follow tasks and approval requests. Tap a bubble to dismiss it, or tap the floating button while a notification is visible to open Activity. |
| 手机 · Mobile | 左右滑动切换侧栏。可调悬浮球外观、提示音和本机备注。 | Swipe to open the side panels. Customize the floating button, sounds and device nickname. |
| 设置 · Settings | 点标题旁的 EN / 中 切换语言。在电脑端「高级」管理入口和已配对设备。 | Use EN / 中 beside the title to switch languages. Manage access and paired devices in **Advanced** on your computer. |

## 连不上？ · Trouble connecting?

确认电脑上的 DSH 正在运行，访问入口已开启。二维码只能用一次，3 分钟后失效。二维码过期或外网地址变化时，请在电脑上生成新码重扫。

Check that DSH is running and the chosen access mode is on. QR codes work once and expire after three minutes. If the code expires or the remote address changes, generate a new code and scan again.

[安全 · Security](./SECURITY.md) · [架构 · Architecture](./docs/ARCHITECTURE.md) · [测试 · Testing](./TESTING.md) · [MIT License](./LICENSE)
