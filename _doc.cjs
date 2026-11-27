const fs = require('fs')
let c = fs.readFileSync('CHANGELOG.md', 'utf8')
const old = c.split('\n').find((l) => l.startsWith('- 「横屏全屏」按钮'))
if (!old) throw new Error('cl row missing')
const nw =
  '- 「横屏全屏」按钮：方向锁的补锁时机从 `requestFullscreen().then` 改到 `fullscreenchange` 事件（XWEB 里 then 有时根本不兑现，事件一定会来），并保留点击手势里那次同步调用（含 `screen.lockOrientation` / webkit / moz 老接口回落）；「真的横过来了吗」改为同时看 `matchMedia(orientation: landscape)`、`visualViewport` 宽高比、`screen.orientation` 的 type/angle（XWEB 的 angle 常年是 0，只看它会误报），提示延到 2 秒且按点击轮次去重；全屏被拒时依次回落 `document.body` + webkit。'
c = c.replace(old, nw)
fs.writeFileSync('CHANGELOG.md', c)

let r = fs.readFileSync('README.md', 'utf8')
const row = r.split('\n').find((l) => l.startsWith('| v1.8.59 |'))
if (!row) throw new Error('readme row missing')
const rep = row.replace(
  /「横屏全屏」改成在手势里同步锁方向[^|]*$/,
  '「横屏全屏」的补锁时机改到 `fullscreenchange` 事件（并保留手势里那次同步调用 + `lockOrientation` 老接口回落），「有没有真横过来」三个口径一起看（`matchMedia` / `visualViewport` / `screen.orientation`），锁不住时 2 秒后弹提示让用户开自动旋转 |'
)
if (rep === row) throw new Error('readme row changed nothing')
r = r.replace(row, rep)
fs.writeFileSync('README.md', r)
console.log('ok')
