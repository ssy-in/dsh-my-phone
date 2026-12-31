import http from 'node:http'
import https from 'node:https'

/**
 * Holds the *official* DSH browser session used for every proxied request.
 *
 * This is the whole point of the design: the plugin never reads
 * `.credentials.yaml` and never forges a cookie. It asks the host for its
 * tokenised entry URL (`webserver/entry-url` on current DSH),
 * performs the token exchange against loopback exactly like a browser would,
 * and keeps the resulting Set-Cookie in memory.
 *
 * If DSH changes its cookie format, this file keeps working — the host mints it.
 */
export function createSession({ ctx }) {
  let cached = null
  let inflight = null

  function endpoint() {
    const port = ctx?.webServer?.port
    const protocol = ctx?.webServer?.protocol ?? 'http:'
    if (!port) throw new Error('dsh-my-phone: ctx.webServer.port 不可用')
    return { base: `${protocol}//127.0.0.1:${port}`, authority: `127.0.0.1:${port}` }
  }

  function launchUrl(base) {
    const connection = ctx?.connection
    if (typeof connection?.authenticatedUrl === 'function') {
      return connection.authenticatedUrl(`${base}/`)
    }

    // DSH 0.2.3+ moved browser launch authentication behind the token plugin.
    // Actively collect the URL: this event may have fired before the plugin
    // started, and WebServer events are scoped to their WebServer subject.
    if (typeof ctx?.emit !== 'function' || !ctx?.webServer) {
      throw new Error('dsh-my-phone: 当前 DSH 未提供 webserver/entry-url 令牌入口')
    }
    const entries = []
    ctx.emit(ctx.webServer, 'webserver/entry-url', `${base}/`, entries)
    const expected = new URL(`${base}/`)
    const matches = entries.flatMap((entry) => {
      try {
        const url = new URL(String(entry?.url || ''))
        const tokens = url.searchParams.getAll('token')
        if (url.origin !== expected.origin || url.pathname !== expected.pathname || tokens.length !== 1 || !tokens[0]) return []
        return [url]
      } catch {
        return []
      }
    })
    if (matches.length !== 1) {
      throw new Error(`dsh-my-phone: DSH 启动令牌入口不可用（匹配 ${matches.length} 个）`)
    }
    return matches[0]
  }

  function exchange(url) {
    return new Promise((resolve, reject) => {
      const target = url instanceof URL ? url : new URL(url)
      const transport = target.protocol === 'https:' ? https : http
      if (target.protocol !== 'http:' && target.protocol !== 'https:') {
        reject(new Error(`dsh-my-phone: 不支持的本地认证协议 ${target.protocol}`))
        return
      }
      const req = transport.get(target, { headers: { 'user-agent': 'dsh-my-phone/0.1' } }, (res) => {
        res.resume()
        const raw = res.headers['set-cookie']
        const list = Array.isArray(raw) ? raw : raw ? [raw] : []
        const cookie = list.find((c) => c.startsWith('dsh-auth-'))
        if (!cookie) {
          reject(new Error(`dsh-my-phone: 令牌交换未返回 dsh-auth cookie（HTTP ${res.statusCode}）`))
          return
        }
        resolve(cookie.split(';')[0])
      })
      req.on('error', reject)
      req.setTimeout(10_000, () => req.destroy(Object.assign(new Error('令牌交换超时'), { code: 'ETIMEDOUT' })))
    })
  }

  return {
    async get() {
      if (cached) return cached
      if (inflight) return inflight
      inflight = (async () => {
        const { base, authority } = endpoint()
        const cookie = await exchange(launchUrl(base))
        cached = { base, authority, cookie }
        return cached
      })().finally(() => {
        inflight = null
      })
      return inflight
    },
    invalidate(expired) {
      if (expired && expired !== cached) return
      cached = null
    },
    /** Synchronous view of the cached session, for upgrade fast-paths. */
    peek() {
      return cached
    },
    get cachedAuthority() {
      return cached?.authority ?? null
    },
  }
}
