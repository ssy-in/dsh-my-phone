import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describeMode } from '../src/modes.js'

const source = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')
function section(start, end) {
  const from = source.indexOf(start)
  const to = source.indexOf(end, from + start.length)
  assert.ok(from >= 0 && to > from, `Missing source section: ${start}`)
  return source.slice(from, to)
}

// Exercise the real listener registrations without opening HTTP listeners or a tunnel.
const listeners = new Map()
const events = []
let now = 1000
const gate = { noteEvent: (kind, text) => events.push({ kind, text }), publicPort: 8081 }
const globals = { gate, Date: { now: () => now }, log: { info() {}, error() {} } }
runInNewContext(section('  const disposeTurnWatch', '  // 宿主层错误留日志'), {
  ...globals,
  ctx: { on: (name, fn) => { listeners.set(name, fn) } },
  runningTurns: new Map(), ctxWarned: new Map(), liveSessionTitles: new Map(),
  sessionTitleOf: (session) => session.id, contextRatio: () => 0, describeMode,
})
const session = { id: 'A' }
const emit = (type, data, target = session) => listeners.get('session/event')(target, { type, data })
const start = (turn) => emit('turn/start', { turn })
const end = (turn, kind) => emit('turn/end', { turn, reason: { kind } })
const attempt = (turn, step = 0) => emit('assistant/attempt', { turn, step })
const config = { model: 'test' }
const request = async (turn, step = 0, aborted = false) => {
  const actual = await listeners.get('agent/request')({ agent: { session }, turn, step, signal: { aborted } }, async () => config)
  assert.equal(actual, config)
}
const count = (kind) => events.filter((e) => e.kind === kind).length

start(1)
end(1, 'completed')
assert.equal(count('turnok'), 0)
start(2)
emit('step/start', { turn: 2 })
end(2, 'completed')
end(2, 'completed')
assert.equal(count('turnok'), 1)
start(3)
attempt(3)
await request(3, 0, true)
end(3, 'aborted')
assert.equal(count('retry'), 0)
assert.equal(count('turnfail'), 0)
start(4)
await request(4)
attempt(4)
await request(4, 1)
assert.equal(count('retry'), 0)
await request(4)
assert.equal(count('retry'), 1)
await request(4)
attempt(4)
now += 179_999
await request(4)
assert.equal(count('retry'), 1)
attempt(4)
now++
await request(4)
assert.equal(count('retry'), 2)
end(4, 'error')
assert.equal(count('turnfail'), 1)
start(5)
attempt(5)
await request(5)
assert.equal(count('retry'), 3)

let tick
const tunnel = { status: { phase: 'starting' } }
const state = { settings: { tunnelEnabled: true } }
runInNewContext(section('  let tunnelRetryAt', '  const adminUrl'), {
  ...globals, tunnel, state,
  setInterval(fn) { tick = fn; return {} },
  sync: async () => {},
})
await tick()
now += 59_999
await tick()
assert.equal(count('tunneloutage'), 0)
now++
await tick()
now += 60_000
await tick()
assert.equal(count('tunneloutage'), 1)
tunnel.status.phase = 'running'
await tick()
tunnel.status.phase = 'starting'
await tick()
now += 60_000
await tick()
assert.equal(count('tunneloutage'), 2)
state.settings.tunnelEnabled = false
now += 60_000
await tick()
assert.equal(count('tunneloutage'), 2)
console.log('✓ 宿主事件回归通过（完成、停止、重试节流、持续外网故障）')
