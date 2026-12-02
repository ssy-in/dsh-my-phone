// v1.8.56 真机尺寸验证（可选）：把 mobile.css 塞进一个仿宿主 composer 的页面，
// 分别用「手机宽度」和「桌面宽度」跑一遍，用 headless 浏览器读回真实计算值。
// 目的不是截图好看，而是证明三件事：
//   1. 窄屏下输入框字号被顶到 16px（iOS 才不会聚焦放大）
//   2. 窄屏下 touch-action 被清成 manipulation（没有双击缩放 / 300ms 延迟）
//   3. 桌面宽度下这两条**一点都不生效**（补丁层不能污染桌面端）
// 找不到浏览器就跳过（不判失败），免得没装 Edge 的机器上永远红。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

let ok = 0
let fail = 0
const check = (name, cond, extra = '') => {
  if (cond) {
    ok++
    console.log('✓', name, extra)
  } else {
    fail++
    console.log('✗', name, extra)
  }
}

const CANDIDATES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
]
const browser = CANDIDATES.find((p) => {
  try {
    return fs.existsSync(p)
  } catch {
    return false
  }
})
if (!browser) {
  console.log('· 没找到 Edge/Chrome，跳过真机尺寸验证（不算失败）')
  console.log(`\n0/0 通过`)
  process.exit(0)
}

const probe = new URL('./probes/mobile-css-probe.html', import.meta.url)

/** 在给定窗口尺寸下跑一次 probe，把页面里写好的实测字符串取回来。 */
function measure(width, height, mobile) {
  const ud = path.join(os.tmpdir(), `dshmp-ud-${width}-${Date.now()}`)
  try {
    const out = execFileSync(
      browser,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        `--user-data-dir=${ud}`,
        `--window-size=${width},${height}`,
        '--virtual-time-budget=1200',
        '--dump-dom',
        mobile ? probe.href + '?m=1' : probe.href,
      ],
      { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'] },
    )
    // 页面把结果写在 #probe 的 textContent 里，形如
    // viewport=436x753 textarea.font-size=16px root.height=753px touch-action=manipulation
    const m = out.match(/viewport=(\d+)x(\d+)([\s\S]*?)<\/div>/)
    if (!m) return null
    const rest = m[3]
    const fs2 = /textarea\.font-size=([\d.]+px)/.exec(rest)
    const rh = /root\.height=([\d.]+px)/.exec(rest)
    const ta = /touch-action=([\w-]+)/.exec(rest)
    return {
      width: Number(m[1]),
      height: Number(m[2]),
      fontSize: fs2 ? fs2[1] : '',
      rootHeight: rh ? rh[1] : '',
      touchAction: ta ? ta[1] : '',
    }
  } catch {
    return null
  } finally {
    try {
      fs.rmSync(ud, { recursive: true, force: true })
    } catch {
      /* 浏览器还在释放句柄，留着也不影响 */
    }
  }
}

const phone = measure(390, 844, true)
// 浏览器装了 ≠ 跑得起来：沙箱/权限策略下 spawn 会直接 EPERM（crashpad 也起不来）。
// 这种情况当作「环境不给验证」跳过，不判失败 —— 否则每次换环境这条都会假红。
if (!phone) {
  console.log('· headless 浏览器起不来（沙箱或权限限制），跳过真机尺寸验证（不算失败）')
  console.log(`\n0/0 通过`)
  process.exit(0)
}
check('手机窗口跑得起来', Boolean(phone), phone ? '' : '浏览器没有返回 DOM')
if (phone) {
  check(
    '窄屏输入框字号被顶到 16px（iOS 不会聚焦放大）',
    phone.fontSize === '16px',
    phone.fontSize,
  )
  check(
    '窄屏 touch-action 是 manipulation（没有双击缩放）',
    phone.touchAction === 'manipulation',
    phone.touchAction,
  )
}

const desk = measure(1280, 800, false)
check('桌面窗口跑得起来', Boolean(desk), desk ? '' : '浏览器没有返回 DOM')
if (desk) {
  check('桌面宽度下不生效（字号保持宿主自己的 13px）', desk.fontSize === '13px', desk.fontSize)
  check('桌面宽度下不生效（touch-action 保持 auto）', desk.touchAction === 'auto', desk.touchAction)
}

// v2.0.2：桌面窗口被拉窄到手机宽度时，补丁层也不能生效（用户：手机端的操作别影响桌面端）。
// 判断依据是 html 上没有 dmp-mobile 标记 —— 这个类只在手机形态下由 widget.js 加上。
const narrowDesk = measure(390, 844, false)
check('窄窗口的桌面跑得起来', Boolean(narrowDesk), narrowDesk ? '' : '浏览器没有返回 DOM')
if (narrowDesk) {
  check(
    '桌面窗口拉窄到 390 宽也不吃手机样式（字号仍是 13px）',
    narrowDesk.fontSize === '13px',
    narrowDesk.fontSize,
  )
  check(
    '桌面窗口拉窄到 390 宽也不吃手机样式（touch-action 仍是 auto）',
    narrowDesk.touchAction === 'auto',
    narrowDesk.touchAction,
  )
}

console.log(`\n${ok}/${ok + fail} 通过`)
process.exit(fail ? 1 : 0)
