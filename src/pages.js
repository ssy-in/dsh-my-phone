import { languageBar, bilingual } from './page-language.js'
import { readFileSync } from 'node:fs'
import { toSvg } from './qr.js'

// 页脚版本号跟着 package.json 走：以前这里写死 v0.3，跟实际版本差了一大截
const PKG_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || ''
  } catch {
    return ''
  }
})()

const BASE_CSS = `:root{
  --bg:#f2f6fb; --card:#ffffff; --line:#d9e3f0; --line2:#eef3f9;
  --fg:#101a2c; --dim:#4e5f78; --accent:#1f6feb; --accent-dark:#1558c4;
  --danger:#c0271b; --danger-bg:#fff3f1; --danger-line:#f3c3bc;
  --ok:#0a7a4b; --ok-bg:#eafaf1; --amber:#a56a00; --amber-bg:#fff8e8;
}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:var(--bg);color:var(--fg);
  font:15px/1.65 "PingFang SC","Microsoft YaHei",system-ui,-apple-system,"Segoe UI",sans-serif;
  -webkit-text-size-adjust:100%}
/* 手机上下滑动要正常：iOS 上被 100% 高度夹死就滑不动了 */
html{min-height:100%;overflow-y:auto;-webkit-overflow-scrolling:touch}
body{padding:22px 16px calc(72px + env(safe-area-inset-bottom,0px));max-width:720px;margin:0 auto;
  min-height:100%;overflow-x:hidden;-webkit-overflow-scrolling:touch}
.scroll{max-height:48vh;overflow-y:auto;-webkit-overflow-scrolling:touch}
h1{font-size:26px;margin:0 0 4px;letter-spacing:.3px;color:#0b1424}
h2{font-size:13px;margin:28px 0 10px;color:var(--dim);font-weight:700;
  text-transform:uppercase;letter-spacing:1.2px}
.sub{color:var(--dim);font-size:13px;margin:0 0 18px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;
  padding:16px;margin:0 0 14px;box-shadow:0 1px 2px rgba(16,26,44,.04)}
.danger{border:1px solid var(--danger-line);background:var(--danger-bg);border-left:6px solid var(--danger);
  border-radius:14px;padding:14px 16px;margin:16px 0;color:#5d1a13}
.danger strong{color:var(--danger);font-size:17px;display:block;margin-bottom:6px;letter-spacing:.2px}
.danger ul{margin:8px 0 0;padding-left:20px}
.danger li{margin:6px 0;font-size:14px;color:#4a211c}
.warn{color:#8a4b00;font-weight:700}
.row{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:14px 0}
.row+.row{border-top:1px solid var(--line2)}
.row .label{font-size:15px;font-weight:600}
.row .hint{color:var(--dim);font-size:12.5px;margin-top:3px}
.badge{font-size:12px;padding:3px 10px;border-radius:999px;border:1px solid var(--line);
  color:var(--dim);white-space:nowrap;background:#f7f9fc}
.badge.on{color:var(--ok);border-color:#bfe7d2;background:var(--ok-bg)}
.badge.off{color:var(--dim);background:#f4f6fa}
.badge.hot{color:var(--danger);border-color:var(--danger-line);background:var(--danger-bg)}
button{font:inherit;cursor:pointer;border-radius:12px;border:1px solid var(--line);
  background:#fff;color:var(--fg);padding:11px 18px;font-weight:600;transition:.15s;
  box-shadow:0 1px 2px rgba(16,26,44,.05)}
button:hover{background:#f5f8fd;border-color:#c4d4e8}
button:active{transform:scale(.985)}
button.primary{background:var(--accent);border-color:var(--accent);color:#fff}
button.primary:hover{background:var(--accent-dark);border-color:var(--accent-dark)}
/* 开关打开时高亮：一眼能看出「现在是开着的」 */
button.on{background:var(--ok);border-color:var(--ok);color:#fff;
  box-shadow:0 3px 12px rgba(10,122,75,.28)}
button.on:hover{background:#086339;border-color:#086339}
button.on.hot{background:var(--danger);border-color:var(--danger);
  box-shadow:0 3px 12px rgba(192,39,27,.28)}
button.on.hot:hover{background:#9e1f15;border-color:#9e1f15}
button.dangerbtn{background:#fff;border-color:var(--danger-line);color:var(--danger);font-weight:600}
button.dangerbtn:hover{background:var(--danger-bg)}
button:disabled{opacity:.5;cursor:not-allowed;box-shadow:none}
code,.mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
.url{font-size:16px;word-break:break-all;background:#f7f9fc;border:1px solid var(--line);
  border-radius:12px;padding:13px;margin-top:10px;color:#0b1424;font-weight:600}
.code{font-family:ui-monospace,Consolas,monospace;font-size:44px;letter-spacing:10px;
  text-align:center;padding:20px 8px 18px;background:#eef4ff;border:2px dashed #a9c4ee;
  border-radius:14px;color:#0b3f8f;font-weight:800;line-height:1.15}
.code.empty{font-size:15px;letter-spacing:0;color:var(--dim);font-weight:500;
  background:#f7f9fc;border:2px dashed var(--line);padding:26px 12px}
.devs{width:100%;border-collapse:collapse;font-size:14px}
.devs th{color:var(--dim);font-weight:600;text-align:left;padding:8px 6px;font-size:12px;
  border-bottom:1px solid var(--line)}
.devs td{padding:11px 6px;border-bottom:1px solid var(--line2);vertical-align:middle}
.devs tr:last-child td{border-bottom:none}
.err{color:#7d1a12;background:var(--danger-bg);border:1px solid var(--danger-line);
  border-radius:12px;padding:11px 13px;margin:12px 0;font-size:14px;font-weight:600}
.muted{color:var(--dim);font-size:13px}
.center{text-align:center}
input[type=text]{width:100%;font:inherit;font-family:ui-monospace,Consolas,monospace;
  font-size:26px;letter-spacing:6px;text-align:center;padding:16px 10px;border-radius:12px;
  border:1.5px solid var(--line);background:#f7f9fc;color:var(--fg);margin:10px 0;font-weight:700}
input[type=text]:focus{outline:3px solid #bcd4f7;outline-offset:1px;border-color:var(--accent);
  background:#fff}
.foot{margin-top:38px;color:#7c8aa3;font-size:12px;text-align:center;line-height:1.9}
.qrbox{background:#fff;border:1px solid var(--line);border-radius:16px;padding:10px;
  display:flex;justify-content:center;margin:8px auto 0;width:max-content;max-width:100%}
.qrbox svg{width:260px;height:260px;max-width:78vw;max-height:78vw;display:block}
.pill{display:inline-flex;gap:6px;margin:6px 6px 0 0}
.pill button{padding:8px 14px;border-radius:999px;font-size:13px}
.pill button.sel{background:var(--accent);border-color:var(--accent);color:#fff}
select{font:inherit;background:#fff;color:var(--fg);border:1px solid var(--line);
  border-radius:12px;padding:10px 12px;font-weight:600}
.btnrow{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px}
.btnrow button{flex:1 1 160px}
`

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** 把入口地址画成二维码；太长或编码失败就返回空串，页面退化成"只有文字地址"。 */
function qrBlock(address) {
  if (!address) return ''
  try {
    const { svg } = toSvg(address, { scale: 7, margin: 3, dark: '#0b1220', light: '#ffffff' })
    return `<div class="qrbox">${svg}</div>`
  } catch {
    return `<p class="muted">${bilingual("二维码生成失败，请在手机上打开下方链接。", "Could not create a QR code. Open the link below on your phone.")}</p>`
  }
}

