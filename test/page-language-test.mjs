import assert from 'node:assert/strict'
import vm from 'node:vm'
import {scanPage,trustPage,loginPage,adminPage,staleHostPage,errorPage} from '../src/pages.js'
import {diagPage} from '../src/diag.js'
for(const [html,phrase] of [[scanPage(),'Scan the QR code'],[trustPage(),'Trust this computer?'],[loginPage(),'Pair this device'],[adminPage({state:{settings:{},devices:[]},pairing:{peekTicket:()=>null}}),'Local access'],[staleHostPage(),'This address has expired'],[errorPage('503','auth','GET'),'DSH authentication failed'],[errorPage('502','network','POST'),'avoid submitting twice'],[diagPage(),'Network check']]) {
 assert.ok(html.includes(phrase),phrase)
 const scripts=Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g),m=>new vm.Script(m[1]))
 if(html.includes('DSH My Phone · 50')) {
   assert.equal(scripts.length,0)
   assert.ok(html.includes('href="/"'))
   continue
 }
 const button={},doc={documentElement:{},getElementById:()=>button,title:'DSH'}
 const store=new Map(),localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}
 const mount=()=>scripts[0].runInNewContext({document:doc,localStorage})
 mount();assert.equal(button.textContent,'EN');button.onclick();assert.equal(doc.documentElement.lang,'en');mount();assert.equal(button.textContent,'中');button.onclick();assert.equal(doc.documentElement.lang,'zh-CN')
}
console.log('PASS standalone pages: language switch, reload, script syntax')
