export const languageBar = `<style>html[lang="zh-CN"] .mp-en,html[lang="en"] .mp-zh{display:none}#mp-language{float:right;margin:0 0 6px 8px;padding:6px 12px}body{overflow-wrap:anywhere}</style>
<button hidden type="button" id="mp-language">EN</button>
<script>
function mpText(zh,en){return document.documentElement.lang==='en'?en:zh}
;(function(){
  var key='dsh-my-phone.locale', button=document.getElementById('mp-language'), english=false
  var title=document.title
  try { english=localStorage.getItem(key)==='en' } catch (_) {}
  function paint(){
    document.documentElement.lang=english?'en':'zh-CN'
    button.textContent=english?'中':'EN'
    button.title=english?'Switch to Chinese':'切换到英文'
    button.hidden=false
    document.title=english ? title.replace(/设备配对|请扫码|这个地址过期了|正在恢复连接|信任这台电脑|设置|网络自检/g,function(x){return {'设备配对':'Pair device','请扫码':'Scan QR code','这个地址过期了':'Expired address','正在恢复连接':'Reconnecting','信任这台电脑':'Trust this computer','设置':'Settings','网络自检':'Network check'}[x]}) : title
  }
  button.onclick=function(){
    english=!english
    try { localStorage.setItem(key,english?'en':'zh') } catch (_) {}
    paint()
  }
  paint()
})()
</script>`

// Fixed interface copy only. Escape dynamic fields separately.
export function bilingual(zh, en) {
  return '<span class="mp-zh">' + zh + '</span><span class="mp-en">' + en + '</span>'
}
