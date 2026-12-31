import assert from 'node:assert/strict'
import { createEntrySync } from '../src/entry-sync.js'
for (const mode of ['switch','dispose','normal','port']) {
  let ready, release
  const waiting = new Promise(r => ready = r)
  const barrier = new Promise(r => release = r)
  const settings = {lanPort:8080, publicPort:8081, lanEnabled:false, tunnelEnabled:true}
  const state = {settings,patchSettings(p){Object.assign(settings,p)}}
  let starts = 0, stopped = 0, closed = false
  const gate = {
    async startAdmin(port){this.adminPort=port},
    async startPublic(port){if(mode==='port'){ready();await barrier} this.publicPort=port},
    async stopPublic(){this.publicPort=null},
    async close(){closed=true;this.publicPort=null;this.adminPort=null},
  }
  const tunnel = {start(){starts++},stop(){stopped++}}
  const deps = {state,gate,tunnel,log:{error(...args){throw Error(String(args))}},hostOf:String,
    async ensureCloudflared(){ready();await barrier;return 'fixture'}}
  const control=createEntrySync(deps)
  const work=control.sync()
  await waiting
  if(mode==='switch'){state.settings={...settings,tunnelEnabled:false};void control.sync()}
  if(mode==='dispose'||mode==='port')control.dispose()
  release();await work;await new Promise(r=>setImmediate(r))
  assert.equal(starts,mode==='normal'?1:0,mode+' stale tunnel start')
  if(mode==='switch'){assert.ok(stopped);assert.equal(gate.publicPort,null)}
  if(mode==='dispose'||mode==='port'){
    assert.ok(closed)
    assert.equal(gate.publicPort,null)
    control.dispose()
    await control.sync()
    assert.equal(stopped,1)
    assert.equal(starts,0)
  }
  console.log('PASS',mode)
}