const HEAD = (title, bar = languageBar) => `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'self'; form-action 'self'; base-uri 'none'">
<title>${esc(title)}</title><style>${BASE_CSS}</style>
</head><body>
${bar}
`

export function loginPage({ error = '', next = '/', code = '', attemptsLeft = null } = {}) {
  const hint =
    attemptsLeft === null || attemptsLeft === undefined
      ? ''
      : attemptsLeft > 0
        ? `<div class="muted" style="margin-top:8px">再错 ${attemptsLeft} 次后会锁 15 分钟。 / Incorrect attempts left before a 15-minute lockout: ${attemptsLeft}.</div>`
        : `<div class="muted" style="margin-top:8px">${bilingual("已经锁住了，等 15 分钟再试。", "Locked. Try again in 15 minutes.")}</div>`

  return `${HEAD('DSH My Phone · 设备配对')}
<h1>DSH My Phone</h1>
<p class="sub">${bilingual("这是一台私人电脑的远程入口", "Remote access to a private computer")}</p>

<div class="danger">
  <strong>${bilingual("⚠ 非本人请立刻关闭此页面", "⚠ If this is not your computer, close this page now.")}</strong>
  <ul>
    <li>${bilingual("进入后，你能以<strong>电脑主人的身份</strong>操作他的 DSH：读文件、跑命令、看聊天记录。", "You can use DSH as the owner to read files, run commands and view conversations.")}</li>
    <li>${bilingual("配对码只能使用一次，3 分钟后自动失效。", "The code works once and expires in 3 minutes.")}</li>
    <li>${bilingual("不要在别人的手机、公共电脑或借来的设备上配对。", "Never pair on a public or borrowed device.")}</li>
  </ul>
</div>

<form method="POST" action="/__myphone/pair" class="card" autocomplete="off" id="pairForm">
  <label class="muted" for="code">${bilingual("输入电脑上显示的 6 位配对码", "Enter the 6-character code shown on your computer")}</label>
  <input id="code" name="code" type="text" inputmode="latin" maxlength="7"
         placeholder="ABC-DEF" autofocus spellcheck="false" autocapitalize="characters"
         value="${esc(code)}">
  <input type="hidden" name="next" value="${esc(next)}">
  ${error ? `<div class="err"><strong>${bilingual("配对没成功", "Pairing failed")}</strong><br>${esc(error)}${hint}</div>` : ''}
  <button class="primary" type="submit" id="pairSubmit" style="width:100%;padding:15px;font-size:17px">${bilingual("配对这台设备", "Pair this device")}</button>
</form>

<p class="foot">
  ${bilingual("电脑端打开：DSH → 设置 → DSH My Phone → 生成配对码", "On your computer: DSH → Settings → DSH My Phone → Generate pairing code")}<br>
  ${bilingual("配对所有设备都能在电脑端单独移除", "Remove individual devices on your computer.")}
</p>
<script>
(function () {
  var form = document.getElementById('pairForm')
  var btn = document.getElementById('pairSubmit')
  var input = document.getElementById('code')
  if (input) {
    // 自动大写、自动补横杠：输 6 位字母数字就变成 ABC-DEF
    input.addEventListener('input', function () {
      var v = input.value.toUpperCase().replace(/[^0-9A-Z]/g, '')
      input.value = v.length > 3 ? v.slice(0, 3) + '-' + v.slice(3, 6) : v
    })
  }
  if (form && btn) {
    form.addEventListener('submit', function () {
      btn.disabled = true
      btn.textContent = mpText("正在配对…", "Pairing…")
      btn.style.opacity = '0.75'
    })
  }
})()
</script>
</body></html>`
}

