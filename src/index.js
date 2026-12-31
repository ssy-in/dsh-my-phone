import { createEntrySync } from './entry-sync.js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MyPhoneState } from './state.js'
import { createGate } from './gate.js'
import { createSession } from './session.js'
import { TunnelManager } from './tunnel.js'
import { registerPanel } from './panel.js'
import { watchTurns } from './turn-watch.js'
import { HEAD_HTML } from './pwa.js'

export const name = 'dsh-my-phone'
/**
 * 两个服务都必须写进 inject。
 *
 * `webServer` 用来拿端口、挂路由；`connection` 是官方的鉴权入口
 * （`ctx.connection.authenticatedUrl`）。
 *
 * 血的教训：cordis 的规则是「没在 inject 里声明过的服务，读 `ctx.xxx` 会直接抛
 * `cannot get property "xxx" without inject`」。之前为了规避「apply 不执行」
 * 把 connection 从 inject 里去掉，结果配对能成功、但每个代理请求都 503 —— 就是这个。
 */

const log = {
  info: (...args) => console.log(...args),
  error: (...args) => console.error(...args),
}

function dshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
}

/** 只取主机名，事件里没必要写全 URL。 */
function hostOf(url) {
  try {
    return new URL(String(url)).host
  } catch {
    return String(url || '').slice(0, 60)
  }
}

/**
 * 加载痕迹：模块被 import 时写一行，apply 跑起来时再写一行。
 * 出问题时看 `.dsh-my-phone/boot.log` 就能分清「宿主根本没用这个包」和
 * 「包加载了但 apply 没被调用」（后者通常是 inject 的服务没就位）。
 */
function markBoot(stage) {
  try {
    const dir = path.join(dshHome(), '.dsh-my-phone')
    fs.mkdirSync(dir, { recursive: true })
    fs.appendFileSync(
      path.join(dir, 'boot.log'),
      `${new Date().toISOString()} ${stage} pid=${process.pid} node=${process.versions.node}\n`,
    )
  } catch {
    /* 诊断失败不影响插件本身 */
  }
}

markBoot('imported')

/**
 * 挑一个手机真的能连上的地址。
 * 虚拟网卡（Hamachi/Radmin/VPN）经常排在前面，所以按「像不像家里 Wi-Fi」排序。
 */
function lanAddress() {
  const candidates = []
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list ?? []) {
      if (ni.family !== 'IPv4' || ni.internal) continue
      const ip = ni.address
      if (ip.startsWith('169.254.')) continue // 自动私有地址，连不通
      let score = 4
      if (ip.startsWith('192.168.')) score = 0
      else if (ip.startsWith('10.')) score = 1
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) score = 2
      candidates.push({ ip, score })
    }
  }
  candidates.sort((a, b) => a.score - b.score)
  return candidates[0]?.ip ?? '127.0.0.1'
}

