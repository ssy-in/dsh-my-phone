import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { TunnelManager } from '../src/tunnel.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "myphone ' [sig]-"))
const dest = path.join(dir, 'cloudflared.exe')
const payload = Buffer.alloc(8 * 1024 * 1024)
payload.write('MZ')
const original = { get: https.get, spawnSync: childProcess.spawnSync, platform: Object.getOwnPropertyDescriptor(process, 'platform') }
const manager = new TunnelManager({ log: {} })
let result = { error: Object.assign(new Error('spawn EPERM'), { code: 'EPERM' }) }
let invocation
try {
  Object.defineProperty(process, 'platform', { value: 'win32' })
  https.get = (_url, _options, receive) => {
    const req = new EventEmitter()
    req.setTimeout = () => {}
    const res = Readable.from([payload])
    res.statusCode = 200
    res.headers = { 'content-length': String(payload.length) }
    receive(res)
    return req
  }
  childProcess.spawnSync = (exe, args, opts) => {
    invocation = { exe, args, opts }
    return result
  }
  syncBuiltinESMExports()
  fs.writeFileSync(dest, 'previous')
  await assert.rejects(manager.download(dir), /签名/)
  assert.equal(fs.readFileSync(dest, 'utf8'), 'previous')
  assert.equal(path.dirname(invocation.opts.env.MY_PHONE_VERIFY_EXE), dir)
  assert.ok(!invocation.args.join(' ').includes(dir))
  assert.match(invocation.args.at(-1), /-LiteralPath \$env:MY_PHONE_VERIFY_EXE/)
  const stale = `${dest}.part.sig.txt`
  fs.writeFileSync(stale, 'Valid|CN=Cloudflare, Inc.')
  for (result of [{ status: 2 }, { status: 1 }, { signal: 'SIGTERM', status: null }, { error: new Error('timeout'), status: 0 }]) {
    await assert.rejects(manager.download(dir), /签名/)
    assert.equal(fs.readFileSync(dest, 'utf8'), 'previous')
    assert.deepEqual(fs.readdirSync(dir).sort(), ['cloudflared.exe', 'cloudflared.exe.part.sig.txt'])
  }
  result = { status: 0 }
  assert.equal(await manager.download(dir), dest)
  assert.ok(fs.readFileSync(dest).equals(payload))
  Object.defineProperty(process, 'platform', { value: 'linux' })
  await assert.rejects(manager.download(dir), /手动配置/)
  console.log('OK: verification required, stale files ignored, paths isolated, verified binary installed')
} finally {
  https.get = original.get
  childProcess.spawnSync = original.spawnSync
  Object.defineProperty(process, 'platform', original.platform)
  syncBuiltinESMExports()
  fs.rmSync(dir, { recursive: true, force: true })
}