/**
 * 手机跑过来但没凭据（或凭据过期）时看到的页。
 *
 * 这里不再有输入框：入口没有密码，也不接受手输的配对码 —— 只能扫电脑上的码。
 * 网页只负责把人挡回去并告诉他下一步做什么。
 */
export function scanPage({ error = '', device = '', host = '' } = {}) {
  return `${HEAD('DSH My Phone · 请扫码')}
<h1>${bilingual("用手机扫电脑上的码", "Scan the QR code on your computer")}</h1>
<p class="sub">${bilingual("只扫描自己电脑生成的二维码。", "Only scan codes from your own computer.")}</p>

${error ? `<div class="err"><strong>${bilingual("连接失败", "Connection failed")}</strong><br>${esc(error)}</div>` : ''}

<div class="card">
  <div class="row" style="padding-top:0">
    <div>
      <div class="label">${bilingual("在电脑上打开 DSH，点击悬浮球生成二维码。", "Open DSH on your computer and click the floating button to create a QR code.")}</div>
      <div class="hint">${bilingual("首次扫码后，在手机上点「信任这台电脑」。", "After the first scan, tap “Trust this computer” on your phone.")}</div>
    </div>
  </div>
  ${
    device
      ? `<div class="row"><div><div class="label">${bilingual("这台设备", "This device")}</div><div class="hint">${esc(device)}</div></div></div>`
      : ''
  }
  ${
    host
      ? `<div class="row"><div><div class="label">${bilingual("当前地址", "Current address")}</div><div class="hint"><span class="mono">${esc(host)}</span><br>${bilingual("地址变更后请重新扫码。", "Scan again if the address changes.")}</div></div></div>`
      : ''
  }
</div>

<div class="card" id="autoCard" style="display:none">
  <div class="row" style="padding-top:0">
    <div>
      <div class="label" id="autoMsg">${bilingual("正在恢复连接…", "Reconnecting…")}</div>
    </div>
  </div>
</div>

<p class="foot"><a href="/__myphone/diag">${bilingual("网络自检", "Network check")}</a></p>
<script>
(function () {
  var KEY = 'dsh-my-phone.pass'
  var k = null
  try { k = localStorage.getItem(KEY) } catch (e) { k = null }
  if (!k) return
  var card = document.getElementById('autoCard')
  var msg = document.getElementById('autoMsg')
  if (card) card.style.display = 'block'
  fetch('/__myphone/pair', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'lt=' + encodeURIComponent(k),
  })
    .then(function (r) {
      if (r.ok || r.redirected) {
        if (msg) msg.textContent = mpText("连上了，正在进入…", "Connected. Opening DSH…")
        location.replace('/')
        return
      }
      try { localStorage.removeItem(KEY) } catch (e) {}
      if (card) card.style.display = 'none'
    })
    .catch(function () {
      if (card) card.style.display = 'none'
    })
})()
</script>
</body></html>`
}

