const TAG_MAX = 6
const clipTitle = (title) => {
  const chars = Array.from(title)
  return chars.length > TAG_MAX ? chars.slice(0, TAG_MAX).join('') + '…' : title
}
function clipTags(text) {
  return String(text ?? '').replace(/【([^】]*)】/g, (_, inner) => `【${clipTitle(inner)}】`)
}

const shortTitle = (title) => {
  // v1.3.0：会话 id 形如 session-xxxx，前 6 位永远是「sessio」，绝不能当名字用
  let t = String(title || '').trim()
  if (!t || /^(sessio…?|session-[\da-f-]+)$/i.test(t) || /^[0-9a-f]{6,8}$/i.test(t)) t = '未命名会话'
  // v1.8.38：用户要「【六个字】里就放六个字，多的省略号」——
  // 名字太长会把气泡正文挤到下一行、手机上一行只放得下四五个字。
  // v1.1.18 那会儿从 5 字放宽到 12 字，现在收回到 6 字。
  return clipTitle(t)
}
const approvalHead = (title, tool) => {
  const t = String(title || '').trim()
  // 会话还没命名时，用工具名说清「在等授权的是什么」，总比一个空标题强
  return shortTitle(t || (tool ? `等批准 ${tool}` : '某个会话'))
}
// 文案是用户定的格式：「[会话名] 正在请求授权...」，中括号由前端上橙色
// v1.2.1：中括号换成【】—— 视觉上更像「会话名的标签」而不是 Markdown 链接
const approvalText = (title, count, tool) => `【${approvalHead(title, tool)}】 正在请求授权...`

export { clipTags, shortTitle, approvalHead, approvalText }
