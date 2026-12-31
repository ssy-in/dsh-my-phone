import assert from 'node:assert/strict'
import http from 'node:http'
import https from 'node:https'
import fs from 'node:fs'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { createGate } from '../src/gate.js'
import { createSession } from '../src/session.js'
import { signDeviceToken } from '../src/pair.js'

const secure = process.argv.includes('--tls')
const host = secure ? https.createServer({ key: fs.readFileSync(process.env.TEST_KEY), cert: fs.readFileSync(process.env.TEST_CERT) }) : http.createServer()
let exchanges = 0
host.on('request', (req, res) => {
  if (req.url === '/?token=test') {
    res.writeHead(303, { 'set-cookie': `dsh-auth-test=${++exchanges}; HttpOnly` }).end()
  } else res.end(req.headers.cookie === 'dsh-auth-test=1' ? 'home' : 'wrong session')
})
const peers = new Set()
host.on('upgrade', (req, socket) => {
  peers.add(socket)
  socket.on('close', () => peers.delete(socket))
  socket.on('error', () => socket.destroy())
  if (req.url === '/rotate' && req.headers.cookie !== 'dsh-auth-test=2') {
    socket.end('HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n')
    return
  }
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n')
  socket.pipe(socket)
})
host.listen(0, '127.0.0.1')
await once(host, 'listening')
const webServer = { port: host.address().port, protocol: secure ? 'https:' : 'http:' }
const session = createSession({ ctx: { webServer, emit(_, event, base, entries) { entries.push({url: base + '?token=test'}) } } })
const state = { settings: { lanEnabled: true }, devices: [{ id: 'test', trustedAt: 1 }], secret: Buffer.alloc(32), touchDevice() {} }
const cookie = 'myphone_dev=' + signDeviceToken(state.secret, 'test')
const gate = createGate({ state, session })
const port = await gate.startPublic(0, '127.0.0.1')
function upgrade(path) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path, headers: { cookie, connection: 'Upgrade', upgrade: 'websocket' }, signal: AbortSignal.timeout(25000) })
    req.on('upgrade', (_, socket) => resolve(socket))
    req.on('response', res => { res.resume(); reject(new Error(`Upgrade: ${res.statusCode}`)) })
    req.on('error', reject)
  })
}
try {
  const home = await fetch(`http://127.0.0.1:${port}/`, { headers: { cookie, connection: 'close' } })
  assert.equal(home.status, 200)
  assert.equal(await home.text(), 'home')
  const socket = await upgrade('/idle')
  try {
    await delay(16000)
    assert.ok(!socket.destroyed, 'idle upgrade closed after 15 seconds')
    socket.write('ping')
    const [data] = await once(socket, 'data', {signal: AbortSignal.timeout(2000)})
    assert.equal(data.toString(), 'ping')
  } finally { socket.destroy() }
  const renewed = await upgrade('/rotate')
  renewed.destroy()
  assert.equal(exchanges, 2)
  console.log(webServer.protocol, 'home, idle upgrade and 401 recovery passed')
} finally {
  for (const peer of peers) peer.destroy()
  host.close()
  await gate.close()
}