function applyBody(ctx) {
  markBoot('applied')
  const state = new MyPhoneState(path.join(dshHome(), '.dsh-my-phone'))
  const session = createSession({ ctx })
  const tunnel = new TunnelManager({ log })

  let gate
  const addresses = () => {
    const out = []
    const s = state.settings
    // 外网地址排前面：手机在不在同一个 Wi-Fi 都能用，扫码就不用先想「我现在在哪」
    if (s.tunnelEnabled && tunnel.url) out.push(`${tunnel.url}/`)
    if (s.lanEnabled && gate?.publicPort) out.push(`http://${lanAddress()}:${gate.publicPort}/`)
    if (!out.length && gate?.publicPort) out.push(`http://${lanAddress()}:${gate.publicPort}/`)
    return out
  }

  /**
   * 二维码用哪条地址（用户定的规则，写死在这儿，免得以后又漂）：
   *   外网开关开着  → 固定给 https 隧道地址（手机在不在同一个 Wi-Fi 都能扫得动）；
   *   外网开关关着  → 给局域网 IP 地址。
   * 外网开着但隧道还没起来时返回空串 —— 前端会说「入口还在准备」，绝不悄悄换成 IP，
   * 否则用户以为配好了，拿出去却连不上。
   */
  const qrBase = () => {
    const s = state.settings
    if (s.tunnelEnabled) return tunnel.url ? `${String(tunnel.url).replace(/\/$/, '')}/` : ''
    return gate?.publicPort ? `http://${lanAddress()}:${gate.publicPort}/` : ''
  }

  // 会话 id → 标题：授权请求来的那一刻会话常常还没名字，
  // 这里随 session/event 一直刷新，快照时再查一次，才能显示「自己的会话名」。
  const liveSessionTitles = new Map()
  gate = createGate({
    state,
    session,
    log,
    getAddresses: addresses,
    getQrBase: qrBase,
    getStatus: () => ({ tunnel: tunnel.status }),
    logFile: path.join(dshHome(), '.dsh-my-phone', 'pair.log'),
    resolveTitle: (sid) => liveSessionTitles.get(String(sid || '')) || '',
  })

  let downloading = null
  /**
   * cloudflared 只在真的需要外网通道时才准备，而且整个过程有日志、有失败原因。
   * 下载慢（五十多 MB）但不阻塞启动：先让局域网能用，隧道好了再把地址换上去。
   */
  async function ensureCloudflared() {
    const current = state.settings.cloudflaredPath
    if (current && fs.existsSync(current)) return current
    if (downloading) return downloading
    const dir = path.join(dshHome(), '.dsh-my-phone')
    downloading = (async () => {
      try {
        log.info('[dsh-my-phone] 正在准备 cloudflared（首次约 53MB，只下一次）…')
        let lastTick = -1
        const dest = await tunnel.download(dir, (p) => {
          const pct = Math.round(p * 100)
          if (pct >= lastTick + 20) {
            lastTick = pct
            log.info(`[dsh-my-phone] cloudflared 下载 ${pct}%`)
          }
        })
        state.patchSettings({ cloudflaredPath: dest })
        log.info(`[dsh-my-phone] cloudflared 就绪：${dest}`)
        return dest
      } catch (err) {
        log.error(`[dsh-my-phone] cloudflared 下载失败：${err?.message ?? err}`)
        return ''
      } finally {
        downloading = null
      }
    })()
    return downloading
  }

  const { sync, dispose: disposeSync } = createEntrySync({
    state, gate, tunnel, log, hostOf, ensureCloudflared,
  })
  gate.setSettingsHandler(sync)

  // 空闲自动收口：开着入口却没人用，到点就自己关掉。
  // 这比"记得手动关"可靠 —— 忘了关正是这个插件最大的风险。
  // v0.6 起两条通道分开计时：局域网闲了只关局域网，不会顺手把出门要用的隧道也关掉。
  // 一轮跑过 5 分钟还没结束 → 提醒一次（这是最接近「卡住了」的信号）
  const longRunTimer = setInterval(() => {
    try {
      const now = Date.now()
      for (const [sid, info] of runningTurns) {
        if (info.warned) continue
        if (now - info.at < 5 * 60_000) continue
        info.warned = true
        const mins = Math.round((now - info.at) / 60_000)
        const message = `【${info.title}】 已运行 ${mins} 分钟`
        gate.noteAlert?.('warn', message, { ref: `long:${sid}` })
        gate.noteEvent?.('longrun', message)
      }
    } catch {
      /* 提醒失败不影响对话 */
    }
  }, 60_000)

  const watchdog = setInterval(() => {
    const s = state.settings
    const idleMs = Date.now() - gate.lastActivity
    const idleMin = Math.round(idleMs / 60_000)
    const due = []
    if (s.lanEnabled && Number(s.lanAutoOffMinutes || 0) > 0 && idleMs >= Number(s.lanAutoOffMinutes) * 60_000) {
      due.push(['lanEnabled', 'lanAutoOffMinutes', '局域网入口'])
    }
    if (s.tunnelEnabled && Number(s.tunnelAutoOffMinutes || 0) > 0 && idleMs >= Number(s.tunnelAutoOffMinutes) * 60_000) {
      due.push(['tunnelEnabled', 'tunnelAutoOffMinutes', '外网入口'])
    }
    if (!due.length) return
    log.info(`[dsh-my-phone] 空闲 ${idleMin} 分钟，自动收回：${due.map((d) => d[2]).join('、')}`)
    // 别让它变成一个谜：面板「排查日志」里能看到是谁把入口关了
    gate.noteEvent?.(
      'autooff',
      `${due.map((d) => d[2]).join('、')}空闲 ${idleMin} 分钟，已自动关闭（点「高级」可以重新打开）`,
    )
    const patch = {}
    for (const [flag] of due) patch[flag] = false
    state.patchSettings(patch)
    void sync()
  }, 30_000)
  watchdog.unref?.()

  // 外网通道看护：cloudflared 会被网络掐断、被 Cloudflare 回收、自己崩。
  // 以前断了就只是 phase 变 error，人得自己发现并手动关一下开关再开；
  // 现在后台每 10 秒看一眼，断了就退避重连（5s→10s→20s→40s→60s），
  // 连上了在排查日志里写明「已重新连上」，地址变了也会说明。
  let tunnelRetryAt = 0
  let tunnelRetryCount = 0
  let tunnelRestarting = false
  let tunnelDownSince = null
  let tunnelOutageReported = false
  const tunnelGuard = setInterval(async () => {
    const s = state.settings
    if (!s.tunnelEnabled || !gate.publicPort) {
      tunnelRetryCount = 0
      tunnelRetryAt = 0
      tunnelDownSince = null
      tunnelOutageReported = false
      return
    }
    const phase = tunnel.status.phase
    if (phase === 'running') {
      tunnelRetryCount = 0
      tunnelRetryAt = 0
      tunnelDownSince = null
      tunnelOutageReported = false
      return
    }
    const now = Date.now()
    tunnelDownSince ??= now
    if (!tunnelOutageReported && now - tunnelDownSince >= 60_000) {
      tunnelOutageReported = true
      gate.noteEvent?.('tunneloutage', '外网已断开 1 分钟，正在重连…')
    }
    if (phase === 'starting' || tunnelRestarting || now < tunnelRetryAt) return
    tunnelRestarting = true
    try {
      tunnelRetryCount += 1
      tunnelRetryAt = Date.now() + Math.min(60_000, 5_000 * 2 ** (tunnelRetryCount - 1))
      gate.noteEvent?.('tunnel', `正在重连外网（第 ${tunnelRetryCount} 次）`)
      log.warn?.(`[dsh-my-phone] 外网通道断了（${phase}），第 ${tunnelRetryCount} 次重连`)
      await sync()
      if (tunnel.status.phase === 'running') {
        gate.noteEvent?.('tunnel', `外网已恢复：${hostOf(tunnel.url)}`)
        tunnelRetryCount = 0
        tunnelRetryAt = 0
        tunnelDownSince = null
        tunnelOutageReported = false
      }
    } catch (err) {
      log.error('[dsh-my-phone] 外网通道重连失败', err)
    } finally {
      tunnelRestarting = false
    }
  }, 10_000)
  tunnelGuard.unref?.()

  const adminUrl = `http://127.0.0.1:${state.settings.lanPort}/__myphone/`
  log.info(`[dsh-my-phone] 设置页：${adminUrl}（仅本机可访问）`)

  // 手机那边跑完一轮 → 记一条，前端气泡报个信。
  // 宿主用 cordis 事件总线，会话事件统一挂在 session/event 上，一轮结束是 turn/end。
  const clockOf = (ms) => {
    const d = new Date(ms)
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  }
  const runningTurns = new Map()
  const { disposeTurnWatch, disposeRetryWatch, sessionTitleOf } = watchTurns({
    ctx, gate, log, liveSessionTitles, runningTurns, clockOf,
  })

  // 宿主层错误留日志，最终失败由 turn/end 统一通知。
  const disposeAgentError = (() => {
    try {
      const off = ctx.on('agent/error', (payload) => {
        try {
          const agent = (payload && payload.agent) || null
          const session = (agent && agent.session) || null
          const title = sessionTitleOf(session) || '某个会话'
          const msg = String((payload && payload.error && (payload.error.message || payload.error)) || '未知错误').slice(0, 120)
          gate.noteEvent?.('agenterror', `【${title}】 出错：${msg}`)
        } catch {
          /* 通知失败不影响对话 */
        }
      })
      log.info('[dsh-my-phone] agent/error 监听已注册')
      return typeof off === 'function' ? off : () => {}
    } catch {
      return () => {}
    }
  })()

  // 会话在等授权 → 记一条（只提示，不代答；合并窗口在 gate 里）
  const disposeApprovalWatch = (() => {
    try {
      // 用普通函数：approval/request 是 waterfall，this 是 Scoped<Agent>，箭头函数会把它丢掉
      const off = ctx.on('approval/request', function (request, next) {
        try {
          const agent = (request && request.agent) || (this && this.agent) || null
          const session = (agent && agent.session) || (this && this.session) || null
          const title = sessionTitleOf(session)
          const tool = String((request && request.toolName) || '')
          gate.noteApproval?.(session && session.id, title, tool, request && request.id)
          // 排查日志里留痕：钩子到底有没有被触发，一眼就能看见
          gate.noteEvent?.('approval', `收到授权请求：【${title || '(无标题会话)'}】${tool ? ' · ' + tool : ''}`)
        } catch {
          /* 只是通知，出错不影响授权流程本身 */
        }
        return next()
      })
      log.info('[dsh-my-phone] 授权提醒钩子已注册（approval/request）')
      return typeof off === 'function' ? off : () => {}
    } catch (err) {
      log.error('[dsh-my-phone] 授权提醒钩子注册失败', err)
      return () => {}
    }
  })()

  // 面板接口（/__myphone/panel*、/__myphone/widget.js、/__myphone/icon*.png 等），供纯 DOM 弹窗调用
  const disposePanel = registerPanel(ctx, { state, gate, getAddresses: addresses, getQrBase: qrBase, sync })

  // 启动时自动收拾历史重复设备：老版本每扫一次就 addDevice，同型号手机会堆好几条。
  // 放在 sync() 之前做，这样第一次渲染出来的列表就是干净的（不需要用户点按钮）。
  try {
    const dup = state.dedupeDevices ? state.dedupeDevices() : 0
    if (dup > 0) {
      log.info(`[dsh-my-phone] 启动时合并了 ${dup} 条重复设备（同型号手机只留最近用过的那条）`)
      gate.noteEvent?.('device', `已合并 ${dup} 条重复设备记录，备注已保留。`)
    }
  } catch (err) {
    log.error('[dsh-my-phone] 清理重复设备失败', err)
  }

  void sync().catch((err) => log.error('[dsh-my-phone] 启动失败', err))

  let cleanedUp = false
  const cleanup = () => {
    if (cleanedUp) return
    cleanedUp = true
    disposeSync()
    try {
      disposeTurnWatch()
      disposeApprovalWatch()
      disposeAgentError()
      disposeRetryWatch()
    } catch {
      /* 已经释放过 */
    }
    clearInterval(longRunTimer)
    clearInterval(watchdog)
    clearInterval(tunnelGuard)
    disposePanel()
  }
  try {
    ctx.on?.('dispose', cleanup)
  } catch {
    /* older context: rely on process exit */
  }
  try {
    ctx.effect?.(() => cleanup)
  } catch {
    /* effect unsupported */
  }
}

