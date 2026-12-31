import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
const source = fs.readFileSync(new URL('../src/widget.js', import.meta.url), 'utf8')
function block(name, next) {
  const start = source.indexOf('  function ' + name + '(')
  const end = source.indexOf('  function ' + next + '(', start)
  assert.ok(start >= 0 && end > start)
  return source.slice(start, end)
}
const sounds = []
const app = {
  remotePending: false, setTimeout, AbortController,
  data: null, remote: null, remoteMode: true, remoteSince: 1, remoteRequest: 0, hideBubble() {},
  stream: null, streamTimer: null, streamRetry: 0, clearTimeout,
  panel: { isOpen: () => true, render() {} }, paint() {},
  bubbleSeeded: false, playedKeys: {}, bubbleQueue: [],
  bubbleCandidates: () => app.remote.feed.human,
  forgetOldKeys() {}, playLevel(level) { sounds.push(level) },
  pumpBubble() { for (const item of app.bubbleQueue.splice(0)) app.playedKeys[item.key] = 1 },
}
vm.runInNewContext(block('autoBubble', 'hideBubble') + '\n' + block('loadRemote', 'paint'), app)
async function snapshot(status, keys) {
  app.fetch = async () => ({ status, ok: status === 200, json: async () => ({ device: {trusted:true}, feed: {human: keys.map(key => ({key, level: 1}))} }) })
  app.loadRemote()
  await new Promise(resolve => setImmediate(resolve))
}
await snapshot(200, ['old'])
assert.deepEqual(sounds, [])
await snapshot(200, ['old','new'])
await snapshot(200, ['old','new'])
assert.deepEqual(sounds, [1], 'mobile notification missing or repeated')
for (const status of [401, 403]) {
  await snapshot(status, [])
  assert.ok(!app.remote?.device?.trusted, 'stale trusted device')
  assert.ok(!app.remote?.feed, 'stale feed')
  await snapshot(200, ['old','new'])
  assert.equal(app.remote.device.trusted, true)
  assert.deepEqual(sounds, [1])
}
console.log('mobile snapshot: initial silence, incremental alert, deduplication, 401/403 and recovery passed')