/**
 * 旧隧道域名。
 *
 * 免费隧道（quick tunnel）每次启动都换一个新域名，手机上存的书签/历史里的那个
 * 早就不是这台电脑了。浏览器转到它只会得到 Cloudflare 的 502/1033 或"不是私密连接"，
 * 很容易被看成"我被人劫持了"。所以提前认出来，给一句人话，节省一次心慌。
 */
export function staleHostPage({ host = '', current = '' } = {}) {
  return `${HEAD('DSH My Phone · 这个地址过期了')}
<h1>${bilingual("这个地址已经过期了", "This address has expired")}</h1>
<p class="sub">${bilingual("重启外网入口后，临时地址会变更。", "Restarting remote access changes the temporary address.")}</p>

<div class="danger">
  <ul>
    <li>${bilingual("旧地址：", "Old address: ")}<code>${esc(host)}</code></li>
    <li>${bilingual("新地址：", "New address: ")}<code>${current ? esc(current) : bilingual('外网入口暂不可用', 'Remote access unavailable')}</code></li>
  </ul>
</div>

<div class="card">
  <div class="row" style="padding-top:0">
    <div>
      <div class="label">${bilingual("请重新扫码", "Scan again")}</div>
      <div class="hint">${bilingual("在电脑上点击 DSH 悬浮球，生成新的二维码。", "Click the floating button in DSH on your computer to create a new code.")}</div>
    </div>
  </div>
</div>
</body></html>`
}

