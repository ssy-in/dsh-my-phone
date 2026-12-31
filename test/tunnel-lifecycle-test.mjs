import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import cp from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { TunnelManager } from '../src/tunnel.js'

const original = { spawn: cp.spawn, setTimeout, clearTimeout }
const timers = new Map()
const children = []
const hooks = process.listenerCount('exit')
const manager = new TunnelManager({ log: {} })
const start = () => manager.start({ binary: process.execPath, target: 'http://127.0.0.1' })
const ready = (child, name) => child.stderr.emit('data', 'https://' + name + '.trycloudflare.com')
const failures = []
try {
  cp.spawn = () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(), stderr: new EventEmitter(), killed: false,
      kill() { this.killed = true; return true }, // exit is deliberately asynchronous
    })
    children.push(child)
    return child
  }
  syncBuiltinESMExports()
  globalThis.setTimeout = (fn, ms) => { timers.set(fn, ms); return fn }
  globalThis.clearTimeout = id => timers.delete(id)
  const pending = start()
  const stalled = children.at(-1)
  const deadline = [...timers.keys()].find(id => timers.get(id) === 45000)
  assert.ok(deadline)
  timers.delete(deadline)
  deadline()
  const status = await pending
  if (status.phase !== 'error' || !stalled.killed || manager.proc) failures.push('timeout did not retire stalled process')
  manager.stop()
  stalled.emit('exit', 1)

  const first = start()
  const a = children.at(-1)
  ready(a, 'first')
  await first
  manager.stop()
  const second = start()
  const b = children.at(-1)
  ready(b, 'second')
  await second
  a.emit('exit', 1)
  ready(a, 'stale')
  a.emit('error', new Error('late'))
  if (manager.proc !== b || manager.url !== 'https://second.trycloudflare.com' || manager.phase !== 'running') failures.push('old callbacks overwrote new process')
  if (process.listenerCount('exit') !== hooks + 1) failures.push('lost current exit hook')
  manager.stop()
  if (!b.killed) failures.push('new child orphaned')
  assert.deepEqual(failures, [])
  const aborted = start()
  manager.stop()
  assert.equal((await aborted).phase, 'idle')
  const failed = start()
  children.at(-1).emit('error', new Error('spawn failed'))
  assert.equal((await failed).phase, 'error')
  assert.equal(manager.proc, null)
  assert.equal(timers.size, 0)
  assert.equal(process.listenerCount('exit'), hooks)
  console.log('PASS timeout, restart, stale events, cancellation, spawn error, cleanup')
} finally {
  manager.stop()
  cp.spawn = original.spawn
  syncBuiltinESMExports()
  globalThis.setTimeout = original.setTimeout
  globalThis.clearTimeout = original.clearTimeout
}
