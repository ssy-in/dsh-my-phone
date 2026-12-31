import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const source=readFileSync(new URL('../src/widget.js',import.meta.url),'utf8')
const start=source.indexOf('  var remoteRequest =')
const end=source.indexOf('  function paint(',start)
assert.ok(start>0 && end>start)
const pending=[]
const timers=new Map()
const app={remote:null,data:null,remoteMode:true,remoteSince:0,stream:null,streamTimer:null,streamRetry:0,
  AbortController, setTimeout(fn,ms){timers.set(fn,ms);return fn},clearTimeout(fn){timers.delete(fn)},
  fetch(url,opts){return new Promise(resolve=>pending.push(resolve))},
  panel:null, paint(){},autoBubble(){},hideBubble(){},bubbleQueue:[],bubbleSeeded:false,playedKeys:{}}
runInNewContext(source.slice(start,end),app)
const flush=()=>new Promise(resolve=>setImmediate(resolve))
const ok=n=>({ok:true,status:200,json:async()=>({device:{label:n}})})
app.loadRemote()
for(let i=0;i<8;i++)app.loadRemote()
pending.shift()(ok('first'));await flush()
assert.equal(app.remote?.device?.label,'first','slow snapshot starved by polling')
assert.ok(pending.length<=1,'unbounded in-flight requests')
if(!pending.length)app.loadRemote()
const late=pending.shift()
assert.equal(timers.size,1)
for(const timer of [...timers.keys()])timer()
app.loadRemote()
pending.shift()({status:403,ok:false});await flush()
late(ok('stale'));await flush()
assert.equal(app.remote?.denied,true,'stale response restored revoked device')
assert.equal(timers.size,0)
app.loadRemote();pending.shift()(ok('recovered'));await flush()
assert.equal(app.remote?.device?.label,'recovered')
assert.equal(timers.size,0)
console.log('PASS slow polling, timeout, late success after denial, recovery, timer release')