/**
 * 手机扫完二维码后看到的「信任」页。
 *
 * 这是整套设计里唯一一个"人要主动点一下"的地方：光扫到二维码什么都不给，
 * 点了这个按钮才建立设备凭据。二维码被偷看、被转发，最多也就是让别人看到
 * 这一页 —— 他点下去，你在电脑端能立刻看到多了一台设备并撤销。
 */
export function trustPage({ ticket = '', device = '这台设备', error = '', relink = false } = {}) {
  return `${HEAD(relink ? 'DSH My Phone · 正在恢复连接' : 'DSH My Phone · 信任这台电脑')}
<h1>${relink ? bilingual("正在恢复连接…", "Reconnecting…") : bilingual("信任这台电脑？", "Trust this computer?")}</h1>
${error ? `<div class="danger"><strong>⚠ ${esc(error)}</strong></div>` : ''}

${relink
      ? ''
      : `<div class="danger">
  <strong>${bilingual("仅配对自己的手机和电脑。", "Only pair your own phone and computer.")}</strong>
  <p>${bilingual("配对后，这台手机可通过 DSH 读取文件、执行命令和查看全部对话。二维码来源不明时，请关闭页面。", "Pairing lets this phone read files, run commands and view all conversations through DSH. Close this page if you do not recognize the QR code.")}</p>
</div>`}

<form method="POST" action="/__myphone/pair" class="card" autocomplete="off" id="trustForm">
  <input type="hidden" name="t" value="${esc(ticket)}">
  <div class="row" style="padding-top:0">
    <div>
      <div class="label">${bilingual("当前设备", "Current device")}</div>
      <div class="hint">${esc(device)}</div>
    </div>
    <span class="badge">${bilingual("有效期 180 天", "Valid for 180 days")}</span>
  </div>
  <button class="primary" type="submit" id="trustBtn" style="width:100%;padding:16px;font-size:17px;margin-top:6px"
    ${relink ? 'disabled' : ''}>
    ${relink ? bilingual("正在连接 DSH…", "Connecting to DSH…") : bilingual("信任这台电脑，进入 DSH", "Trust this computer and open DSH")}
  </button>
  <p class="muted center" style="margin:14px 0 0" id="trustHint">
    ${relink
      ? bilingual("已配对，将自动进入。", "Already paired. Opening DSH automatically.")
      : bilingual("可在电脑端「已配对设备」中断开。", "Disconnect under Paired devices on your computer.")}
  </p>
</form>

<p class="foot">
  ${bilingual("二维码 3 分钟内有效，仅限一次。", "This QR code works once and expires in 3 minutes.")}
</p>
<script>
(function () {
  var form = document.getElementById('trustForm')
  var btn = document.getElementById('trustBtn')
  var hint = document.getElementById('trustHint')
  var relink = ${relink ? 'true' : 'false'}
  var sent = false
  if (form && btn) {
    form.addEventListener('submit', function (e) {
      // 只允许提交一次：连点 / 自动提交 + 手点撞在一起时，第二下直接吞掉
      if (sent) {
        e.preventDefault()
        return false
      }
      sent = true
      btn.disabled = true
      btn.textContent = mpText("正在连接 DSH…", "Connecting to DSH…")
      btn.style.opacity = '0.75'
      if (hint) hint.textContent = mpText("请稍候，正在进入…", "Opening DSH. Please wait…")
    })
  }
  // 已信任的设备：不用人再点一下，进来就自动提交（票据依旧只能用一次、3 分钟过期）
  if (relink && form) {
    setTimeout(function () { form.submit() }, 80)
    // 8 秒还没走出去，说明网络卡住了 —— 把按钮换成"别点"的提示，别让人越点越乱
    setTimeout(function () {
      if (btn) btn.textContent = mpText("正在连接 DSH…", "Connecting to DSH…")
      if (hint) hint.textContent = mpText("连接较慢。若仍未进入，请换一个二维码重扫。", "Slow connection. If DSH does not open, scan a new code.")
    }, 8000)
  }
})()
</script>
</body></html>`
}

