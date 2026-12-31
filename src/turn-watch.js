import { titleProjection } from './title-projection.js'
import { describeMode } from './modes.js'

export function watchTurns({ ctx, gate, log, liveSessionTitles, runningTurns, clockOf }) {
  const baseOf = (p) => String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || ''
  // v1.2.1：**权威来源**是宿主的 `sessionTitle` 服务。
  // 它读的是「折叠后的最新标题」，对我们启动之前就起好名的会话同样有效；
  // 只监听 session/title 事件只能拿到启动之后新增的标题，于是没改过名的会话
  // 全都回退成 session.id —— 这就是用户看到的「会话名全是 sessio…」。
  const titleFromService = (session) => {
    try {
      const svc = typeof ctx.get === 'function' ? ctx.get('sessionTitle') : null
      if (!svc || typeof svc.get !== 'function' || !session) return ''
      const snap = svc.get(session)
      const ti = typeof snap === 'string' ? snap : snap && (snap.title || snap.text)
      return String(ti == null ? '' : ti).trim().slice(0, 120)
    } catch {
      return ''
    }
  }
  // v1.8.42：还没起标题的会话（比如刚开一个新会话、宿主的自动标题还没落下来），
  // 原来一律回退成「未命名会话」——信息量为零。宿主自己的兜底其实是**第一条用户
  // 消息**（`fallbackSessionTitle`：取前几个词、按字节截断），这里照它做一遍：
  // 投影 `titleInput.first.text` 就是那条消息，投影没注册时安静地跳过。
  const firstPromptOf = (session) => {
    try {
      const st = titleProjection(ctx, session, 'titleInput')
      const first = st && st.first
      const text = first && (first.text || first.title)
      return String(text == null ? '' : text).replace(/\s+/g, ' ').trim()
    } catch {
      return ''
    }
  }
  const promptNameOf = (text) => {
    const flat = String(text || '')
      .replace(/\s+/g, ' ')
      .trim()
    if (!flat) return ''
    // 中英混排：先按空格取前 6 个词，再按字符收在 18 个字以内
    const words = flat.split(' ').filter(Boolean).slice(0, 6).join(' ')
    return words.length > 18 ? words.slice(0, 18) : words
  }
  const childTitles = new Map()
  const explicitTitles = new Map()
  const remember = (map, id, value) => {
    if (!id || !value || map.get(id) === value) return
    map.set(id, value)
    if (map.size > 512) map.delete(map.keys().next().value)
  }
  const cleanTitle = (value) => {
    const text = typeof value === 'string' ? value.replace(/[【】\s]+/g, ' ').trim().slice(0, 120) : ''
    return /^(未知会话|未命名会话|unknown session|session-[\da-f-]+)$/i.test(text) ? '' : text
  }
  const sessionTitleOf = (session) => {
    const sid = String(session?.id || '')
    if (childTitles.has(sid)) return childTitles.get(sid)
    if (session?.header?.origin === 'subagent') {
      // 分叉继承的父任务描述不属于当前子任务。
      try {
        const identity = titleProjection(ctx, session, 'subagent')?.identity
        if (identity && session.isOwnSeq(identity.seq)) remember(childTitles, sid, cleanTitle(identity.label))
      } catch { /* older hosts have no identity projection */ }
      return childTitles.get(sid) || explicitTitles.get(sid) || cleanTitle(session.title) || `子任务${sid.slice(-3)}`
    }
    if (explicitTitles.has(sid)) return explicitTitles.get(sid)
    const svc = titleFromService(session)
    if (svc) return svc
    const direct = String(
      (session && (session.title || session.name)) ||
        (session && session.header && session.header.title) ||
        (session && session.meta && session.meta.title) ||
        (session && session.summary && session.summary.title) ||
        (session && session.label) ||
        '',
    ).trim()
    if (direct) return direct
    // 没名字 → 用这条会话的第一句话当名字，比「未命名会话」有用
    const fromPrompt = promptNameOf(firstPromptOf(session))
    if (fromPrompt) return fromPrompt
    const base = baseOf(session && session.cwd)
    // 目录名也不是好名字：'sessions'、'.dsh' 这类一律当没有
    if (base && !/^(sessions?|\.dsh|home|root|workspace|tmp)$/i.test(base)) return base
    return '未命名会话'
  }
  // 正在跑的轮次：turn/start 记下，turn/end 清掉；超过 5 分钟提醒一次。
  // Shared with the long-running turn timer owned by the host.
  const ctxWarned = new Map() // sid -> 已经提醒到的那一档（0.8/0.9/0.95）

  const contextRatio = (session) => {
    try {
      const meter = ctx.get('tokenMeter')
      const size = session && session.requestContext && session.requestContext()?.contextWindow
      const used = meter && session && meter.measure ? meter.measure(session)?.totalTokens : 0
      if (!size || !used) return 0
      return Math.min(1, used / size)
    } catch {
      return 0
    }
  }

  const disposeTurnWatch = (() => {
    try {
      // 每个会话「现在是什么模式」，以及上一次还在动的会话是谁 ——
      // 用来在**切换会话且模式不一样**时提醒一句（用户会话多，不想自己回头翻）。
      const modeOf = new Map()
      let lastSid = ''
      const modeLabel = (m) => {
        const v = String(m || '').toLowerCase()
        if (v === 'plan') return '计划模式'
        if (v === 'agent' || v === 'normal' || v === 'default' || v === 'build') return '普通模式'
        return v ? `${v} 模式` : ''
      }
      // 模式事件的枚举翻译在 ./modes.js（可单测），这里只负责发通知。
      const modeFromSession = (s) =>
        String(
          (s && (s.mode || s.planMode)) ||
            (s && s.header && s.header.mode) ||
            (s && s.meta && s.meta.mode) ||
            '',
        )
      const off = ctx.on('session/event', (session, event) => {
        try {
          if (!event) return
          const sid = String((session && session.id) || '')
          // v1.8.29（真 bug 修复）：宿主的事件对象是 { seq, type, data } ——
          // **所有业务字段都在 event.data 下面，不在顶层**。这里原来通读 event.xxx，
          // 于是 id / toolName / outcome / reason / active 全是 undefined：
          //   · approval/asked 的行 id 永远空串 → approval/decided 匹配不上 → 「等授权」永不消失
          //   · toolName 永远空 → 没有「正在用 Read」，授权也没有工具名
          //   · turn/end 的 reason 永远空 → 失败被当成正常完成
          //   · plan/mode 的 active 永远 undefined → 计划模式永远判成 agent
          // 统一走 ev（= event.data），取不到再退回顶层（单测里直接喂顶层字段）。
          const ev = (event && event.data) || event || {}
          const evf = (k) => (ev[k] !== undefined ? ev[k] : event[k])
          // v1.2.1：会话标题本身就是一条日志事件（session/title { title, source }），
          // 拿它的事件流比轮询服务更即时，改完名下一次提醒就是新名字
          if (event.type === 'subagent/catalog' || event.type === 'subagent/descriptor') {
            const catalog = event.type === 'subagent/catalog'
            const child = catalog ? String(evf('childId') || '') : sid
            const label = cleanTitle(evf('label')) || cleanTitle(evf('name'))
            if (child && label) {
              remember(childTitles, child, label)
              remember(liveSessionTitles, child, label)
              const active = runningTurns.get(child)
              if (active) active.title = label
            }
            return
          }
          if (event.type === 'session/title') {
            const ti = cleanTitle(evf('title'))
            if (ti) remember(explicitTitles, sid, ti)
            else explicitTitles.delete(sid)
          }
          const title = sessionTitleOf(session)
          remember(liveSessionTitles, sid, title)
          if (runningTurns.has(sid)) runningTurns.get(sid).title = title
          const callId = String(evf('callId') || evf('id') || '')
          // 模式记录：会话对象上带着就用它；改动由 plan/mode 事件更新
          const fromSessionMode = modeFromSession(session)
          if (sid && fromSessionMode) remember(modeOf, sid, fromSessionMode)
          if (sid && event.type === 'plan/mode') {
            remember(modeOf, sid, evf('active') ? 'plan' : 'agent')
          }
          const childSession = childTitles.has(sid) || session?.header?.origin === 'subagent'
          if (sid && !childSession && lastSid && sid !== lastSid) {
            const before = modeOf.get(lastSid) || ''
            const now2 = modeOf.get(sid) || ''
            if (before && now2 && before !== now2) {
              gate.noteEvent?.('plan', `【${title}】 ${modeLabel(now2)}`)
            }
          }
          if (sid && !childSession) lastSid = sid
          if (event.type === 'turn/start') {
            runningTurns.set(sid, { turn: evf('turn'), at: Date.now(), title, warned: false, hadStep: false, failedStep: undefined, retryAt: null })
            return
          }
          if (event.type === 'step/start') {
            const running = runningTurns.get(sid)
            if (running && running.turn === evf('turn')) running.hadStep = true
            return
          }
          if (event.type === 'turn/end') {
            const running = runningTurns.get(sid)
            if (running && running.turn !== evf('turn')) return
            runningTurns.delete(sid)
            // v1.8.29：这一轮结束了，它之前报的「等授权」一定已经被答掉了（宿主答完才继续跑），
            // 一次清干净，否则「等授权」会越堆越多、红点归不了零。
            gate.clearApprovalsForSession?.(sid)
            const reason = evf('reason')
            const err = evf('error')
            // v1.8.40：turn/end 的 reason.kind 取值（内核 TurnEndReasonMap）：
            // completed / aborted / blocked / error / max-tokens / interrupted / forked。
            // 以前一律「不是 completed 就算失败」——于是你按了停止、或者 fork 出一个新会话，
            // 都会被告知「这一轮失败了」。现在分开：
            //   aborted / interrupted → 被停止（多半是你自己按的），只记技术日志、不弹不响
            //   forked                → 分叉会话，不是失败
            const rkind = String((reason && reason.kind) || '')
            const stopped = rkind === 'aborted' || rkind === 'interrupted'
            const bad = rkind === 'error' || rkind === 'blocked' || rkind === 'max-tokens'
            if (stopped) {
              gate.noteEvent?.('turnstop', `【${title}】 已停止`)
            } else if (bad) {
              const why = rkind === 'blocked' ? '请求被拦截' : rkind === 'max-tokens' ? '达到输出上限' : '请查看会话详情'
              gate.noteEvent?.('turnfail', `【${title}】 这一轮失败：${why}`)
            }
            // 上下文用到 90% / 95% 时各提醒一次（压缩后会重置）。
            // v1.8.40：去掉 80% 那档 —— 用户反馈「感觉很频繁」，80% 还早、没必要打扰。
            const ratio = contextRatio(session)
            const bucket = ratio >= 0.95 ? 0.95 : ratio >= 0.9 ? 0.9 : 0
            const warned = ctxWarned.get(sid) || 0
            if (bucket && bucket > warned) {
              remember(ctxWarned, sid, bucket)
              const pct = Math.round(ratio * 100)
              // v1.8.40：降到 P2（只响一声、气泡 3 秒）。还是先弹一个卡片说明，
              // 但不再走 'warn'（那是 P1 且会跨会话汇总成「N 个会话出了状况」）。
              const message = `【${title}】 上下文已用 ${pct}%`
              gate.noteAlert?.('ctx', message)
              gate.noteEvent?.('ctx', message)
            }
            // v1.8.24：这里原来会记一条「重试后已恢复正常」。用户要求去掉 ——
            // 重试成功了就等于没出事，再弹一条只会让人白紧张一次（手机震了，
            // 打开一看「已恢复」）。retry 现在只表示「正在重试」这一种含义。
            // 宿主也会把没有执行任何步骤的空轮次标为 completed。
            if (rkind !== 'completed' || err || !running?.hadStep) return
            gate.noteEvent?.('turnok', `【${title}】 完成了一轮`)
            const device = gate.lastActiveDevice?.(90_000)
            if (!device) return // 这一轮是在电脑上敲的，不打扰
            const name = device.note || device.label || '手机'
            gate.noteTurn?.(`${name} 完成了一轮 · ${clockOf(Date.now())}`)
            return
          }
          // 会话在等授权：宿主的审批服务会把 asked / decided 写进会话日志，
          // 这里直接听就行 —— 比 approval/request 瀑布钩子可靠（那条线上什么都能接）
          if (event.type === 'approval/asked') {
            const tool = String(evf('toolName') || '')
            gate.noteApproval?.(session && session.id, title, tool, evf('id'))
            gate.noteEvent?.('approval', `会话在等授权：【${title || '(无标题会话)'}】${tool ? ' · ' + tool : ''}`)
            return
          }
          if (event.type === 'approval/decided') {
            gate.decideApproval?.(evf('id'), evf('outcome'))
            return
          }
          // 「等你回答」：宿主没有 question/asked 这种事件，提问就是一次 ask_user_question 工具调用，
          // 结果回来（tool/result 同一个 callId）就等于回答完了 —— 按 callId 收掉气泡。
          if (event.type === 'tool/call') {
            // v1.8.49（真 bug）：内核 SessionEventMap 里 'tool/call' 的数据是
            // { turn, step, callId, name, arguments } —— 字段叫 **name**，不叫 toolName。
            // 之前只读 toolName，永远是空串，于是：
            //   · 「正在用某某工具」从来没出现过（v1.8.48 还以为宿主不派发这类事件）
            //   · 「正在等你回答」同样永远不触发（判断的是 ask_user_question 这个工具名）
            // 两个都读一下，谁有就用谁（toolName 是老写法，留着兜底）。
            const tool = String(evf('name') || evf('toolName') || '')
            // v1.8.48：去掉「会话名 正在用 工具」这条技术动态（用户要求）。
            if (/ask[_-]?user|AskUserQuestion/i.test(tool)) {
              const message = `【${title}】 等你回答`
              gate.noteAlert?.('question', message, { ref: `ask:${callId}`, sticky: true })
              gate.noteEvent?.('question', message)
            }
            return
          }
          if (event.type === 'tool/result') {
            // v1.8.49：tool/result 的数据是 { turn, step, message, error?, meta? }，
            // 工具调用的 id 在 message.toolCallId 上，顶层没有 callId ——
            // 以前这里用 evf('callId') 永远取不到，于是「等你回答」的气泡收不掉。
            const rid = String(evf('callId') || (ev.message && ev.message.toolCallId) || '')
            if (rid) gate.clearAlertRef?.(`ask:${rid}`)
            else if (callId) gate.clearAlertRef?.(`ask:${callId}`)
            return
          }
          if (event.type === 'compaction/start') {
            gate.noteEvent?.('compaction', `【${title}】 开始整理上下文`)
            return
          }
          if (event.type === 'compaction/end' || event.type === 'compaction/summary') {
            ctxWarned.delete(sid)
            return
          }
          if (event.type === 'compaction/summary-error') {
            gate.noteEvent?.('compaction', `【${title}】 上下文压缩出错`)
            return
          }
          const mode = describeMode(event)
          if (mode) {
            gate.noteEvent?.('mode', `【${title}】 的${mode.key}改为「${mode.label}」`)
            return
          }
          if (event.type === 'session/model-unavailable') {
            gate.noteAlert?.('warn', `【${title}】 模型不可用`, { ref: `model:${sid}` })
            gate.noteEvent?.('model', `【${title}】 模型不可用`)
            return
          }
          if (event.type === 'assistant/attempt') {
            const running = runningTurns.get(sid)
            const step = evf('step')
            if (running && running.turn === evf('turn') && Number.isInteger(step)) {
              running.failedStep = step
              gate.noteEvent?.('attempt', `【${title}】 一次模型请求尝试未完成`)
            }
            return
          }
          if (event.type === 'session/create') {
            gate.noteEvent?.('session', `新会话：【${title}】`)
            return
          }
        } catch {
          /* 通知失败不影响对话 */
        }
      })
      log.info('[dsh-my-phone] 会话事件监听已注册（turn/end + approval/* + 提问/压缩/权限·沙箱·审批·计划模式/模型）')
      return typeof off === 'function' ? off : () => {}
    } catch {
      return () => {}
    }
  })()

  // 宿主决定重试后会以相同 turn / step 再进入 agent/request。
  // 只旁听请求配置完成，原样传递配置和异常。
  const disposeRetryWatch = (() => {
    try {
      const off = ctx.on('agent/request', async ({ agent, turn, step, signal }, next) => {
        const config = await next()
        try {
          const session = agent?.session
          const running = runningTurns.get(String(session?.id || ''))
          if (signal?.aborted || !running || running.turn !== turn || running.failedStep !== step || !Number.isInteger(step)) return config
          running.failedStep = undefined
          const now = Date.now()
          if (running.retryAt === null || now - running.retryAt >= 180_000) {
            running.retryAt = now
            gate.noteEvent?.('retry', `【${sessionTitleOf(session)}】 正在重试模型请求`)
          }
        } catch {
          /* 通知失败不影响请求 */
        }
        return config
      })
      return typeof off === 'function' ? off : () => {}
    } catch {
      return () => {}
    }
  })()

  return { disposeTurnWatch, disposeRetryWatch, sessionTitleOf }
}
