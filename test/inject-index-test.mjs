// 验证注入行拼进真实 index.html 之后的效果：我们的 manifest 必须排在宿主自带那条前面
import fs from 'node:fs'
import { apply } from '../src/index.js'
import { HEAD_HTML } from '../src/pwa.js'

const buf = fs.readFileSync('H:/deepseek/resources/app.asar')
const headerSize = buf.readUInt32LE(12)
const header = JSON.parse(buf.subarray(16, 16 + headerSize).toString('utf8'))
const base = 16 + headerSize
function find(node, prefix, target) {
  for (const [name, ent] of Object.entries(node.files || {})) {
    const p = prefix ? prefix + '/' + name : name
    if (ent.files) {
      const r = find(ent, p, target)
      if (r) return r
    } else if (p.endsWith(target)) return { p, size: ent.size, offset: Number(ent.offset) }
  }
  return null
}
const idx = find(header, '', 'dsh-web-frontend/dist/index.html')
const html = buf.subarray(base + idx.offset, base + idx.offset + idx.size).toString('utf8')

// 宿主 renderIndexInjections 的等价实现（照 dsh-host-webserver/lib/index.js 抄）
function renderRow(row) {
  switch (row.kind) {
    case 'script':
      return { placement: row.placement, markup: `<script>${row.text}<\/script>` }
    case 'style':
      return { placement: 'head', markup: `<style>${row.text}</style>` }
    case 'html':
      return { placement: row.placement, markup: row.html }
    default:
      return { placement: 'head', markup: '' }
  }
}
function renderIndexInjections(htmlIn, rows) {
  let head = ''
  let body = ''
  for (const row of rows) {
    const r = renderRow(row)
    if (r.placement === 'head') head += r.markup
    else body += r.markup
  }
  let out = htmlIn
  if (head) {
    const open = /<head(?:\s[^>]*)?>/i.exec(out)
    out = out.slice(0, open.index + open[0].length) + head + out.slice(open.index + open[0].length)
  }
  if (body) {
    const open = /<body(?:\s[^>]*)?>/i.exec(out)
    out = out.slice(0, open.index + open[0].length) + body + out.slice(open.index + open[0].length)
  }
  return out
}

// 假的 ctx：只实现注入监听；`inject` 给一个空实现，免得 apply() 顺带把整个服务拉起来
const handlers = []
apply({ on: (evt, fn) => (evt === 'webserver/index-inject' ? handlers.push(fn) : null), inject: () => {} })
const table = []
handlers[0](table)
const out = renderIndexInjections(html, table)

let ok = 0
let fail = 0
const check = (name, cond, extra = '') => (cond ? (ok++, console.log('✓', name, extra)) : (fail++, console.log('✗', name, extra)))

const ourManifest = out.indexOf('href="/__myphone/manifest.webmanifest"')
const hostManifest = out.indexOf('href="./manifest.webmanifest"')
check('注入后的 html 里有我们的 manifest', ourManifest >= 0, `@${ourManifest}`)
check('注入后的 html 里还有宿主那条', hostManifest >= 0, `@${hostManifest}`)
check('我们的 manifest 排在宿主那条前面（浏览器会用我们这条）', ourManifest >= 0 && ourManifest < hostManifest, `${ourManifest} < ${hostManifest}`)

const styleAt = out.indexOf('__dshMyPhoneMobile')
const firstCss = out.indexOf('rel="stylesheet"')
check('补丁 CSS 写进 head 了', styleAt >= 0, `@${styleAt}`)
check('补丁 CSS 排在宿主样式表前面', styleAt >= 0 && styleAt < firstCss, `${styleAt} < ${firstCss}`)

const widgetAt = out.indexOf('/__myphone/widget.js')
const bodyAt = out.indexOf('<body')
check('悬浮球脚本在 body 里', widgetAt > bodyAt && bodyAt >= 0, `widget@${widgetAt} body@${bodyAt}`)

check('head 里有 apple-touch-icon', out.includes('rel="apple-touch-icon"'))
check('没破坏宿主自己的 <title>', out.includes('<title>DeepSeek Harness</title>'))
check('没破坏入口 script', out.includes('./assets/index-'))
check('页面只有一个 <head>', (out.match(/<head/g) || []).length === 1, out.match(/<head/g)?.length)

fs.writeFileSync('H:/因爱而生的鱼/dsh-my-phone/test/probes/injected-index.html', out)
console.log(`\n${ok}/${ok + fail} 通过（注入结果已写到 test/probes/injected-index.html）`)
process.exit(fail ? 1 : 0)