export function adminPage({ state, pairing, addresses = [] }) {
  const s = state.settings
  const devices = state.devices
  // v0.6 起不再自动发票：没票就显示「点下面按钮生成」，过期也停在失效状态等人点。
  const liveTicket = pairing.peekTicket()
  const pairUrl = liveTicket && addresses[0]
    ? `${addresses[0].replace(/\/?$/, '/')}__myphone/pair?t=${encodeURIComponent(liveTicket.ticket)}`
    : ''

  const deviceRows = devices.length
    ? devices
        .map(
          (d) => `<tr>
      <td>${esc(d.label)}</td>
      <td>${
        d.trustedAt
          ? `<span class="badge on">${bilingual("已信任", "Trusted")}</span>`
          : `<span class="badge hot">${bilingual("未信任", "Not trusted")}</span>`
      }</td>
      <td class="muted">${d.lastSeen ? timeAgo(d.lastSeen) : bilingual("从未连接", "Never connected")}</td>
      <td style="text-align:right;white-space:nowrap">
        ${
          d.trustedAt
            ? `<button class="dangerbtn" data-untrust="${esc(d.id)}">${bilingual("断开", "Disconnect")}</button>`
            : `<button data-trust="${esc(d.id)}">${bilingual("信任", "Trust")}</button>`
        }
        <button class="dangerbtn" data-remove="${esc(d.id)}">${bilingual("移除", "Remove")}</button>
      </td>
    </tr>`,
        )
        .join('')
    : `<tr><td colspan="4" class="muted" style="padding:16px 6px">${bilingual("还没有配对的设备", "No paired devices yet")}</td></tr>`

  return `${HEAD('DSH My Phone · 设置')}
<h1>DSH My Phone</h1>

<div class="danger">
  <strong>${bilingual("请勿分享二维码或配对链接", "Never share the QR code or pairing link")}</strong>
  <ul>
    <li>${bilingual("配对后可读文件、执行命令、查看全部对话。请勿使用没有锁屏保护的设备或公共 Wi-Fi。", "Pairing allows file access, command execution and viewing all chats. Avoid public Wi-Fi and devices without a screen lock.")}</li>
    <li>${bilingual("两个入口默认开启，不用时请关闭。外网流量对 Cloudflare 可见，请勿传输敏感信息。", "Both access modes are on by default. Turn them off when not in use. Cloudflare can see remote traffic. Do not send sensitive data.")}</li>
  </ul>
</div>

<h2>${bilingual("入口", "Access")}</h2>
<div class="card">
  <div class="row">
    <div>
      <div class="label">${bilingual("局域网访问 ", "Local access")}<span class="badge ${s.lanEnabled ? 'on' : 'off'}">${s.lanEnabled ? bilingual("已开启", "On") : bilingual("已关闭", "Off")}</span></div>
      <div class="hint">${bilingual("同一局域网，明文传输", "Same network, unencrypted")}</div>
    </div>
    <button class="${s.lanEnabled ? 'on' : ''}" data-toggle="lan">${s.lanEnabled ? bilingual("关闭", "Turn off") : bilingual("开启", "Turn on")}</button>
  </div>
  <div class="row">
    <div>
      <div class="label">${bilingual("外网访问 ", "Remote access")}<span class="badge ${s.tunnelEnabled ? 'hot' : 'off'}">${s.tunnelEnabled ? bilingual("已开启 · 高风险", "On · High risk") : bilingual("已关闭", "Off")}</span></div>
      <div class="hint">${bilingual("通过 Cloudflare 远程连接", "Remote connection via Cloudflare")}</div>
    </div>
    <button class="${s.tunnelEnabled ? 'on hot' : ''}" data-toggle="tunnel">${s.tunnelEnabled ? bilingual("关闭", "Turn off") : bilingual("开启", "Turn on")}</button>
  </div>
  <div class="row" style="padding-top:0">
    <div><div class="hint">${bilingual("外网入口自动关闭", "Remote access timeout")}</div></div>
    <select id="autooff-tunnel">
      ${[0, 15, 30, 60, 120]
        .map((m) => `<option value="${m}" ${Number(s.tunnelAutoOffMinutes || 0) === m ? 'selected' : ''}>${m === 0 ? '不自动关 / Never' : m + ' 分钟 / min'}</option>`)
        .join('')}
    </select>
  </div>
  ${
    pairUrl
      ? `${qrBlock(pairUrl)}
         <p class="muted center" style="margin:8px 0 0">${bilingual("扫码后点「信任这台电脑」。二维码 3 分钟内有效，仅限一次。", "Scan and tap “Trust this computer”. The code works once within 3 minutes.")}</p>
         <div class="url mono" id="addr">${esc(pairUrl)}</div>
         <div class="btnrow">
           <button data-reload>${bilingual("换一个二维码", "Replace QR code")}</button>
           <button data-copy>${bilingual("复制链接", "Copy link")}</button>
         </div>`
      : `<p class="muted center">${bilingual("还没有二维码", "No QR code yet")}</p>
         <div class="btnrow"><button class="primary" data-reload>${bilingual("生成二维码", "Create QR code")}</button></div>`
  }
</div>

<h2>${bilingual('已配对设备', 'Paired devices')} (${devices.length}/${Number.isSafeInteger(s.maxDevices) && s.maxDevices > 0 ? s.maxDevices : 8})</h2>
<div class="card">
  <table class="devs">
    <thead><tr><th>${bilingual("设备", "Device")}</th><th>${bilingual("信任", "Trust")}</th><th>${bilingual("最近连接", "Last connected")}</th><th></th></tr></thead>
    <tbody>${deviceRows}</tbody>
  </table>
  ${devices.length ? `<p class="muted" style="margin:12px 0 0">${bilingual("断开后需重新扫码。", "Scan again after disconnecting.")}</p>` : ''}
</div>

<p class="foot">
  v${PKG_VERSION} · ${bilingual('仅本机可访问 · state.json 含密钥，请勿外传', 'Local only · Never share state.json. It contains secrets.')}
</p>

<script>
async function post(action, payload){
  const r = await fetch('/__myphone/api/' + action, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-myphone-admin': '1' },
    body: JSON.stringify(payload || {})
  });
  let data = {};
  try { data = await r.json(); } catch (e) {}
  if (!r.ok) throw new Error(data && data.error ? data.error : ('HTTP ' + r.status));
  return data;
}

document.addEventListener('click', async (e) => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.toggle) {
    t.disabled = true;
    try { await post('toggle', { key: t.dataset.toggle }); location.reload(); }
    catch (err) { alert(mpText("操作失败：", "Action failed: ") + err.message); t.disabled = false; }
  } else if (t.dataset.trust) {
    t.disabled = true;
    try { await post('trust', { id: t.dataset.trust }); location.reload(); }
    catch (err) { alert(mpText("操作失败：", "Action failed: ") + err.message); t.disabled = false; }
  } else if (t.dataset.untrust) {
    if (!confirm(mpText("断开这台设备？它会立刻失效，下次要重新扫码。", "Disconnect immediately? This device will need to scan again."))) return;
    t.disabled = true;
    try { await post('untrust', { id: t.dataset.untrust }); location.reload(); }
    catch (err) { alert(mpText("操作失败：", "Action failed: ") + err.message); t.disabled = false; }
  } else if (t.dataset.remove) {
    if (!confirm(mpText("移除这台设备？它下次需要重新配对。", "Remove this device? It will need to pair again."))) return;
    try { await post('remove', { id: t.dataset.remove }); location.reload(); }
    catch (err) { alert(mpText("操作失败：", "Action failed: ") + err.message); }
  } else if (t.hasAttribute('data-reload')) {
    // 「换一个二维码」要真的换：后端直接发一张新票据，再刷新本页
    t.disabled = true;
    try { await post('ticket'); location.reload(); }
    catch (err) { alert(mpText("换码失败：", "Could not replace code: ") + err.message); t.disabled = false; }
  } else if (t.hasAttribute('data-copy')) {
    try {
      await navigator.clipboard.writeText(document.getElementById('addr').textContent);
      t.textContent = mpText("已复制", "Copied");
    } catch { t.textContent = mpText("请手动复制", "Copy manually"); }
    setTimeout(() => t.textContent = mpText("复制链接", "Copy link"), 1500);
  }
});
// 自动关闭只留外网这一条：局域网只在家里的 Wi-Fi 内可达，不需要自动收口
for (const key of ['tunnel']) {
  document.getElementById('autooff-' + key)?.addEventListener('change', async (e) => {
    try { await post('autooff', { key, minutes: Number(e.target.value) }); location.reload(); }
    catch (err) { alert(mpText("操作失败：", "Action failed: ") + err.message); }
  });
}
</script>
</body></html>`
}

