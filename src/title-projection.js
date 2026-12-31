// Use the host's public projected view only when it contains the needed fields.
// A view can deliberately omit private data; never register another owner's projection.
export function titleProjection(ctx, session, key) {
  const service = ctx.get?.('sessionProjections')
  if (!service || !session) return undefined
  const hasView = key === 'subagent' ? true : false
  if (hasView && typeof service.getProjections === 'function') {
    try {
      const snapshot = service.getProjections(session, [key])
      const view = snapshot?.values?.[key]
      if (key === 'subagent' && Number.isInteger(view?.seq) && typeof view.label === 'string') return { identity: view }
      if (key === 'subagent' && Number.isInteger(view?.identity?.seq) && typeof view.identity.label === 'string') return view
      if (key === 'titleInput' && typeof view?.first?.text === 'string') return view
    } catch { /* older host or unavailable view */ }
  }
  return service.stateOf?.(session, key)
}