// 悬浮球的注入行必须在 apply() 里**立刻**注册：
// 桌面端/网页端的 index 注入表是宿主启动时一次性收集的，对象级 `export const inject` 会把
// apply 推迟到服务就绪之后，那一行就永远进不来（dsh-whale-widget 的 #152/#153 就是这个坑）。
// 所以现在：行先注册，其余逻辑放进 ctx.inject 等齐服务后再跑，语义与原来等价。
const WIDGET_ROW_TEXT =
  '(function(){try{var d=document.body||document.documentElement;if(!d)return;' +
  'if(window.__dshMyPhoneWidgetLoader)return;window.__dshMyPhoneWidgetLoader=1;' +
  'var s=document.createElement(\"script\");s.src=\"/__myphone/widget.js?v=1\";' +
  's.onerror=function(){};d.appendChild(s)}catch(e){}})()'

// v1.8.56：手机端补丁层（src/mobile.css）与 PWA 的 <link> 行。
// 这两样都必须在 apply() 里立刻注册：注入表是宿主启动时一次性收集的
// （见下面注释里 dsh-whale-widget #152/#153 的坑），插进 applyBody 就永远进不来。
// 每次采集都重新读文件（2KB，平凡开销）：改完 css 刷新页面就生效，不用重启宿主；
// 读不到当没有这层，不能因此让整个插件挂掉。
const MOBILE_CSS_FILE = new URL('./mobile.css', import.meta.url)
function mobileCssText() {
  try {
    return fs.readFileSync(MOBILE_CSS_FILE, 'utf8')
  } catch {
    return ''
  }
}

