import { approvalHead, approvalText } from './notice-titles.js'

export function createApprovalInbox({ resolveTitle, emitChange }) {
  const APPROVAL_MERGE_MS = 8_000
  // 0 = 不按时间淘汰：等人工处理、或者自己点掉（用户要求「不自动消失」）
  const APPROVAL_TTL_MS = 0
  // v1.8.29：宿主没给 approvalId 的那批（`id === ''`）永远等不到 approval/decided，
  // 一旦宿主那边换了 id 或者授权是在别的通道答的，就会永久挂在「等授权」里把红点顶住
  // （实测挂了 8 条、从昨晚 22:52 一直挂到今早）。这批只留 20 分钟兜底 ——
  // 有 id 的那批依旧不按时间淘汰，保持「不自动消失」。
  const APPROVAL_NOID_TTL_MS = 20 * 60_000
  const approvals = []
  let approvalSeq = 0
  const tools = new WeakMap()
  function noteApproval(sessionId, title, tool, approvalId) {
    const sid = String(sessionId || '')
    const id = String(approvalId || '')
    const name = String(tool || '')
    const now = Date.now()
    const existing = approvals.find(a => !a.outcome && a.sessionId === sid)
    if (existing && id && existing.ids.includes(id)) {
      if (name && !tools.get(existing).get(id)) {
        tools.get(existing).set(id, name)
        if (existing.id === id) existing.tool = name
        emitChange()
      }
      return existing
    }
    // A session has one display row, but every pending request has its own lifetime.
    if (existing && ((id && existing.id) || now - existing.at <= APPROVAL_MERGE_MS)) {
      if (id) {
        existing.ids.push(id)
        tools.get(existing).set(id, name)
        existing.id ||= id
      }
      existing.count = existing.ids.length || existing.count + 1
      existing.at = now
      existing.tool ||= name
      existing.title = String(title || existing.title)
      existing.name = approvalHead(existing.title, existing.tool)
      existing.text = approvalText(existing.title, existing.count, existing.tool)
      emitChange()
      return existing
    }
    if (existing && !existing.id) approvals.splice(approvals.indexOf(existing), 1)
    if (existing?.id && !id) return existing
    const row = { seq: ++approvalSeq, at: now, sessionId: sid, title: String(title || ''), tool: name, count: 1, id, ids: id ? [id] : [] }
    tools.set(row, new Map(id ? [[id, name]] : []))
    row.name = approvalHead(row.title, name)
    row.text = approvalText(row.title, 1, name)
    approvals.push(row)
    // Do not silently drop pending requests from other active sessions.
    if (approvals.length > 8) {
      const stale = approvals.findIndex(item => !item.id && now - item.at > APPROVAL_NOID_TTL_MS)
      if (stale >= 0) approvals.splice(stale, 1)
    }
    emitChange()
    return row
  }

  /**
   * v1.8.29：这一轮结束了，它之前报的那些「等授权」不可能还挂着 —— 一次清干净。
   * （宿主那边答完授权这一轮就继续跑，turn/end 一到就是「没人还在等」的确证。）
   */
  function clearApprovalsForSession(sessionId) {
    const sid = String(sessionId || '')
    if (!sid) return 0
    let n = 0
    for (let i = approvals.length - 1; i >= 0; i--) {
      if (!approvals[i].outcome && approvals[i].sessionId === sid) {
        approvals.splice(i, 1)
        n += 1
      }
    }
    if (n) emitChange()
    return n
  }
  function pendingApprovals() {
    const now = Date.now()
    const live = typeof resolveTitle === 'function' ? resolveTitle : null
    return approvals
      .filter((a) => {
        if (a.outcome) return false
        if (APPROVAL_TTL_MS && now - a.at > APPROVAL_TTL_MS) return false
        // 没拿到 approvalId 的：宿主那边答掉了也通知不到我们，只能靠时间兜底
        if (!a.id && now - a.at > APPROVAL_NOID_TTL_MS) return false
        return true
      })
      .map((a) => {
        const fresh = live && a.sessionId ? String(live(a.sessionId) || '').trim() : ''
        const title = fresh || a.title
        return { ...a, ids: [...a.ids], title, name: approvalHead(title, a.tool), text: approvalText(title, a.count, a.tool) }
      })
  }
  /** 点掉一条「等待授权」（人已经看过了） */
  function ackApproval(seq) {
    const i = approvals.findIndex((a) => String(a.seq) === String(seq))
    if (i < 0) return false
    approvals.splice(i, 1)
    emitChange()
    return true
  }

  /** 人类已经点过允许/拒绝了 → 这条就不该再挂在「等待授权」里 */
  function decideApproval(approvalId, outcome) {
    const id = String(approvalId || '')
    if (!id) return null
    const index = approvals.findIndex(row => row.ids.includes(id))
    if (index < 0) return null
    const row = approvals[index]
    const byId = tools.get(row)
    const decided = { ...row, id, ids: [id], count: 1, tool: byId.get(id) || '', outcome: String(outcome || ''), decidedAt: Date.now() }
    row.ids = row.ids.filter(other => other !== id)
    byId.delete(id)
    if (!row.ids.length) {
      approvals.splice(index, 1)
    } else {
      row.id = row.ids[0]
      row.tool = byId.get(row.id) || ''
      row.count = row.ids.length
      row.name = approvalHead(row.title, row.tool)
      row.text = approvalText(row.title, row.count, row.tool)
    }
    emitChange()
    return decided
  }
  return { noteApproval, clearApprovalsForSession, pendingApprovals, ackApproval, decideApproval }
}
