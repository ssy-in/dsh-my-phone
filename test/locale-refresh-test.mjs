import assert from 'node:assert/strict'
import vm from 'node:vm'
import {adminPage} from '../src/pages.js'
import {diagPage} from '../src/diag.js'
const nodes = new Map()
function element() {
  return { children:[], appendChild(child){ this.children.push(child) },
    set innerHTML(v){this.html=v;this.children=[];this.lastChild={}}, get innerHTML(){return this.html} }
}
function get(id){if(!nodes.has(id))nodes.set(id,element());return nodes.get(id)}
let calls=0
const env={document:{documentElement:{},title:'网络自检',getElementById:get,createElement:element},window:{},navigator:{onLine:true},screen:{},location:{protocol:'http:',origin:'http://localhost',pathname:'/'},setTimeout,clearTimeout,fetch:async()=>{calls++;return {ok:true,json:async()=>({now:Date.now()})}}}
for(const [,src] of diagPage().matchAll(/<script>([\s\S]*?)<\/script>/g))vm.runInNewContext(src,env)
await new Promise(r=>setImmediate(r))
assert.match(get('verdict').innerHTML,/未加密/)
const before=calls
get('mp-language').onclick()
assert.match(get('verdict').innerHTML,/Unencrypted/)
assert.equal(get('env-online').textContent,'Online')
assert.match(get('probes').children[0].lastChild.innerHTML,/Reachable/)
get('mp-language').onclick()
assert.match(get('verdict').innerHTML,/未加密/)
assert.equal(calls,before)
for(const [maxDevices,limit] of [[undefined,8],[12,12],[0,8]]) {
 const html=adminPage({state:{settings:{maxDevices},devices:[]},pairing:{peekTicket:()=>null}})
 assert.ok(html.includes('0/'+limit+')'))
}
console.log('PASS diagnostics toggled without network requests and device limits')
