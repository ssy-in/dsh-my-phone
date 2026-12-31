import assert from 'node:assert/strict'
import { errorPage } from '../src/pages.js'

const auth = errorPage('503', 'auth', 'GET')
assert.ok(auth.includes('DSH 认证失败'), '503 应解释宿主认证失败')
assert.match(auth, /<a href="\/"[^>]*>重试连接<\/a>/)
for (const status of ['502', '503']) {
  const network = errorPage(status, 'network', 'GET')
  assert.ok(network.includes('无法连接电脑上的 DSH'))
  assert.ok(!network.includes('认证失败'))
  for (const method of ['POST', 'PATCH', undefined]) {
    const page = errorPage(status, 'http://127.0.0.1:1234/?token=private', method)
    assert.doesNotMatch(page, /private|127\.0\.0\.1|重试连接|<script|<form|http-equiv="refresh"/i)
    assert.match(page, /<a href="\/"[^>]*>返回首页<\/a>/)
    assert.ok(page.includes('请先确认'))
  }
}
assert.ok(errorPage('403', '未信任 <设备>').includes('未信任 &lt;设备&gt;'))
console.log('502/503：故障分类、脱敏、GET 重试、非 GET 避免重复提交通过')
