import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { relative, sep } from 'node:path'
import { PWA_FILES, MANIFEST_TEXT } from '../src/pwa.js'

const root = new URL('../', import.meta.url)
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))
const assets = new Set([pkg.icon.replace(/^\.\//, ''), 'icon.png', 'icon-96.png', 'icon-fab.png'])
for (const entry of JSON.parse(MANIFEST_TEXT).icons) {
  const file = PWA_FILES[entry.src]
  const bytes = readFileSync(file)
  assert.equal(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, entry.sizes)
  assets.add(relative(fileURLToPath(root), fileURLToPath(file)).split(sep).join('/'))
}
for (const name of assets) {
  assert.ok(pkg.files.includes(name), `Missing from npm package: ${name}`)
  assert.equal(readFileSync(new URL(name, root)).subarray(1,4).toString(), 'PNG')
}
console.log(`Package icons: ${assets.size} PNG files, PWA dimensions verified`)
