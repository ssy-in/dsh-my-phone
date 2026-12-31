import { languageBar, bilingual } from './page-language.js'
/**
 * 手机端「网络自检」页。
 *
 * 为什么需要它：用户报「有的 https 一开就弹证书有问题」，而证书本身在这台电脑上验证是好的
 * （`*.trycloudflare.com`，Google Trust Services 签发）。那就只可能是「手机到 Cloudflare
 * 之间」出了问题，而这一类问题从服务端根本看不见，必须在手机浏览器里跑一次探测：
 *
 *   1. 本机时间 vs 服务器时间 → 时间偏了就会被判「证书未生效 / 已过期」
 *   2. 用 no-cors fetch 去摸三个不同的 https 站点 → 分清是「全网 https 都不通」还是「只有咱们那个域名不通」
 *   3. 把环境（协议/host/UA/网络类型）一起显示出来
 *
 * 页面本身不依赖任何外部脚本，也不读设备的配对凭据，纯只看网络。
 */

const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const CSS = `
:root{--bg:#f2f6fb;--card:#fff;--fg:#101a2c;--dim:#4e5f78;--line:#dbe6f2;--ok:#0a7a4b;--warn:#b45309;--bad:#c0271b;--accent:#0d7c8c}
*{box-sizing:border-box}
body{margin:0;padding:20px 14px 60px;background:var(--bg);color:var(--fg);
  font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,"PingFang SC","Microsoft YaHei",sans-serif}
h1{margin:0 0 4px;font-size:19px;font-weight:800}
.sub{margin:0 0 16px;font-size:12.5px;color:var(--dim)}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px 16px;margin:0 0 12px;
  box-shadow:0 6px 20px rgba(16,42,67,.05)}
.card h2{margin:0 0 10px;font-size:14.5px;font-weight:800;display:flex;align-items:center;gap:8px}
.row{display:flex;gap:10px;align-items:flex-start;padding:4px 0;font-size:13px;border-bottom:1px dashed #eef3f9}
.row:last-child{border-bottom:0}
.row .k{flex:0 0 96px;color:var(--dim)}
.row .v{flex:1;min-width:0;word-break:break-all;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px}
.tag{display:inline-block;padding:1px 8px;border-radius:999px;font-size:12px;font-weight:700;line-height:18px}
.tag.ok{background:#e6f7ef;color:var(--ok)}
.tag.bad{background:#fff0ee;color:var(--bad)}
.tag.warn{background:#fff4e0;color:var(--warn)}
.tag.wait{background:#eef3f9;color:var(--dim)}
#verdict{margin:10px 0 0;font-size:13.5px;line-height:1.7}
#verdict b{color:var(--bad)}
.hint{margin:10px 0 0;font-size:12.5px;color:var(--dim);line-height:1.65}
button{font:inherit;font-weight:700;border-radius:10px;border:1px solid #c9dced;background:#fff;color:var(--accent);
  padding:8px 14px;cursor:pointer}
button:active{transform:scale(.98)}
.foot{margin-top:16px;font-size:12px;color:#8296ab;text-align:center}
`

/**
 * @param {{ host?: string, tunnelUrl?: string }} opts
 */
