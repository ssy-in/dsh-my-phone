import assert from 'node:assert/strict'
import http from 'node:http'
import { createSession } from '../src/session.js'

const server = http.createServer((req, res) => {
  if (req.url === '/?token=launch-secret') {
    res.writeHead(303, { 'set-cookie': ['dsh-auth-test=ok; HttpOnly; Path=/'] })
    res.end()
    return
  }
  res.writeHead(401)
  res.end('missing launch token')
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port
const webServer = { port, protocol: 'http:' }
let emitted = 0
const ctx = {
  webServer,
  emit(subject, event, baseUrl, entries) {
    assert.equal(subject, webServer)
    assert.equal(event, 'webserver/entry-url')
    emitted += 1
    entries.push({ label: 'dsh web', url: `${baseUrl}?token=launch-secret`, open: true })
  },
}

try {
  const session = createSession({ ctx })
  const first = await session.get()
  assert.equal(first.cookie, 'dsh-auth-test=ok')
  assert.equal(first.authority, `127.0.0.1:${port}`)
  assert.equal(emitted, 1)
  assert.equal((await session.get()).cookie, first.cookie)
  assert.equal(emitted, 1, 'cached browser session should not recollect the launch URL')

  const legacy = createSession({
    ctx: {
      webServer,
      connection: { authenticatedUrl: (base) => `${base}?token=launch-secret` },
    },
  })
  assert.equal((await legacy.get()).cookie, 'dsh-auth-test=ok')
  console.log('✓ new DSH entry-url and legacy authenticatedUrl both establish the proxy session')
} finally {
  await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
}