export function apply(ctx) {
  try {
    ctx.on('webserver/index-inject', (table) => {
      if (!Array.isArray(table)) return
      // 同一个表可能被重复采集（插件热重载），三个块都按「有没有」判断，不重复推。
      const has = (pred) => table.some((row) => row && pred(row))
      if (!has((row) => row.kind === 'script' && typeof row.text === 'string' && row.text.indexOf('/__myphone/widget.js') >= 0)) {
        table.push({ kind: 'script', placement: 'body', text: WIDGET_ROW_TEXT })
      }
      // 手机端补丁层：全部包在 @media (max-width:767px) 里，桌面端不受影响
      const css = mobileCssText()
      if (css && !has((row) => row.kind === 'style' && typeof row.text === 'string' && row.text.indexOf('__dshMyPhoneMobile') >= 0)) {
        table.push({ kind: 'style', text: css })
      }
      // PWA：换掉宿主自带的 manifest / 主屏幕图标（我们的行插在 <head> 开头，排它前面）
      if (!has((row) => row.kind === 'html' && typeof row.html === 'string' && row.html.indexOf('/__myphone/manifest') >= 0)) {
        table.push({ kind: 'html', placement: 'head', html: HEAD_HTML })
      }
    })
  } catch (err) {
    log.warn?.(`[my-phone] 注入行注册失败：${(err && err.message) || err}`)
  }
  // ctx.inject 是本宿主的标准写法（dsh-whale-widget 也在用）；万一某个旧版本没有，
  // 就退回到「直接跑」——反正原来的对象级 inject 已经被去掉，不能再让整个插件不加载。
  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer', 'connection'], (inner) => applyBody(inner))
    return
  }
  applyBody(ctx)
}
