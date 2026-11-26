// v1.8.3 验证：公网口必须能拿到悬浮球脚本，其它 /__myphone/* 仍然 404
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createGate } from '../src/gate.js'
import { MyPhoneState } from '../src/state.js'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mphpub-'))
const state = new MyPhoneState(home)
state.load()
state.patchSettings({ lanEnabled: true, lanPort: 18310, publicPort: 18311, tunnelEnabled: false, autoOffMinutes: 0 })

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

const get = (port, p) =>
  new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: p, method: 'GET' }, (res) => {
      let body = ''
      res.on('data', (c) => (body += c))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
    })
    req.on('error', (e) => resolve({ status: 0, headers: {}, body: String(e.message) }))
    req.end()
  })

const gate = createGate({
  state,
  log: { info() {}, warn() {}, error() {} },
  getAddresses: () => [],
  getStatus: () => ({ running: true, phase: 'idle' }),
  logFile: path.join(home, 'pair.log'),
})
await gate.startAdmin(0)
await gate.startPublic(18311)

const w = await get(18311, '/__myphone/widget.js?v=1')
check('公网口能拿到 widget.js', w.status === 200 && /javascript/.test(String(w.headers['content-type'])), `HTTP ${w.status}`)
check('widget.js 是内容不是报错页', w.body.includes('dmp-w-img') && w.body.length > 20000, `${w.body.length}B`)

const a = await get(18311, '/__myphone/audio.js')
check('公网口能拿到 audio.js', a.status === 200 && a.body.includes('__dshMyPhoneAudio'), `HTTP ${a.status}`)

const panel = await get(18311, '/__myphone/panel')
check('公网口仍然拒绝面板接口', panel.status === 404, `HTTP ${panel.status}`)

const icon = await get(18311, '/__myphone/icon-fab.png')
check('公网口仍然放行图标', icon.status === 200, `HTTP ${icon.status}`)

// v1.8.56：PWA —— 「添加到主屏幕」是在无会话的情况下拉 manifest 和图标的，
// 所以这几条必须不经登录就 200，而且 manifest 要指向插件自己的图标。
const man = await get(18311, '/__myphone/manifest.webmanifest')
check('公网口能拿到 manifest', man.status === 200, `HTTP ${man.status}`)
check(
  'manifest 是 json 类型',
  /application\/manifest\+json/.test(String(man.headers['content-type'])),
  String(man.headers['content-type']),
)
let manJson = null
try {
  manJson = JSON.parse(man.body)
} catch {
  manJson = null
}
check('manifest 能被解析成 JSON', Boolean(manJson))
check(
  'manifest 指向插件自己的图标',
  Boolean(manJson) && manJson.icons.every((i) => String(i.src).startsWith('/__myphone/')),
  manJson ? manJson.icons.map((i) => i.src).join(' ') : '',
)
check(
  'manifest 的 scope/start_url 是站点根（不能缩到 /__myphone/）',
  Boolean(manJson) && manJson.scope === '/' && manJson.start_url === '/',
  manJson ? `${manJson.scope} ${manJson.start_url}` : '',
)
const i192 = await get(18311, '/__myphone/icon-192.png')
check('公网口能拿到 192 图标', i192.status === 200 && /image\/png/.test(String(i192.headers['content-type'])), `HTTP ${i192.status}`)
const i512 = await get(18311, '/__myphone/icon-512.png')
check('公网口能拿到 512 图标', i512.status === 200, `HTTP ${i512.status}`)
const imask = await get(18311, '/__myphone/icon-maskable-512.png')
check('公网口能拿到 maskable 图标', imask.status === 200, `HTTP ${imask.status}`)

await gate.close?.()
state.stop?.()
console.log(`\n${ok}/${ok + fail} 通过`)
process.exit(fail ? 1 : 0)
