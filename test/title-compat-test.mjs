import assert from 'node:assert/strict'
import { watchTurns } from '../src/turn-watch.js'
const listeners = new Map()
let legacy = 0
const api = {
  stateOf(session,key) { legacy++; return session[key] },
  getProjections(session,keys) { return {values: {subagent:session.view}} },
}
const ctx = {get(key){return key === 'sessionTitle' ? {get:s=>s.official} : key==='sessionProjections' ? api : null}, on(key,fn){listeners.set(key,fn)}}
const {sessionTitleOf: name} = watchTurns({ctx, gate:{},log:{info(){}},liveSessionTitles:new Map(),runningTurns:new Map(),clockOf:String})
assert.equal(name({id:'a',official:{title:'主标题'},title:'旧标题'}),'主标题')
assert.equal(legacy,0)
assert.equal(name({id:'b',titleInput:{first:{text:'首条消息'}}}),'首条消息')
const child={header:{origin:'subagent'},isOwnSeq: n=>n>=5}
const identity = {seq:6,label:'独立任务'}
const before=legacy
assert.equal(name({...child,id:'c',view:identity,subagent:{identity}}),'独立任务')
if (true) assert.equal(legacy,before,'public identity should avoid deprecated lookup')
assert.match(name({...child,id:'d',view:{seq:1,label:'父任务'},subagent:{identity:{seq:1,label:'父任务'}}}),/^子任务/)
delete api.getProjections
assert.equal(name({...child,id:'e',subagent:{identity}}),'独立任务')
delete api.stateOf
assert.equal(name({id:'f',cwd:'C:/work/demo'}),'demo')
console.log('PASS public title, first prompt, resumed child, fork isolation, legacy and absent service')
