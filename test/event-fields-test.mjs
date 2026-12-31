import assert from 'node:assert/strict'
import { watchTurns } from '../src/turn-watch.js'

// Send host events through the registered listener, not through source fragments.
const listeners = new Map()
const calls = []
const ctx = {
  on(key, fn) {
    listeners.set(key, fn)
    return () => listeners.delete(key)
  },
  get() { return undefined },
}
const gate = {
  noteAlert(kind, text, options) { calls.push([kind, options.ref, options.sticky]) },
  clearAlertRef(ref) { calls.push(['clear', ref]) },
  noteApproval(id, title, tool, request) { calls.push(['approve', id, title, tool, request]) },
}
const watcher = watchTurns({ ctx, gate, log: { info() {} }, liveSessionTitles: new Map(), runningTurns: new Map(), clockOf: String })
const emit = (type, data) => listeners.get('session/event')({ id: 'A', title: '审计' }, { type, data })
emit('tool/call', { name: 'ask_user_question', callId: 'a' })
assert.deepEqual(calls.shift(), ['question', 'ask:a', true])
emit('tool/result', { message: { toolCallId: 'a' } })
assert.deepEqual(calls.shift(), ['clear', 'ask:a'])
emit('tool/call', { toolName: 'ask_user_question', callId: 'b' })
assert.deepEqual(calls.shift(), ['question', 'ask:b', true])
emit('tool/call', { name: 'read', toolName: 'ask_user_question', callId: 'c' })
assert.equal(calls.length, 0)
emit('approval/asked', { id: 'req', toolName: 'read' })
assert.deepEqual(calls.shift(), ['approve', 'A', '审计', 'read', 'req'])
watcher.disposeTurnWatch()
watcher.disposeRetryWatch()
assert.equal(listeners.size, 0)
console.log('PASS event fields: question, result, legacy name, precedence, approval, disposal')