export function diagPage({ host = '', tunnelUrl = '' } = {}) {
  // 探测目标：自己的隧道地址 + 两个公共站点做对照
  const selfHost = String(tunnelUrl || '').replace(/\/+$/, '')
  const targets = []
  if (selfHost) targets.push({ label: '外网入口', url: `${selfHost}/__myphone/diag/time`, tunnel: true })
  targets.push({ label: 'Cloudflare（对照）', url: 'https://cloudflare.com/cdn-cgi/trace' })
  targets.push({ label: '百度（对照）', url: 'https://www.baidu.com/' })

  return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>网络自检 · DSH My Phone</title>
<style>${CSS}</style>
</head><body>
${languageBar}
<h1>${bilingual("网络自检", "Network check")}</h1>
<p class="sub">${bilingual("当前入口：", "Current address: ")}<b>${esc(host || '未知')}</b></p>

<div class="card">
  <h2>${bilingual("1 · 环境", "1 · Environment")}</h2>
  <div class="row"><span class="k">${bilingual("页面地址", "Page URL")}</span><span class="v" id="env-url">—</span></div>
  <div class="row"><span class="k">${bilingual("协议", "Protocol")}</span><span class="v" id="env-proto">—</span></div>
  <div class="row"><span class="k">${bilingual("网络类型", "Network type")}</span><span class="v" id="env-net">—</span></div>
  <div class="row"><span class="k">${bilingual("在线", "Online")}</span><span class="v" id="env-online">—</span></div>
  <div class="row"><span class="k">${bilingual("浏览器", "Browser")}</span><span class="v" id="env-ua">—</span></div>
</div>

<div class="card">
  <h2>${bilingual("2 · 时间", "2 · Clock")}</h2>
  <div class="row"><span class="k">${bilingual("本机时间", "Device time")}</span><span class="v" id="t-local">—</span></div>
  <div class="row"><span class="k">${bilingual("服务器时间", "Server time")}</span><span class="v" id="t-server">—</span></div>
  <div class="row"><span class="k">${bilingual("偏差", "Difference")}</span><span class="v" id="t-skew">—</span></div>
</div>

<div class="card">
  <h2>${bilingual("3 · HTTPS 连通性", "3 · HTTPS connectivity")}</h2>
  <div id="probes"></div>
  <p class="hint">${bilingual("仅检查网络是否可达，不验证 DSH 登录状态。", "Checks connectivity only, not your DSH sign-in status.")}</p>
</div>

<div class="card">
  <h2>${bilingual("4 · 结论", "4 · Results")}</h2>
  <div id="verdict"><span class="tag wait">${bilingual("检测中…", "Checking…")}</span></div>
  <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
    <button id="again">${bilingual("再测一次", "Run again")}</button>
    <button id="copy">${bilingual("复制结果", "Copy results")}</button>
  </div>
</div>

<p class="foot">${bilingual("检测结果会发回这台电脑。", "Results are sent back to this computer.")}</p>

<script>
(function () {
  var TARGETS = ${JSON.stringify(targets).replace(/</g, '\\u003c')};
  TARGETS.forEach(function(t){t.label=mpText(t.label,{'外网入口':'Remote access','Cloudflare（对照）':'Cloudflare (control)','百度（对照）':'Baidu (control)'}[t.label]||t.label)});
  var result = { at: '', skewMs: 0, probes: [], env: {} };

  function set(id, text, cls) {
    var el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
    if (cls) el.className = 'v ' + cls;
  }
  function tag(kind, text) {
    return '<span class="tag ' + kind + '">' + text + '</span>';
  }
  function fmt(ms) {
    if (!isFinite(ms)) return '—';
    var a = Math.abs(ms);
    if (a < 1000) return (ms >= 0 ? '+' : '-') + a + mpText(" 毫秒", " ms");
    if (a < 60000) return (ms >= 0 ? '+' : '-') + (a / 1000).toFixed(1) + mpText(" 秒", " s");
    return (ms >= 0 ? '+' : '-') + Math.round(a / 60000) + mpText(" 分钟", " min");
  }

  // ── 环境 ──
  function env() {
    var c = navigator.connection || navigator.mozConnection || navigator.webkitConnection || {};
    var e = {
      url: location.origin + location.pathname,
      proto: location.protocol,
      net: [c.effectiveType || '', c.type || ''].filter(Boolean).join(' / ') || mpText("未知", "Unknown"),
      online: navigator.onLine ? mpText("在线", "Online") : mpText("离线", "Offline"),
      ua: navigator.userAgent,
      w: screen.width,
      h: screen.height,
      dpr: window.devicePixelRatio || 1,
    };
    result.env = e;
    paintEnvironment();
  }
  function paintEnvironment() {
    var e = result.env;
    set('env-url', e.url);
    set('env-proto', e.proto === 'https:' ? mpText("https（加密）", "HTTPS (encrypted)") : mpText("http（明文）", "HTTP (unencrypted)"));
    set('env-net', e.net);
    set('env-online', /^(在线|Online)$/.test(e.online) ? mpText('在线','Online') : mpText('离线','Offline'));
    if (/^(未知|Unknown)$/.test(e.net)) set('env-net',mpText('未知','Unknown'));
    set('env-ua', e.ua);
  }

  // ── 与服务器对表 ──
  function clock() {
    var t0 = Date.now();
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort() }, 8000);
    set('t-local', new Date().toLocaleString());
    return fetch('/__myphone/diag/time', { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error(); return r.json() })
      .then(function (j) {
        if (!Number.isFinite(j.now)) throw new Error();
        clearTimeout(timer);
        var rtt = Date.now() - t0;
        var skew = Date.now() - j.now - Math.round(rtt / 2);
        result.skewMs = skew;
        set('t-local', new Date().toLocaleString());
        set('t-server', new Date(j.now).toLocaleString(), 'ok');
        set('t-skew', fmt(skew), Math.abs(skew) > 120000 ? 'bad' : 'ok');
        return skew;
      })
      .catch(function () {
        clearTimeout(timer);
        set('t-server', mpText("校时失败", "Clock check failed"), 'bad');
        result.clockFailed = true;
        set('t-skew', '—');
        return NaN;
      });
  }

  // ── https 探测 ──
  var displays = [];
  function refreshLanguage() {
    paintEnvironment();
    displays.forEach(function(draw){draw()});
    if (result.skewMs != null) set('t-skew', fmt(result.skewMs));
    if (result.clockFailed) set('t-server',mpText('校时失败','Clock check failed'),'bad');
    if (result.probes.length) verdict(result.skewMs == null ? NaN : result.skewMs);
    else document.getElementById('verdict').innerHTML = tag('wait',mpText('检测中…','Checking…'));
    document.getElementById('copy').textContent = mpText('复制结果','Copy results');
  }
  var languageButton = document.getElementById('mp-language');
  var changeLanguage = languageButton.onclick;
  languageButton.onclick = function(){ changeLanguage(); refreshLanguage() };
  function probe(t) {
    var t0 = Date.now();
    var box = document.createElement('div');
    box.className = 'row';

    var status = null;
    var index = TARGETS.indexOf(t);
    function draw() {
      var label = t.tunnel ? mpText('外网入口','Remote access') : index === TARGETS.length-1 ? mpText('百度（对照）','Baidu (control)') : mpText('Cloudflare（对照）','Cloudflare (control)');
      box.innerHTML = '<span class="k">' + label + '</span><span class="v">' + tag('wait',mpText('探测中…','Testing…')) + '</span>';
      if (!status) return;
      var why = status.timeout ? mpText('超时 8s','Timeout (8 s)') : status.name || mpText('失败','Failed');
      box.lastChild.innerHTML = (status.ok ? tag('ok',mpText('通','Reachable')) : tag('bad',mpText('不通','Unreachable'))) + ' ' + status.ms + ' ms';
      if (!status.ok) box.lastChild.appendChild(document.createTextNode(' · ' + why));
    }
    displays.push(draw);
    draw();
    document.getElementById('probes').appendChild(box);
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort() }, 8000);
    var opt = { mode: 'no-cors', cache: 'no-store', credentials: 'omit', redirect: 'follow' };
    if (ctrl) opt.signal = ctrl.signal;
    return fetch(t.url, opt)
      .then(function () {
        clearTimeout(timer);
        var ms = Date.now() - t0;
        status = {ok:true,ms:ms}; draw();
        return { label: t.label, url: t.url, ok: true, ms: ms };
      })
      .catch(function (e) {
        clearTimeout(timer);
        var ms = Date.now() - t0;
        var why = ctrl && ctrl.signal && ctrl.signal.aborted ? mpText("超时 8s", "Timeout (8 s)") : (e && e.name ? e.name : mpText("失败", "Failed"));
        status = {ok:false,ms:ms,timeout:ctrl && ctrl.signal.aborted,name:e && e.name}; draw();
        return { label: t.label, url: t.url, ok: false, ms: ms, error: why };
      });
  }

  // ── 结论 ──
  function verdict(skew) {
    var box = document.getElementById('verdict');
    var self = TARGETS[0].tunnel ? result.probes[0] : null;
    var controls = result.probes.slice(self ? 1 : 0);
    var controlsOk = controls.filter(function (p) { return p.ok }).length;
    var httpPage = location.protocol === 'http:';
    var lines = [];

    if (!isFinite(skew)) lines.push(mpText("校时失败，请检查电脑上的 DSH 是否在运行。", "Clock check failed. Make sure DSH is running on your computer."));
    else if (Math.abs(skew) > 120000) lines.push(mpText("手机和电脑时间相差超过 2 分钟，可能影响证书验证。请开启自动校时。", "Clocks differ by over 2 minutes. Enable automatic time to avoid certificate errors."));
    if (!self) {
      lines.push(mpText("没有外网入口地址，未检测隧道。对照网站可达：", "No remote address. Tunnel not tested. Reachable controls: ") + controlsOk + '/' + controls.length + '。');
    } else if (self.ok) {
      lines.push(mpText("外网地址可达。如仍无法登录，请重新扫码。", "Remote address reachable. Scan again if sign-in fails."));
    } else if (controlsOk) {
      lines.push(mpText("外网入口不可达。请检查电脑上的外网开关，或换个网络再试。", "Remote address unreachable. Check remote access on your computer or switch networks."));
    } else {
      lines.push(mpText("所有检测地址均不可达。请检查手机网络后重试。", "No sites reachable. Check your phone network and retry."));
    }

    if (httpPage) {
      lines.push(mpText("当前连接未加密，请仅在可信网络使用。", "Unencrypted connection. Only use a trusted network."));
    }
    box.innerHTML = lines.join('<br><br>');
    result.verdict = box.textContent;
  }

  function run() {
    var again = document.getElementById('again');
    var copy = document.getElementById('copy');
    if (again.disabled) return;
    again.disabled = copy.disabled = true;
    copy.textContent = mpText("复制结果", "Copy results");
    displays = [];
    document.getElementById('probes').innerHTML = '';
    result = { at: new Date().toISOString(), skewMs: null, probes: [], env: {} };
    document.getElementById('verdict').innerHTML = tag('wait', mpText("检测中…", "Checking…"));
    env();
    Promise.all([clock(), Promise.all(TARGETS.map(probe))]).then(function (values) {
      result.probes = values[1];
      verdict(values[0]);
      report();
      again.disabled = copy.disabled = false;
    });
  }

  function report() {
    try {
      fetch('/__myphone/diag/report', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(result),
      }).catch(function () {});
    } catch (e) {}
  }

  document.getElementById('again').onclick = run;
  document.getElementById('copy').onclick = function () {
    var text = JSON.stringify(result, null, 2);
    var button = this;
    function manual() { window.prompt(mpText("请手动复制检测结果", "Copy the results manually"), text) }
    if (!navigator.clipboard || !navigator.clipboard.writeText) return manual();
    navigator.clipboard.writeText(text).then(function () { button.textContent = mpText("已复制", "Copied") }, manual);
  };

  run();
})();
</script>
</body></html>`
}
