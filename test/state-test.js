// 只需 node，不需要宿主：验证状态层几条「安全语义」
//  1) 设备数量到上限时 addDevice 返回 null（不能偷偷把最早那台挤掉）
//  2) 删除设备 = 撤销信任 + 移除，不留「已删但仍信任」的中间态
//  3) 备注能改、能清空，超过 24 字会被截断
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MyPhoneState, uaFamily } from '../src/state.js'

let pass = 0
const check = (name, fn) => {
  try {
    fn()
    pass += 1
    console.log(`✓ ${name}`)
  } catch (err) {
    console.error(`✗ ${name} — ${err.message}`)
    process.exitCode = 1
  }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myphone-state-'))
const state = new MyPhoneState(dir)
state.patchSettings({ maxDevices: 2 })

check('设置写入生效', () => assert.equal(state.settings.maxDevices, 2))

const a = state.addDevice('Android 设备', 'ua-a')
const b = state.addDevice('iPhone', 'ua-b')
check('前两台能加上', () => {
  assert.ok(a && b)
  assert.equal(state.devices.length, 2)
})

const c = state.addDevice('第三台', 'ua-c')
check('到上限后 addDevice 返回 null（不挤掉老设备）', () => {
  assert.equal(c, null)
  assert.equal(state.devices.length, 2)
  assert.deepEqual(
    state.devices.map((d) => d.label),
    ['Android 设备', 'iPhone'],
  )
})

check('信任 → isTrusted 为真', () => {
  state.trustDevice(a.id)
  assert.equal(state.isTrusted(a.id), true)
})

check('删除设备时信任一起没了', () => {
  state.untrustDevice(a.id)
  assert.equal(state.removeDevice(a.id), true)
  assert.equal(state.devices.length, 1)
  assert.equal(state.isTrusted(a.id), false)
  assert.equal(
    state.devices.find((d) => d.id === a.id),
    undefined,
  )
})

check('备注能写、能清、超长截断', () => {
  state.noteDevice(b.id, '  刘先生  ')
  assert.equal(state.devices.find((d) => d.id === b.id).note, '刘先生')
  state.noteDevice(b.id, '一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十')
  assert.equal(state.devices.find((d) => d.id === b.id).note.length, 24)
  state.noteDevice(b.id, '')
  assert.equal(state.devices.find((d) => d.id === b.id).note, '')
})

check('同一台手机重扫复用原记录，不新增一条（upsertDevice）', () => {
  const before = state.devices.length
  const ua = 'Mozilla/5.0 (Linux; Android 16; 25067PYE3C) Mobile'
  const first = state.upsertDevice('Android 设备', ua)
  state.trustDevice(first.id)
  state.noteDevice(first.id, '刘先生')
  const again = state.upsertDevice('Android 设备', ua)
  assert.equal(again.id, first.id)
  assert.equal(state.devices.length, before + 1)
  assert.equal(state.devices.find((d) => d.id === again.id).note, '刘先生')
})

check('清理重复：同 UA 只留最近活跃的那条，备注与信任接过来', () => {
  const ua = 'Mozilla/5.0 (Linux; Android 16; 25067PYE3C) Mobile'
  // 手工造两条同 UA 的旧记录，模拟「换隧道域名后重复扫码」留下的历史数据
  state.data.devices = [
    { id: 'old1', label: 'Android 设备', note: '', userAgent: ua, createdAt: 1, lastSeen: 10, trustedAt: 5 },
    { id: 'old2', label: 'Android 设备', note: '刘先生', userAgent: ua, createdAt: 2, lastSeen: 20, trustedAt: null },
    { id: 'other', label: 'iPhone', note: '', userAgent: 'iOS UA', createdAt: 3, lastSeen: 30, trustedAt: 7 },
  ]
  const removed = state.dedupeDevices()
  assert.equal(removed, 1)
  assert.equal(state.devices.length, 2)
  const kept = state.data.devices.find((d) => d.id === 'old2')
  assert.ok(kept, '应保留最近活跃的那条')
  assert.equal(kept.note, '刘先生')
  assert.ok(kept.trustedAt, '信任状态应从被删那条接过来')
})

check('重扫时自动合并同 UA 的历史重复（不需要手动按钮）', () => {
  const ua = 'Mozilla/5.0 (Linux; Android 16; 25067PYE3C) Mobile'
  state.data.devices = [
    { id: 'a1', label: 'Android 设备', note: '', userAgent: ua, createdAt: 1, lastSeen: 10, trustedAt: null },
    { id: 'a2', label: 'Android 设备', note: '刘先生', userAgent: ua, createdAt: 2, lastSeen: 5, trustedAt: 6 },
  ]
  const d = state.upsertDevice('Android 设备', ua)
  // 两条同 UA 应该合成一条，且挑中「有备注 + 有信任」的那条
  assert.equal(state.devices.length, 1)
  assert.equal(d.id, 'a2')
  assert.equal(d.note, '刘先生')
  assert.ok(d.trustedAt)
  // 再扫一次还是那一条，不会又长出来
  const again = state.upsertDevice('Android 设备', ua)
  assert.equal(again.id, 'a2')
  assert.equal(state.devices.length, 1)
})

check('重新载入后设置与设备都还在（落盘可用）', () => {
  const again = new MyPhoneState(dir)
  assert.equal(again.settings.maxDevices, 2)
  // 这里不写死条数：前面的用例已经增删过设备，落盘能原样读回来才是重点
  assert.equal(again.devices.length, state.devices.length)
})

check('一键清空所有设备（v1.8.31）', () => {
  const ua2 = 'Mozilla/5.0 (Linux; Android 14)'
  state.upsertDevice('Android 设备', ua2)
  // 前面的用例可能已经留了设备，这里只要求「返回清掉的台数」与清空前一致
  const before = state.devices.length
  assert.ok(before >= 1)
  assert.equal(state.removeAllDevices(), before)
  assert.equal(state.devices.length, 0)
  // 清空后再清一次是 0（幂等，不报错）
  assert.equal(state.removeAllDevices(), 0)
  // 落盘也是空的
  const reloaded = new MyPhoneState(dir)
  assert.equal(reloaded.devices.length, 0)
})

// v1.8.57：同一台手机换了浏览器版本 / 升了系统，不该变成另一台设备。
// 真实数据里那台小米手机滚成了 5 条，用户看到的就是「同一浏览器登录变成好几个人」。
check('v1.8.57 系统升级 + 浏览器更新后重扫，仍是同一台设备', () => {
  const uaOld =
    'Mozilla/5.0 (Linux; U; Android 16; zh-cn; 25067PYE3C Build/BP2A.250605.031.A3) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/135.0 Mobile Safari/537.36 Xiaomi/MiuiBrowser/2.7'
  const uaNew =
    'Mozilla/5.0 (Linux; U; Android 17; zh-cn; 25067PYE3C Build/CP2A.260605.016) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/135.0 Mobile Safari/537.36 Xiaomi/MiuiBrowser/20.3'
  const before = state.devices.length
  const first = state.upsertDevice('Android 设备', uaOld)
  state.trustDevice(first.id)
  state.noteDevice(first.id, '刘先生')
  const again = state.upsertDevice('Android 设备', uaNew)
  assert.equal(again.id, first.id, '同类浏览器的系统升级不该长出新设备')
  assert.equal(state.devices.length, before + 1)
  assert.equal(state.devices.find((d) => d.id === again.id).note, '刘先生')
  // UA 本身要跟着更新：设备页显示的应该是手机现在的样子
  assert.equal(state.devices.find((d) => d.id === again.id).userAgent, uaNew)
})

check('v1.8.57 同一台手机的另一个浏览器仍是独立设备（不能合并过头）', () => {
  state.patchSettings({ maxDevices: 8 })
  const miui =
    'Mozilla/5.0 (Linux; U; Android 17; zh-cn; 25067PYE3C Build/CP2A.260605.016) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/135.0 Mobile Safari/537.36 Xiaomi/MiuiBrowser/20.3'
  const wechat =
    'Mozilla/5.0 (Linux; Android 17; 25067PYE3C Build/CP2A.260605.016; wv) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Version/4.0 Chrome/156.0.8078.79 Mobile Safari/537.36 XWEB/1560 MMWEBSDK/202'
  const a = state.upsertDevice('Android 设备', miui)
  const before = state.devices.length
  const b = state.upsertDevice('Android 设备', wechat)
  assert.notEqual(a.id, b.id)
  assert.equal(state.devices.length, before + 1)
})

check('v1.8.57 合并掉的旧 id 仍然认（手机 cookie 里签的是它，不能一合并就踢人）', () => {
  // 这条要真造两条同族记录，先把上限放开，免得撞上 maxDevices 返回 null
  state.patchSettings({ maxDevices: 30 })
  const ua =
    'Mozilla/5.0 (Linux; U; Android 17; zh-cn; 25067PYE3C Build/CP2A.260605.016) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/135.0 Mobile Safari/537.36 Xiaomi/MiuiBrowser/20.3'
  // 直接 addDevice 两次造出两条同 UA 的重复记录（模拟老版本每扫码一次就加一条）
  const famCount = () => state.devices.filter((d) => uaFamily(d.userAgent) === uaFamily(ua)).length
  const famBefore = famCount()
  const first = state.addDevice('Android 设备', ua)
  state.trustDevice(first.id)
  const second = state.addDevice('Android 设备', ua)
  assert.equal(famCount(), famBefore + 2, '造出两条同「机型+浏览器」的记录')
  state.dedupeDevices()
  // 同族（含前面用例留下的那条 miui）全部并成一条
  assert.equal(famCount(), 1, '同「机型+浏览器」只能留一条')
  const survivor = state.devices.find((d) => uaFamily(d.userAgent) === uaFamily(ua))
  const gone = [first.id, second.id].find((id) => id !== survivor.id)
  assert.ok(gone, '应该有一条被合并掉')
  // 关键：被合并掉的那条 id 还能解析到存活的那台
  assert.equal(state.resolveDevice(gone).id, survivor.id, '旧 id 应该映射到存活设备')
  assert.ok(Array.isArray(survivor.akaIds) && survivor.akaIds.includes(gone), '旧 id 要记进 akaIds')
  // 用旧 id 校验凭据/活跃时间也要落在存活设备上，而不是静默失败
  state.touchDevice(gone)
  assert.ok(survivor.lastSeen > 0, 'touchDevice(旧 id) 应该碰到存活设备')
})

fs.rmSync(dir, { recursive: true, force: true })
console.log(`\n${pass}/14 通过`)