export function errorPage(code, message, method) {
  // 代理错误只接受分类，不能把异常里的令牌或地址带到手机。固定 GET / 避免刷新重复提交。
  if (String(code) === '502' || String(code) === '503') {
    const auth = message === 'auth'
    const retry = method === 'GET'
    const title = auth ? bilingual("DSH 认证失败", "DSH authentication failed") : bilingual("无法连接电脑上的 DSH", "Cannot reach DSH on your computer")
    const hint = auth
      ? bilingual("插件未能登录 DSH。请检查版本兼容性，更新后重启 DSH。", "The plugin could not sign in. Check version compatibility and restart DSH after updating.")
      : bilingual("请确认电脑上的 DSH 已启动，界面加载完成后重试。", "Start DSH on your computer and wait for it to load before trying again.")
    return `${HEAD(`DSH My Phone · ${code}`, `<style>.mp-en{display:block;font-size:.9em;margin-top:4px}</style>`)}
<h1>${title}</h1>
<p class="sub">DSH My Phone · ${code}</p>
<p>${hint}</p>
${retry ? '' : `<p class="warn">${bilingual("请先确认上次操作是否已生效，避免重复提交。", "Check whether the previous action succeeded to avoid submitting twice.")}</p>`}
<a href="/" lang="en" rel="noreferrer" style="display:block;text-align:center;padding:10px">${retry ? 'Retry connection' : 'Back to home'}</a>
<a href="/" rel="noreferrer" style="display:block;text-align:center;border-radius:12px;padding:12px;background:var(--accent);color:#fff;text-decoration:none;font-weight:600">${retry ? '重试连接' : '返回首页'}</a>
</body></html>`
  }
  const help =
    code === '500'
        ? `<div class="card" style="margin-top:16px">
    <h2 style="margin-top:0">${bilingual("怎么办", "What to do")}</h2>
    <ol style="margin:0;padding-left:20px;line-height:1.9">
      <li>${bilingual("在电脑上换一个二维码，重新扫码。", "Create a new code on your computer and scan again.")}</li>
      <li>${bilingual("仍有问题，请查看 DSH 数据目录中的 ", "If the problem persists, check this log in the DSH data directory: ")}<code>.dsh-my-phone/error.log</code>。</li>
    </ol>
  </div>`
        : ''
  return `${HEAD(`DSH My Phone · ${code}`)}
<h1>${code}</h1>
<div class="danger"><strong>⚠ ${esc(message)}</strong></div>
${help}
<p class="foot">DSH My Phone</p>
</body></html>`
}

function timeAgo(ts) {
  const d = (Date.now() - ts) / 1000
  if (d < 60) return '刚刚'
  if (d < 3600) return `${Math.floor(d / 60)} 分钟前`
  if (d < 86400) return `${Math.floor(d / 3600)} 小时前`
  return `${Math.floor(d / 86400)} 天前`
}
