// v1.8.56 验证：手机端补丁层（mobile.css）与 PWA 注入行
//  - 注入表里必须同时有「悬浮球脚本 / 补丁 CSS / PWA head 行」三块
//  - 重复采集不重复推（宿主热重载会把同一个表再问一遍）
//  - 补丁 CSS 只在窄屏生效，不能影响桌面端
import fs from 'node:fs'
import { apply } from '../src/index.js'
import { HEAD_HTML, MANIFEST_TEXT, MANIFEST_TYPE, PWA_FILES } from '../src/pwa.js'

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

// 假的 ctx：只实现 apply() 用到的 ctx.on
const handlers = []
const ctx = { on: (evt, fn) => (evt === 'webserver/index-inject' ? handlers.push(fn) : null) }
apply(ctx)
check('注册了注入监听', handlers.length === 1)

const table = []
handlers[0](table)
check('注入表从空变成 3 行', table.length === 3, `${table.length} 行`)

const widgetRow = table.find((r) => r.kind === 'script')
check('有悬浮球脚本行', Boolean(widgetRow) && widgetRow.text.includes('/__myphone/widget.js'))
check('脚本行放在 body', Boolean(widgetRow) && widgetRow.placement === 'body')

const cssRow = table.find((r) => r.kind === 'style')
check('有手机端补丁 CSS 行', Boolean(cssRow))
check(
  '补丁 CSS 内容完整（不是空壳）',
  Boolean(cssRow) && cssRow.text.includes('__dshMyPhoneMobile') && cssRow.text.length > 1500,
  cssRow ? `${cssRow.text.length}B` : '',
)
check(
  '补丁 CSS 全部锁在窄屏 @media 里',
  Boolean(cssRow) && cssRow.text.includes('@media (max-width: 767px)'),
)
check(
  '补丁 CSS 会压住 iOS 聚焦放大（16px 规则）',
  Boolean(cssRow) && cssRow.text.includes('font-size: 16px !important'),
)
check(
  '补丁 CSS 用了 dvh（100vh 在手机上是错的）',
  Boolean(cssRow) && cssRow.text.includes('100dvh'),
)
// v2.0.2：整份补丁层的选择器都挂在 html.dmp-mobile 下 —— 桌面窗口拉窄也不受影响
const bareSel = (() => {
  if (!cssRow) return ['(没有 CSS 行)']
  const noComment = cssRow.text.replace(/\/\*[\s\S]*?\*\//g, '')
  const bad = []
  let buf = ''
  for (const ch of noComment) {
    if (ch === '{') {
      const t = buf.trim()
      const isAt = t.startsWith('@')
      const isKfStep = /^(from|to|\d+%)$/.test(t)
      if (!isAt && !isKfStep) {
        for (const one of t.split(',')) {
          const s = one.trim()
          if (s && !s.startsWith('html.dmp-mobile')) bad.push(s)
        }
      }
      buf = ''
    } else if (ch === '}') {
      buf = ''
    } else buf += ch
  }
  return bad
})()
check(
  '补丁 CSS 全部锁在 html.dmp-mobile 下（桌面拉窄也不吃手机样式）',
  bareSel.length === 0,
  bareSel.length ? bareSel.slice(0, 3).join(' | ') : 'ok',
)

const headRow = table.find((r) => r.kind === 'html')
check('有 PWA head 行', Boolean(headRow))
check('head 行放在 head', Boolean(headRow) && headRow.placement === 'head')
check('head 行带 manifest', Boolean(headRow) && headRow.html.includes('/__myphone/manifest'))
check('head 行带 apple-touch-icon', Boolean(headRow) && headRow.html.includes('apple-touch-icon'))
check('head 行没硬塞宿主的 manifest 路径', Boolean(headRow) && !headRow.html.includes('./manifest.webmanifest'))

// 宿主热重载会把同一个表再问一遍：不能变成 6 行
handlers[0](table)
check('重复采集不重复推', table.length === 3, `${table.length} 行`)

// 已有别人推的 widget 行时，不该再塞第二条
const t2 = [{ kind: 'script', placement: 'body', text: '/* /__myphone/widget.js */' }]
handlers[0](t2)
check('别人推过悬浮球就不再重复', t2.filter((r) => r.kind === 'script').length === 1, `${t2.length} 行`)

// ==== pwa.js 的静态内容 ====
check('MANIFEST_TEXT 能解析', Boolean(JSON.parse(MANIFEST_TEXT)))
check('manifest 类型是 manifest+json', String(MANIFEST_TYPE).includes('manifest+json'))
check('manifest 的 display 是 standalone', JSON.parse(MANIFEST_TEXT).display === 'standalone')
check(
  'manifest 的图标都指向 /__myphone/',
  JSON.parse(MANIFEST_TEXT).icons.every((i) => i.src.startsWith('/__myphone/')),
)
check('HEAD_HTML 含 manifest link', HEAD_HTML.includes('rel="manifest"'))
check('HEAD_HTML 含 theme-color', HEAD_HTML.includes('name="theme-color"'))

// 图标文件真的存在，且尺寸和 manifest 里写的一致（写错安卓会静默忽略这个图标）
const declared = JSON.parse(MANIFEST_TEXT).icons
for (const [route, file] of Object.entries(PWA_FILES)) {
  const exists = fs.existsSync(file)
  check(`图标存在 ${route}`, exists, exists ? '' : String(file))
  if (!exists) continue
  const buf = fs.readFileSync(file)
  const w = buf.readUInt32BE(16)
  const h = buf.readUInt32BE(20)
  const want = (declared.find((i) => i.src === route) || {}).sizes || ''
  check(`图标尺寸和 manifest 一致 ${route}`, `${w}x${h}` === want, `${w}x${h} vs ${want}`)
}

console.log(`\n${ok}/${ok + fail} 通过`)
process.exit(fail ? 1 : 0)
