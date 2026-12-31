// Owns entry startup, reconciliation, and shutdown, including late port bindings.
export function createEntrySync({ state, gate, tunnel, log, hostOf, ensureCloudflared }) {
  let disposed = false
  let syncing = false
  // A listener can finish binding after disposal. Close it again once settled.
  function retired() {
    if (!disposed) return false
    void gate.close().catch(err => log.error('[dsh-my-phone] 关闭入口失败', err))
    return true
  }
  function dispose() {
    if (disposed) return
    disposed = true
    syncPending = false
    tunnel.stop()
    retired()
  }
  let syncPending = false
  /**
   * 单飞 + 补跑：面板每 5 秒轮询、用户连点开关、空闲收口三者很容易撞在一起。
   * 以前撞上时后一次直接 return —— 设置已经落盘，监听器却没跟着动，
   * 于是出现「设置是关的、入口还开着」。现在把这次请求记成 pending，跑完再来一轮。
   */
  async function sync() {
    if (disposed) return
    if (syncing) {
      if (!state.settings.tunnelEnabled) tunnel.stop()
      syncPending = true
      return
    }
    syncing = true
    try {
      const s = state.settings
      // 管理口和入口口绝不能是同一个端口号：Windows 允许 127.0.0.1:8081 和 0.0.0.0:8081 同时监听，
      // 但回环流量永远先命中最具体的那个 —— cloudflared 转 127.0.0.1:8081 会打到「管理口」上，
      // 那边没有 /__myphone/pair，于是扫码直接 404。
      let wantPublic = Number(s.publicPort) || 8081
      if (wantPublic === Number(s.lanPort)) wantPublic += 1
      await gate.startAdmin(s.lanPort)
      if (retired()) return
      if (s.lanEnabled || s.tunnelEnabled) await gate.startPublic(wantPublic)
      else await gate.stopPublic()
      if (retired()) return
      // 兜底：万一两边回退到了同一个号，把入口口再往后挪一格
      if (gate.publicPort && gate.adminPort && gate.publicPort === gate.adminPort) {
        await gate.stopPublic()
        if (retired()) return
        await gate.startPublic(gate.adminPort + 1)
        if (retired()) return
      }

      // 端口被占用时 gate 会自动往后找：把真实端口写回去，二维码和地址才是对的
      if (gate.adminPort !== s.lanPort || (gate.publicPort ?? s.publicPort) !== s.publicPort) {
        state.patchSettings({
          lanPort: gate.adminPort ?? s.lanPort,
          publicPort: gate.publicPort ?? s.publicPort,
        })
      }

      if (s.tunnelEnabled && gate.publicPort) {
        const binary = await ensureCloudflared()
        // Settings can be replaced rather than mutated while the download runs.
        if (disposed || !state.settings.tunnelEnabled || !gate.publicPort) return
        if (binary) {
          const before = state.settings.lastTunnelUrl || ''
          await tunnel.start({ target: 'http://127.0.0.1:' + gate.publicPort, binary })
          if (disposed || !state.settings.tunnelEnabled) {
            tunnel.stop()
            return
          }
          // 快速隧道的域名是「隧道一起就随机分配」的：重启 DSH、关掉再开外网、cloudflared 崩了重来，
          // 都会换一个新的。手机存的书签因此会失效 —— 记下上一次的地址，变了就在面板里说清楚，
          // 免得用户以为是设备被踢了。
          const now = String(tunnel.url || '').replace(/\/$/, '')
          if (now && now !== before) {
            if (before) {
              gate.noteEvent?.('tunnel', '外网地址已变更，请重新扫码。')
            }
            state.patchSettings({ lastTunnelUrl: now })
          }
        } else {
          log.error('[dsh-my-phone] 外网通道没准备好，暂时只有局域网地址可用')
        }
      } else {
        tunnel.stop()
      }
    } catch (err) {
      log.error('[dsh-my-phone] 应用设置失败', err)
    } finally {
      syncing = false
      if (!disposed && syncPending) {
        syncPending = false
        sync().catch((err) => log.error('[dsh-my-phone] 补跑设置失败', err))
      }
    }
  }
  return { sync, dispose }
}
