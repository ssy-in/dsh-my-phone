/**
 * DSH My Phone —— 悬浮球 + 弹窗（纯 DOM）
 *
 * 为什么单独成文件：宿主每次重渲染都会换掉插槽子树，React portal 的容器也会被顺带摘走，
 * 表现就是「球闪一下、然后只剩一个兜底小球」。dsh-whale-widget 在同一台机器上证明了另一条路：
 * 由宿主 index 注入一段内联脚本，脚本自己建 `<script src="/__myphone/widget.js">`，
 * 球和面板全由这段纯 DOM 代码自己维护 —— 不经过插槽、不经过 React，宿主换 DOM 也换不掉它。
 *
 * v1.7.0 起：React 那份（client.js）已整个删除 —— 球和面板就是这里一份，没有后备、没有并存。
 */
;(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  if (window.__dshMyPhoneWidget) return
  window.__dshMyPhoneWidget = true

  // v1.8.57：长期凭据落地（`#_k=…`）。
  //
  // v1.7 删掉 React 那份前端时，这段「把钥匙存进 localStorage、再从地址栏抹掉」
  // 的逻辑跟着一起没了，只剩 pages.js 在读 localStorage。后果：
  // 配对成功 → 带着 #_k= 回到首页 → 钥匙从来没被存下 → 浏览器一清 cookie（
  // 或免费隧道换了域名），手机就退回「未登录」，只能重扫二维码。
  // 这就是「同一浏览器登录变成好几个设备、还没有登录状态」的一半原因。
  var PASS_KEY = 'dsh-my-phone.pass'
  var language = 'zh'
  var localeKey = 'dsh-my-phone.locale'
  try {
    if (window.localStorage.getItem(localeKey) === 'en') language = 'en'
  } catch (_) { /* Storage is optional. */ }
  function bi(zh, en) {
    return language === 'en' ? en : zh
  }
  ;(function capturePassKey() {
    try {
      var loc = window.location
      if (!loc && typeof location !== 'undefined') loc = location
      if (!loc) return
      var raw = String(loc.hash || '').replace(/^#/, '')
      if (raw.indexOf('_k=') < 0) return
      var hp = new URLSearchParams(raw)
      var incoming = String(hp.get('_k') || '')
      if (!incoming) return
      try {
        window.localStorage && window.localStorage.setItem(PASS_KEY, incoming)
      } catch (e) {
        /* 隐私模式下 localStorage 直接抛错，当成没存 */
      }
      hp.delete('_k')
      var rest = hp.toString()
      var path = String(loc.pathname || '')
      // 拿不到 pathname（老测试桩只给了 href）就别动地址栏
      if (!path) return
      var clean = path + String(loc.search || '') + (rest ? '#' + rest : '')
      if (window.history && window.history.replaceState) window.history.replaceState(null, '', clean)
    } catch (e) {
      /* 取不到地址栏就只是少存一把钥匙，不能因此让球起不来 */
    }
  })()

  // 尺寸：跟旧版 React 球一致（宽 135、按紧裁图标比例 512×459 得高约 121）
  // v1.6.1 临时开关：true = 用纯 DOM 球与纯 DOM 弹窗（v1.5.0 那套）；
  // v1.8.32：手机端球缩小 40%（用户：「手机端logo小40%」）。
  // 判定放在最前面，TILE 一改，位置锚点 / 拖拽边界 / 贴边旋转都会跟着走。
  // v1.8.63：微信 XWEB / 国产浏览器在「微信模拟器」里 UA 常常不带 Android/iPhone，
    // 只认通用手机词会让返回键接管、悬浮球让位这些只管手机的逻辑整段失效
    // （用户报「之前都行怎么又不行」）。这里补上各家内核标记，宁可多接管。
    var IS_MOBILE = (function () {
    try {
      if (
        /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|MicroMessenger|XWEB|MQQBrowser|MiuiBrowser|QQBrowser/i.test(
          String(navigator.userAgent || '')
        )
      )
        return true
      if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return true
    } catch (e) {
      /* 取不到就当桌面 */
    }
    return false
  })()
  var TILE = IS_MOBILE ? 73 : 121
  // v2.0.2：手机补丁层（src/mobile.css）里的选择器全部挂在 html.dmp-mobile 下，
  // 这样「把桌面窗口拉窄到 767 以下」也不会被套上手机样式 —— 用户要求手机端
  // 的操作不要影响桌面端。标记只在手机形态下加。
  try {
    if (IS_MOBILE) document.documentElement.classList.add('dmp-mobile')
  } catch (e) {
    /* 加不上就当桌面，补丁层不生效而已 */
  }
  var RATIO = 459 / 512
  var W = TILE
  var H = Math.round(TILE * RATIO)
  var KEY = 'dsh-my-phone.widget.v2'
  var ICON = '/__myphone/icon-fab.png?v=3'
  var API = '/__myphone/panel'
  var ROT = { bottom: 0, right: -90, top: 180, left: 90 }
  // 默认位置（用户指定）：右上角、往下让出一个图标的高度，右侧吸住。
  // 用视口比例存，所以窗口缩放后还是那个相对位置。
  function defaultAnchor() {
    return {
      xp: 1 - W / 2 / Math.max(1, vw()),
      yp: (H * 1.5) / Math.max(1, vh()),
      edge: 'right',
    }
  }

  var state = null
  // v1.8.32：面板重画钩子。顶层函数（如 soundRows）不能直接引用 createPanel() 内的 render()，
  // 由 createPanel() 在初始化时把 _requestRender 指过去。
  var _requestRender = function () {}
  function requestRender() {
    try {
      _requestRender()
    } catch (e) {
      /* 面板还没建起来就忽略 */
    }
  }
  var data = null
  // v1.8.54：SSE 长连接本体与重连状态
  var stream = null
  var streamRetry = 0
  var streamTimer = null
  var hiddenTick = 0
  var remote = null // 手机上拿到的是只读快照（/__myphone/state）
  var phoneOffline = typeof navigator !== 'undefined' && navigator.onLine === false
  var phoneChecking = false
  var phoneUnreachable = false
  function connectionText() {
    if (phoneOffline) return bi('已离线 · 请检查手机网络', 'Offline · Check your network')
    if (phoneChecking) return bi('正在确认连接…', 'Checking connection…')
    if (phoneUnreachable) return bi('暂时无法连接 · 自动重试中', 'Unreachable · Retrying')
    return bi('已连接电脑', 'Connected to your computer')
  }
  if (window.addEventListener) window.addEventListener('offline', function () {
    phoneOffline = true
    if (remote) requestRender()
  })
  if (window.addEventListener) window.addEventListener('online', function () {
    phoneOffline = false
    if (!remoteMode || !remote) return
    phoneChecking = true
    requestRender()
    loadRemote()
  })
  // Keep visual preferences separate from the drag anchor and host styles.
  var ballKey = 'dsh-my-phone.ball.v1'
  var ballPrefs = { size: 100, opacity: 100, edge: true }
  function ballValue(value, min) {
    return Number.isFinite(value) ? Math.min(100, Math.max(min, Math.round(value))) : 100
  }
  try {
    var savedBall = JSON.parse(window.localStorage.getItem(ballKey) || '{}')
    ballPrefs.size = ballValue(savedBall.size, 70)
    ballPrefs.opacity = ballValue(savedBall.opacity, 40)
    ballPrefs.edge = savedBall.edge !== false
  } catch (_) { /* optional storage */ }
  function paintBallPrefs() {
    if (!el || !remote || !state) return
    el.style.scale = ballPrefs.size === 100 ? '' : String(ballPrefs.size / 100)
    el.style.filter = ballPrefs.opacity === 100 ? '' : 'opacity(' + ballPrefs.opacity + '%)'
    var side = state.edge
    var shift = side === 'left' ? '-40% 0' : side === 'right' ? '40% 0' : side === 'top' ? '0 -40%' : '0 40%'
    el.style.translate = ballPrefs.edge && !dragging ? shift : ''
  }
  function saveBallPrefs() {
    paintBallPrefs()
    try { window.localStorage.setItem(ballKey, JSON.stringify(ballPrefs)) } catch (_) {}
  }
  function previewTone() {
    unlockAudio()
    var audio = window.__dshMyPhoneAudio
    if (audio && typeof audio.short === 'function') audio.short()
    else showToast(bi('音效暂不可用', 'Audio unavailable'))
  }
  function ballSettings() {
    function slider(key, name, min, cls) {
      var value = h('span', { text: ballPrefs[key] + '%' })
      var input = h('input', { class: cls, type: 'range', min: String(min), max: '100', step: '5', value: String(ballPrefs[key]), 'aria-label': name, style: 'flex:1;min-width:0;accent-color:#0b8493' })
      input.addEventListener('input', function () {
        ballPrefs[key] = ballValue(Number(input.value), min)
        value.textContent = ballPrefs[key] + '%'
        saveBallPrefs()
      })
      return h('label', { style: 'display:flex;align-items:center;gap:10px;min-height:44px' }, [h('span',{text:name}),input,value])
    }
    var edge = h('button', { type: 'button', class: 'dmp-ball-edge', style: 'min-height:44px', onclick: function () {
      ballPrefs.edge = !ballPrefs.edge
      saveBallPrefs()
      updateEdge()
    } })
    function updateEdge() {
      edge.textContent = bi('贴边半隐藏', 'Tuck away') + ' · ' + (ballPrefs.edge ? bi('开','On') : bi('关','Off'))
      edge.setAttribute('aria-pressed', String(ballPrefs.edge))
      edge.className = 'dmp-ball-edge pill ' + (ballPrefs.edge ? 'on' : 'off')
    }
    updateEdge()
    return h('div', { class: 'dmp-ball-settings' }, [
      h('h4',{text:bi('悬浮球','Floating button')}),
      slider('size',bi('大小','Size'),70,'dmp-ball-size'),
      slider('opacity',bi('不透明度','Opacity'),40,'dmp-ball-opacity'),
      h('div',{style:'display:flex;gap:8px;flex-wrap:wrap'},[edge,h('button',{class:'dmp-ball-reset ghost',type:'button',style:'min-height:44px',text:bi('恢复默认','Reset appearance'),onclick:function(){
        ballPrefs = { size: 100, opacity: 100, edge: true }
        saveBallPrefs()
        var box = edge.parentNode.parentNode
        var sliders = box.querySelectorAll('.dmp-ball-size, .dmp-ball-opacity')
        for (var i=0;i<sliders.length;i++) { sliders[i].value='100'; sliders[i].parentNode.children[2].textContent='100%' }
        updateEdge()
      }})])
    ])
  }
  var remoteMode = false // v1.8.27：确认这端只能走只读快照，别再每轮先撞一次 404
  var remoteSince = 0 // 进入只读模式的时刻（用来每分钟回探一次管理口）
  var el = null
  var dot = null
  var bubble = null
  var dragging = null
  var suppressClick = false
  var hoverTimer = 0
  var bubbleTimer = 0
  var panel = null
  // v1.8.19：这三个量以前只读不写声明 —— showBubble 一开跑就 `bubbleSig is not defined`，
  // 被调用方的 try/catch 吞掉，表现就是「气泡从来不弹、鼠标放上去也不弹」。
  var bubbleIsMessage = false
  var bubbleSig = ''
  var bubbleSide = 'left'
  var bubbleTail = null
  var bubbleSticky = false
  // v1.8.22 气泡队列：用户要求「所有消息都弹窗和音效」，而气泡一次只能显示一张，
  // 所以新消息先入队，pumpBubble() 一张一张放，两条之间至少隔 BUBBLE_GAP 毫秒。
  // 去重（v1.8.25 改）：一个 key 只要**还挂在候选列表里**就永远不再播。
  // 原来按「45 秒后忘掉」来做，可消息本身还留在列表里（human 保留最近 40 条），
  // 时间一到它就被当成新消息再弹一遍 —— 这就是「隔一会儿又弹之前弹过的气泡」。
  var bubbleQueue = []
  var bubbleBusy = false
  var bubblePumpTimer = 0
// 释放 bubbleBusy 的定时器单独一个变量：原来它和 bubblePumpTimer 共用，
// pumpBubble() 一开始的 clearTimeout 会把「释放」也清掉 → busy 永远为 true，队列卡死。
var bubbleBusyTimer = 0
  var BUBBLE_GAP = 1400
  var playedKeys = {}
  var bubbleSeeded = false
  // v1.8.21：消息卡的 NEW 标记。记住「上一次打开高级页的时间」，比它新的卡片才带 NEW。
  // 存在 localStorage 里，刷新页面也不会重现已读的 NEW。
  var FEED_SEEN_KEY = 'dsh-my-phone.feedSeen.v1'
  var feedSeen = 0
  try {
    var _seen = window.localStorage && window.localStorage.getItem(FEED_SEEN_KEY)
    if (_seen) feedSeen = Number(_seen) || 0
  } catch (e) {
    /* 存储坏了就当没读过 */
  }
  function markFeedSeen() {
    feedSeen = Date.now()
    try {
      window.localStorage && window.localStorage.setItem(FEED_SEEN_KEY, String(feedSeen))
    } catch (e) {
      /* 存不了就只在本次会话生效 */
    }
    // 告诉服务端「这些通知已读」，红点随之清零
    // v1.8.29：手机上 post('read') 走的是 /__myphone/panel/read —— 那头只认回环地址，
    // 手机必然 404，所以「NEW 和红点」在手机上永远消不掉。远端模式改走公网口的 /__myphone/ack。
    if (remoteMode) {
      try {
        fetch('/__myphone/ack', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-myphone-phone': '1' },
          credentials: 'same-origin',
          body: JSON.stringify({ read: true }),
        })
          .then(function (r) {
            return r && r.ok ? r.json() : null
          })
          .then(function (json) {
            if (json && remote) {
              remote.unread = Number(json.unread) || 0
              remote.pendingCount = Number(json.pendingCount) || 0
              paint()
              if (panel && panel.isOpen()) panel.render()
            }
          })
          .catch(function () {
            /* 标不上就先本地记着 */
          })
      } catch (e) {
        /* 忽略 */
      }
      return
    }
    post('read', {})
  }

  // ---------- 位置 ----------
  function load() {
    state = defaultAnchor()
    try {
      var raw = window.localStorage && window.localStorage.getItem(KEY)
      if (!raw) return
      var p = JSON.parse(raw)
      if (p && isFinite(p.xp) && isFinite(p.yp)) {
        state = { xp: Number(p.xp), yp: Number(p.yp), edge: String(p.edge || DEFAULT.edge) }
      }
    } catch (e) {
      /* 存储坏了就用默认位 */
    }
  }

  function save() {
    try {
      window.localStorage && window.localStorage.setItem(KEY, JSON.stringify(state))
    } catch (e) {
      /* 存不了就只在本次会话生效 */
    }
  }

  function vw() {
    return window.innerWidth || document.documentElement.clientWidth || 1024
  }
  // v1.8.56：软键盘弹起时 window.innerHeight 不变（Android/Chromium 只缩 visualViewport），
  // 球会被算到键盘底下、按了没反应。优先用 visualViewport 的可用高度。
  function vh() {
    try {
      var vv = window.visualViewport
      if (vv && typeof vv.height === 'number' && vv.height > 0) return vv.height
    } catch (e) {
      /* 取不到就退回 window */
    }
    return window.innerHeight || document.documentElement.clientHeight || 768
  }
  // v1.8.57（第 2 条）：软键盘 / 浏览器工具栏伸缩只改 visualViewport，innerHeight 不动。
  // 把可用高度写进 :root，mobile.css 拿它算弹窗的最大高度 —— 否则键盘弹起时
  // 弹窗底部会有一截被键盘盖住，最后几行点不到。
  // v1.8.63：`#root` 该有多高 —— 键盘弹起时不跟着缩（否则宿主每帧重排 = 闪动），
  // 但转屏 / 进出全屏必须按新尺寸重算（否则 #root 比可视区高，输入框跑到可见区外）。
  // rootW 记的是上一次布局宽度，用来分辨「变高度」和「真的转屏了」。
  var rootH = 0
  var rootW = 0
  // 上一次算出来的「是不是横屏」。键鼠设备上它永不变，键盘弹起也只改高度不改这个布尔值，
  // 所以拿它当「真的转屏了」的判据比宽度阈值可靠（微信里宽度常常晚一拍才更新）。
  var rootLand = null
  function syncViewportVar() {
    try {
      var doc = document.documentElement
      if (!doc || !doc.style || !doc.style.setProperty) return
      var h = 0
      try {
        var vv = window.visualViewport
        if (vv && typeof vv.height === 'number' && vv.height > 0) h = Math.round(vv.height)
      } catch (e) {
        /* 老浏览器没有 visualViewport */
      }
      if (!h) h = Math.round(vh())
      doc.style.setProperty('--dmp-vv-h', h + 'px')
      // v1.8.63：`#root` 的高度不能跟着 visualViewport 每帧走 —— 键盘弹出动画里
      // dvh / vv 高度会连变几十帧，宿主整个 React 布局跟着重排，看起来就是「闪一下、卡一下」。
      // 但也不能「只增不减」：转屏 / 进出全屏时布局高度是真的变了，
      // 记住旧的大值会让 #root 比可视区高，输入框跑到可见区外（用户：全屏恢复竖屏后输入框不见了）。
      // 判据用 innerWidth —— 键盘弹出只改高度、不改宽度；转屏和进出全屏一定会改宽度。
      // v1.8.63 续：微信里恢复竖屏时宽度可能「晚一拍」才变，所以再加一条「横竖朝向翻转」判据：
      // 只要 (宽 > 高) 这个布尔值变了，就算真的转屏了，立刻按新尺寸重算。
      var lay = Math.round(Number(window.innerHeight) || 0)
      var wid = Math.round(Number(window.innerWidth) || 0)
      var allowed = wid > 0 && lay > 0
      var land = allowed ? wid > lay : rootLand
      var turned = allowed && (rootLand === null || land !== rootLand)
      var rotated = wid > 0 && (rootW === 0 || Math.abs(wid - rootW) > 60)
      if (allowed && (turned || rotated || lay > rootH)) {
        rootW = wid
        rootH = lay
        rootLand = land
        doc.style.setProperty('--dmp-root-h', rootH + 'px')
      }
    } catch (e) {
      /* 写不进去就算了，CSS 里还有 100dvh 兜底 */
    }
  }

  // ---------- v1.8.57：返回键误触保护（第 8 条 + 第 4 条） ----------
  // 手机上「返回」是最高频的误触：主屏上什么都没有时按一下，整页就没了。
  // 规则：进页面先压一条哨兵历史条目；之后
  //   · 管理面板开着   → 第一下关面板（第 4 条）
  //   · 宿主抽屉开着   → 第一下关抽屉（左右都算）
  //   · 全都关着       → 第一下弹 2.5 秒 toast，3 秒内再按才真的离开（第 8 条）
  var BACK_WARN_MS = 3000
  var backWarnAt = 0
  var backArmed = false
  // 「已经装过监听」用单独的标志：backArmed 只是「历史里有一条哨兵」，
  // 面板自己压过哨兵也会把它置 true，不能拿它判断要不要装监听。
  var backInstalled = false
  // '' = 没有预期；'own' = 我们自己 pop 掉的（手工关面板），别再当成一次「返回」
  var backExpect = ''
  var closingFromBack = false
  var toastEl = null
  var toastTimer = 0

  function histReady() {
    try {
      return !!(window.history && window.history.pushState && document.addEventListener)
    } catch (e) {
      return false
    }
  }

  function pushSentinel() {
    if (!histReady()) return
    try {
      window.history.pushState({ dmpGuard: 1 }, '')
      backArmed = true
    } catch (e) {
      /* 压不进去就退化成「不接管」 */
    }
  }

  // 面板自己压的那条历史（关面板时手工弹掉，否则历史会越堆越长）
  function popOwnEntry() {
    if (!histReady()) return
    backExpect = 'own'
    try {
      window.history.back()
    } catch (e) {
      backExpect = ''
    }
  }

  function showToast(text, ms) {
    if (!text) return
    var hold = Number(ms || 2400)
    if (!hold || hold < 600) hold = 2400
    try {
      if (!toastEl || !document.contains(toastEl)) {
        toastEl = h('div', { class: 'dmp-toast' })
        document.documentElement.appendChild(toastEl)
      }
      toastEl.textContent = text
      toastEl.style.display = 'block'
      toastEl.style.opacity = '1'
      clearTimeout(toastTimer)
      toastTimer = setTimeout(function () {
        try {
          toastEl.style.opacity = '0'
          toastTimer = setTimeout(function () {
            try {
              toastEl.style.display = 'none'
            } catch (e) {
              /* 忽略 */
            }
          }, 220)
        } catch (e) {
          /* 忽略 */
        }
      }, hold)
    } catch (e) {
      /* toast 弹不出来不影响返回键逻辑 */
    }
  }

  // 宿主自己的抽屉（左侧导航 / 右侧面板）都是 React 状态，改不了；
  // 但它们各自的收起按钮就长在抽屉里，替用户点一下即可（第 7 条的收尾动作）。
  function closeHostDrawer() {
    try {
      var left = findEl(isLeftDrawer)
      if (left) {
        var t = walkEls(left, function (n) { return attrOf(n, 'data-sidebar-toggle') !== null })
        if (t && t.click) {
          t.click()
          return true
        }
      }
      var right = findEl(isRightDrawer)
      if (right) {
        var rt = walkEls(right, function (n) { return attrOf(n, 'data-sidebar-right-toggle') !== null })
        if (rt && rt.click) {
          rt.click()
          return true
        }
      }
      // 注意：不要再「兜底点一下 data-sidebar-toggle」—— 那个按钮在抽屉收起时也在，
      // 点它等于把抽屉打开（用户按返回反而弹出侧栏）。找不到展开态就什么都不做。
    } catch (e) {
      /* 宿主改版就把这一段当成没有 */
    }
    return false
  }

  var leavingPage = false
  var leaveTimer = 0
  function resetExit() {
    clearTimeout(leaveTimer)
    leavingPage = false
    backWarnAt = 0
    if (toastEl) toastEl.style.display = 'none'
  }
  function leaveMobilePage() {
    resetExit()
    leavingPage = true
    // 容器可能静默拒绝关闭。不要定时再后退，否则会把人带回配对页。
    leaveTimer = setTimeout(function () {
      if (!leavingPage) return
      resetExit()
      pushSentinel()
      showToast(bi('请点浏览器的 × 关闭网页', 'Use the browser close button to exit'), 3500)
    }, 1500)
    try {
      var bridge = window.WeixinJSBridge
      if (bridge && typeof bridge.call === 'function') {
        bridge.call('closeWindow')
        return
      }
      if (window.wx && typeof window.wx.closeWindow === 'function') {
        window.wx.closeWindow()
        return
      }
      if (/MicroMessenger/i.test(navigator.userAgent || '')) return
      // 普通浏览器不能强制关闭用户打开的标签页，不猜测历史深度。
      window.history.back()
    } catch (_) { /* 留在当前页时由定时器提示手动关闭 */ }
  }
  function onBack() {
    // 普通浏览器仍停留在同一文档时，恢复保护，不再次递归后退。
    if (leavingPage) {
      resetExit()
      if (!(window.history.state && window.history.state.dmpGuard)) pushSentinel()
      return
    }
    // 我们自己 pop 掉的那一条（手工关面板）：只是把历史拨回原位，不算用户按了返回
    if (backExpect === 'own') {
      backExpect = ''
      return
    }
    // 1) 我们自己的面板开着：这一下只关面板
    if (panel && panel.isOpen && panel.isOpen()) {
      backWarnAt = 0
      closingFromBack = true
      try {
        panel.close()
      } finally {
        closingFromBack = false
      }
      return
    }
    // 2) 宿主抽屉开着：替他点收起，然后把哨兵重新压回去（否则下一按就直接走了）
    if (closeHostDrawer()) {
      backWarnAt = 0
      pushSentinel()
      return
    }
    // 3) 全都关着：第一次只提示，3 秒内再按才真的离开
    var now = Date.now()
    if (backWarnAt && now - backWarnAt < BACK_WARN_MS) {
      leaveMobilePage()
      return
    }
    backWarnAt = now
    pushSentinel()
    showToast(bi('再按一次返回就离开', 'Press Back again to leave'))
  }

  function setupBackGuard() {
    if (!histReady()) return
    if (backInstalled) return
    // 只有手机端接管：桌面浏览器的返回键本来就带「后退一步」的预期
    // （__dshMyPhoneForceMobile 是测试缝：Node 里没有 UA / matchMedia，判不出手机）
    if (!IS_MOBILE && !window.__dshMyPhoneForceMobile) return
    backInstalled = true
    backExpect = ''
    backWarnAt = 0
    pushSentinel()
    window.__dshMyPhoneBack = { arm: pushSentinel, fire: onBack }
    try {
      window.addEventListener('popstate', onBack)
      window.addEventListener('pagehide', resetExit)
      window.addEventListener('pageshow', function (event) {
        if (!event.persisted) return
        resetExit()
        if (!(window.history.state && window.history.state.dmpGuard)) pushSentinel()
      })
    } catch (e) {
      /* 忽略 */
    }
  }

  // 测试缝：Node 里判不出手机（没有 UA / matchMedia），这里给测试一个手动布防的口子
  window.__dshMyPhoneBackArm = function () {
    window.__dshMyPhoneForceMobile = true
    setupBackGuard()
  }

  // ---------- v1.8.57：抽屉跟手滑动关闭（第 6 / 7 条） ----------
  // 三种抽屉共用一套：底部管理面板（向下拖）、宿主左侧导航（向左拖）、
  // 宿主右侧面板（向右拖）。判定轴：横竖哪个先超过 8px 就定死，另一轴不抢。
  // 用「属性/类名判定」而不是选择器字符串：一来老浏览器上稳定，二来纯 DOM 测试里
  // 造出来的假节点不需要实现 matches()/closest()。
  var SWIPE_MIN = 72
  // 热区划出：只在「三个抽屉全关」时生效，且只认屏幕中间 70% 这一条。
  // 不做跟手 —— 原点在屏幕中间、抽屉在屏幕外，跟手会让手指和抽屉的位置对不上，
  // 所以一律「过阈值就直接动画展开」。
  var OPEN_MIN = 60
  // 热区的边缘留白：按像素下限走，不按百分比走。
  // 系统手势（安卓手势返回、iOS 边缘回退）的触发区是固定物理尺寸（约 20~40 CSS px），
  // 而百分比会随屏宽变：15% 在 844 宽的横屏上等于 126px 留白，热区被压得只剩中间 70%；
  // 5% 在 390 竖屏上只有 20px，又太靠里。所以统一取 max(40, 5%)：
  // 横屏 844 → 42px（刚好在系统手势区外），竖屏 390 → 被下限抬到 40px。
  var HOT_EDGE_MIN = 40
  var HOT_EDGE_RATIO = 0.05
  function hotEdge() {
    var w = vw()
    var byRatio = w * HOT_EDGE_RATIO
    return byRatio > HOT_EDGE_MIN ? byRatio : HOT_EDGE_MIN
  }
  // 起手点落在能横向滚动的容器里时不接管：代码块、宽表格、能左右平移的图片区
  // 本来就要吃横向手势，热区抢过来就变成「想横滑结果开了抽屉」。
  //
  // v1.8.58 修正：第一版只看 `scrollWidth > clientWidth`，结果在宿主聊天页上
  // 「热区整个失效」—— 宿主的消息列表是 `overflow-x: hidden`，任何一条消息里有
  // 长代码块 / 长 URL / 宽表格，那个列表的 scrollWidth 就永远大过 clientWidth，
  // 而它又是整页内容区的祖先，于是**页面里任何位置起手都被判成「在横滑容器里」**。
  // 只有 `overflow-x` 真是 auto/scroll/overlay 的容器才算数（hidden 是「裁掉」不是「能滑」）。
  function canHScroll(n) {
    try {
      var sw = Number(n.scrollWidth) || 0
      var cw = Number(n.clientWidth) || 0
      if (!(sw > cw + 8 && cw > 0)) return false
      var ox = ''
      if (window.getComputedStyle) {
        var cs = window.getComputedStyle(n)
        ox = String((cs && (cs.overflowX || cs.overflow)) || '').toLowerCase()
      }
      if (!ox) {
        try {
          ox = String((n.style && n.style.overflowX) || '').toLowerCase()
        } catch (e) {
          ox = ''
        }
      }
      return ox === 'auto' || ox === 'scroll' || ox === 'overlay'
    } catch (e) {
      return false
    }
  }
  // v1.8.62 性能：原来在 touchstart 里对整条祖先链逐个 getComputedStyle，
  // 长会话下按一下手指就要走几十次同步样式计算。改成「先看最上面几层」：
  // 真正需要横滑的容器（代码块 / 宽表格 / 可平移图片）几乎都在起手点附近 4 层内，
  // 超出 4 层再只做便宜的 scrollWidth 粗筛，命中才去读计算样式。
  function inHScroller(target) {
    var n = target
    var depth = 0
    while (n && n.nodeType === 1 && depth < 4) {
      if (canHScroll(n)) return true
      n = n.parentNode
      depth += 1
    }
    while (n && n.nodeType === 1) {
      try {
        if (Number(n.scrollWidth) > Number(n.clientWidth) + 8 && Number(n.clientWidth) > 0 && canHScroll(n)) return true
      } catch (e) {
        /* 忽略 */
      }
      n = n.parentNode
    }
    return false
  }
  // 构建工具给宿主的类名加了哈希前缀（如 mP3x-q_sidebarCol），只认结尾这一段
  function clsSuffix(n, suffix) {
    var c = ' ' + String((n && n.className) || '') + ' '
    return c.indexOf('_' + suffix + ' ') >= 0
  }
  // 竖屏的抽屉收起时是 `translate(-100%)`：宽度还是 280，但整块在屏幕左边之外。
  // 所以「开着」必须同时看宽度和左边界，只看宽度会把竖屏的收起态误判成开着
  // （后果就是热区永远失效、竖屏怎么划都没反应）。
  function colVisible(n) {
    try {
      var r = n.getBoundingClientRect ? n.getBoundingClientRect() : null
      if (!r || !r.width) return false
      return r.width > 120 && Number(r.left || 0) > -4
    } catch (e) {
      return false
    }
  }
  // 横屏（宽度 > 768）时宿主不把左栏当抽屉，它只是一个普通网格列：
  // 收起 = 56px 窄条、展开 = 280px。所以「开着」只能靠当前宽度 + 左边界判断。
  function findLeftCol() {
    var col = findEl(function (n) { return clsSuffix(n, 'sidebarCol') })
    return col && colVisible(col) ? col : null
  }
  // 「左侧栏开着没」= 竖屏的抽屉（role=dialog）或横屏的常驻列。
  // 竖屏：收起时整块滑出屏幕外 → 为假；横屏：它一直在 → 恒为真。
  // 热区开合只看当前状态，所以横屏下往右划不会再「开」已经开着的左栏。
  function leftOpenNow() {
    return !!findEl(isLeftDrawer) || !!findLeftCol()
  }
  // 手机形态判定（含测试缝）。桌面端没有 UA 标记时靠它区分。
  function mobileish() {
    return !!(IS_MOBILE || window.__dshMyPhoneForceMobile)
  }
  // v2.0.1：桌面端（宽屏）那片 280px 左栏是布局的一部分、一直"开着"，
  // 把它算成"有抽屉开着"会让悬浮球在桌面上永远隐身（用户报：重启后看不到球）。
  // 只有手机形态才把常驻左栏当抽屉；真抽屉（role=dialog）两端都算。
  function ballLeftCounts() {
    return !!findEl(isLeftDrawer) || (mobileish() && !!findLeftCol())
  }
  function toggleOf(kind) {
    var attr = kind === 'left' ? 'data-sidebar-toggle' : 'data-sidebar-right-toggle'
    // 收起态下宿主的抽屉容器往往没有 role/aria-modal（isLeftDrawer 认不出来），
    // 所以这里要用更松的定位：抽屉容器（data-shortcut-modal=sidebar）或横屏的左栏列。
    var host = null
    if (kind === 'left') {
      host =
        findEl(isLeftDrawer) ||
        findEl(function (n) { return attrOf(n, 'data-shortcut-modal') === 'sidebar' }) ||
        findEl(function (n) { return clsSuffix(n, 'sidebarCol') })
    } else {
      host = findEl(isRightDrawer) || findEl(function (n) { return attrOf(n, 'data-sidebar-right-panel') !== null })
    }
    var btn = host && walkEls(host, function (n) { return attrOf(n, attr) !== null })
    if (!btn) btn = findEl(function (n) { return attrOf(n, attr) !== null })
    return (btn && btn.click) ? btn : null
  }
  function clsHas(n, name) {
    var c = ' ' + String((n && n.className) || '') + ' '
    return c.indexOf(' ' + name + ' ') >= 0
  }
  // 真实的 getAttribute 缺属性时返回 null；测试用的假节点返回 undefined，
  // 统一成 null，否则「!== null」会把每个元素都判成「有这个属性」。
  function attrOf(n, k) {
    var v
    try {
      v = n && n.getAttribute ? n.getAttribute(k) : null
    } catch (e) {
      v = null
    }
    return v === undefined ? null : v
  }
  function eachUp(node, fn) {
    var n = node
    while (n && n.nodeType === 1) {
      if (fn(n)) return n
      n = n.parentNode
    }
    return null
  }
  // 左侧抽屉 = 宿主把侧栏当「模态抽屉」的状态：role=dialog + aria-modal=true。
  // 但宿主自己也有别的模态（确认框、命令面板）同样是这一对属性 —— 那些不该被拖走，
  // 所以再要求它「里面真有一个侧栏收起键」或者带 data-shortcut-modal=sidebar。
  function isLeftDrawer(n) {
    if (attrOf(n, 'role') !== 'dialog' || attrOf(n, 'aria-modal') !== 'true') return false
    if (attrOf(n, 'data-shortcut-modal') === 'sidebar') return true
    return !!walkEls(n, function (x) { return attrOf(x, 'data-sidebar-toggle') !== null })
  }
  function isRightDrawer(n) {
    return attrOf(n, 'data-sidebar-right-panel') !== null && attrOf(n, 'data-sidebar-right-open') !== null
  }
  function walkEls(root, fn) {
    if (!root) return null
    var kids = (root.children || [])
    for (var i = 0; i < kids.length; i += 1) {
      var k = kids[i]
      if (!k || k.nodeType !== 1) continue
      if (fn(k)) return k
      var hit = walkEls(k, fn)
      if (hit) return hit
    }
    return null
  }
  function findEl(pred) {
    return walkEls(document.body, pred) || walkEls(document.documentElement, pred)
  }

  // ---------- v1.8.59：宿主抽屉一律「滑动开关」，不做跟手 ----------
  // 规则（v1.8.60 统一版）：
  //   · 起手点在整块屏幕上（留 40px 边给系统手势），不要求落在抽屉身上；
  //   · 没有任何一扇开着 → 右划开左栏、左划开右面板；
  //   · 有一扇开着 → 只能把它划回去（左栏只吃左划、右面板只吃右划，反向无效）；
  //   · 左右同时开着 → 起手在谁的地盘上关谁，空白处（遮罩）先关右面板；
  //   · 我们自己的连接弹窗开着 → 算「有一扇开着」，此时别的都不许开，整屏手势归它。
  // 全程不做中途位移（跟手），只看方向够不够 60px，松手直接调宿主的开关。
  function setupSwipeDismiss() {
    if (!document.addEventListener) return
    if (window.__dshMyPhoneSwipe) return
    window.__dshMyPhoneSwipe = true
    var drag = null

    function clickToggle(kind) {
      var btn = toggleOf(kind)
      if (btn) btn.click()
    }
    // 横屏那片常驻左栏：宽 > 120 且没滑到屏幕外才算开着（56px 窄条 = 关着）
    function inLeftCol(target) {
      return !!eachUp(target, function (n) {
        return clsSuffix(n, 'sidebarCol') && colVisible(n)
      })
    }
    function inLeft(target) {
      return !!eachUp(target, isLeftDrawer) || inLeftCol(target)
    }
    function inRight(target) {
      return !!eachUp(target, isRightDrawer)
    }
    function sheetOpen() {
      return !!(panel && panel.isOpen && panel.isOpen())
    }
    function onGrip(target) {
      return !!eachUp(target, function (n) {
        return clsHas(n, 'dmp-head') || clsHas(n, 'dmp-tabs')
      })
    }

    // v1.8.62 性能：一次遍历同时判「左抽屉 / 右抽屉 / 横屏常驻左栏 / 起手在谁的地盘上」，
    // 原来按 subs 要跑 3~6 趟整树（findEl 每趟都从 body 开始，找不到再扫 documentElement）。
    function surveySide(target) {
      var out = { left: false, right: false, inLeft: false, inRight: false, leftDrawer: false, leftCol: false }
      eachUp(target, function (n) {
        if (isLeftDrawer(n)) out.leftDrawer = true
        if (isRightDrawer(n)) out.right = true
        if (clsSuffix(n, 'sidebarCol') && colVisible(n)) out.leftCol = true
        if (clsSuffix(n, 'sidebarCol')) out.inLeft = true
        if (attrOf(n, 'data-sidebar-right-panel') !== null) out.inRight = true
        return false
      })
      if (!out.leftCol) {
        var col = findLeftCol()
        if (col && colVisible(col)) out.leftCol = true
      }
      if (!out.right) {
        var rp = findEl(isRightDrawer)
        if (rp) out.right = true
      }
      out.left = out.leftDrawer || out.leftCol
      return out
    }

    function begin(target, x, y) {
      if (drag || !target) return
      // v2.0.2：桌面端一概不接管手势（手机端的操作不该改桌面端的手感）。
      // 我们自己的底部弹窗只在手机上才是「贴底抽屉」，桌面上它是居中卡片，
      // 下拉关闭没有意义，所以 sheet 也一并锁在手机形态里。
      if (!mobileish()) return
      // 我们自己的弹窗：只有标题条 / 页签条是把手，其他位置留给自己滚动
      if (sheetOpen()) {
        var card = onGrip(target) && eachUp(target, function (n) { return clsHas(n, 'dmp-card') })
        drag = {
          kind: card ? 'sheet' : 'blocked',
          el: card || null,
          x0: x,
          y0: y,
          axis: '',
          dx: 0,
          dy: 0,
        }
        return
      }
      // 起手点在能横向滚动的容器里（代码块 / 宽表格）不接管
      if (inHScroller(target)) return
      // 边缘 40px（或 5% 屏宽）留给系统手势，只有「关」的时候不分边缘
      var w = vw()
      var edge = hotEdge()
      var atEdge = x <= edge || x >= w - edge
      // 当前开着哪扇（一次遍历）
      var side = surveySide(target)
      // 顺便把球的显隐藏掉 —— 跟手势用同一份判断，不再另跑一遍
      // （桌面端常驻左栏不算「抽屉开着」，否则球会一直隐身）
      syncBallHiddenBy(side.leftDrawer || (!mobileish() ? false : side.leftCol), side.right)
      var kind = null
      if (side.left && side.right) {
        // 两边都开着：谁的地盘关谁，空白（遮罩）处先关右面板（它盖在最上层）
        kind = side.inLeft && !side.inRight ? 'left' : 'right'
        if (side.inLeft && side.inRight) kind = 'right'
      } else if (side.left) {
        kind = 'left'
      } else if (side.right) {
        kind = 'right'
      } else {
        // v1.8.64：边缘起手也要接管 —— 原来这里是 `if (atEdge) return`，等于把整条边缘
        // 留给浏览器自己的「历史后退」手势，QQ 浏览器 / 夸克一左滑就退回上一页（用户报的正是这个）。
        // 但边缘**不负责开抽屉**（用户明确要留 40px 给系统手势，留着）。
        // 所以单独给一个 kind='guard'：只吞手势、不点开关。
        if (atEdge) {
          kind = 'guard'
        } else {
          kind = 'hot'
          // 全关时才查横滑容器：这时「横向占优」还没确定，交给 step() 定轴后再查更省
        }
      }
      drag = { kind: kind, el: null, x0: x, y0: y, axis: '', dx: 0, dy: 0 }
    }

    function step(ev, x, y) {
      if (!drag || drag.kind === 'blocked') return
      var dx = x - drag.x0
      var dy = y - drag.y0
      drag.dx = dx
      drag.dy = dy
      if (!drag.axis) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
        if (drag.kind === 'sheet') {
          if (Math.abs(dy) < Math.abs(dx)) {
            drag = null
            return
          }
          drag.axis = 'y'
        } else {
          // 从内容区起手误触成本高，要求横向 1.6 倍占优才接管
          var need = drag.kind === 'hot' ? 1.6 : 1
          if (Math.abs(dx) < Math.abs(dy) * need) {
            drag = null
            return
          }
          drag.axis = 'x'
        }
      }
      // 轴锁定之后才拦默认行为：早点拦会连正常滚动一起吃掉
      if (typeof window.__dshMyPhoneStrictMove === 'function') window.__dshMyPhoneStrictMove()
      if (ev && ev.cancelable && ev.preventDefault) {
        try {
          ev.preventDefault()
        } catch (e) {
          /* 忽略 */
        }
      }
      if (drag.kind !== 'sheet') return
      // 弹窗跟手：往下拖才动，往上拖不动（它已经贴底了）
      try {
        drag.el.style.transition = 'none'
        drag.el.style.transform = 'translateY(' + Math.min(dy > 0 ? dy : 0, 400) + 'px)'
      } catch (e) {
        /* 忽略 */
      }
    }

    function stop() {
      var d = drag
      drag = null
      if (typeof window.__dshMyPhoneRelaxMove === 'function') window.__dshMyPhoneRelaxMove()
      // 滑动开关抽屉后立刻同步球的显隐（不等下一轮轮询）
      if (typeof window.__dshMyPhoneSyncBallHidden === 'function') {
        setTimeout(function () {
          window.__dshMyPhoneSyncBallHidden()
        }, 60)
      }
      if (!d || d.kind === 'blocked') return
      if (d.kind === 'sheet') {
        var el = d.el
        var down = d.axis === 'y' && d.dy > SWIPE_MIN
        // 先挂过渡再清位移，浏览器自己滑回原位；松手那一刻不留下「弹回」的一帧
        try {
          el.style.transition = 'transform .18s ease'
          el.style.transform = ''
        } catch (e) {
          /* 忽略 */
        }
        setTimeout(function () {
          try {
            el.style.transition = ''
          } catch (e) {
            /* 忽略 */
          }
        }, 220)
        if (down && panel && panel.close) panel.close()
        return
      }
      if (d.axis !== 'x') return
      var toLeft = d.dx <= -OPEN_MIN
      var toRight = d.dx >= OPEN_MIN
      if (!toLeft && !toRight) return
      if (d.kind === 'left') {
        // 左栏开着：只吃左划
        if (toLeft) clickToggle('left')
        return
      }
      if (d.kind === 'right') {
        // 右面板开着：只吃右划
        if (toRight) clickToggle('right')
        return
      }
      // v1.8.64：贴边起手只吞手势、不开抽屉（那 40px 是留给系统手势的）
      if (d.kind === 'guard') return
      // 全关：右划开左栏、左划开右面板
      clickToggle(toRight ? 'left' : 'right')
    }

    // ---- 鼠标 / 触控笔（触屏走下面那套 touch 事件，避免同一次手势被处理两遍）----
    var viaTouch = false
    function onDown(ev) {
      if (ev && ev.pointerType === 'touch') return
      if (!ev || !ev.target) return
      viaTouch = false
      begin(ev.target, Number(ev.clientX || 0), Number(ev.clientY || 0))
    }
    function onMove(ev) {
      if (viaTouch) return
      step(ev, Number(ev.clientX || 0), Number(ev.clientY || 0))
    }
    function onUp() {
      if (viaTouch) return
      stop()
    }

    // ---- 触屏 ----
    function firstTouch(ev) {
      var t = ev && ((ev.touches && ev.touches[0]) || (ev.changedTouches && ev.changedTouches[0]))
      if (!t || !ev.target) return null
      return { t: t, target: ev.target }
    }
    function onTouchStart(ev) {
      var p = firstTouch(ev)
      if (!p || drag) return
      // 双指（缩放图片 / 双指滚动）一律不接管
      if (ev.touches && Number(ev.touches.length) > 1) return
      viaTouch = true
      begin(p.target, Number(p.t.clientX || 0), Number(p.t.clientY || 0))
    }
    function onTouchMove(ev) {
      if (ev.touches && Number(ev.touches.length) > 1) {
        // 中途变成双指就放弃这一次，别让弹窗停在半开
        if (drag && drag.el && drag.el.style) {
          try {
            drag.el.style.transition = ''
            drag.el.style.transform = ''
          } catch (e) {
            /* 忽略 */
          }
        }
        drag = null
        return
      }
      var p = firstTouch(ev)
      if (!p) return
      step(ev, Number(p.t.clientX || 0), Number(p.t.clientY || 0))
    }
    function onTouchEnd() {
      if (!viaTouch) return
      stop()
      viaTouch = false
    }

    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('pointermove', onMove, true)
    document.addEventListener('pointerup', onUp, true)
    document.addEventListener('pointercancel', onUp, true)
    // v1.8.62 性能：touchmove 长期挂 passive:false 会让浏览器不敢走异步滚动的快路径
    // （平时打字、滚动都被这个文档级捕获监听拖慢）。改成默认 passive，只有确定要接管
    // （轴锁成横向 / 拖弹窗）时，到 step() 里把旧监听摘掉、以 passive:false 重挂一次。
    var strictMove = false
    function wantStrictMove() {
      if (strictMove) return
      strictMove = true
      try {
        document.removeEventListener('touchmove', onTouchMove, { capture: true })
      } catch (e) {
        document.removeEventListener('touchmove', onTouchMove, true)
      }
      try {
        document.addEventListener('touchmove', onTouchMove, { capture: true, passive: false })
      } catch (e) {
        document.addEventListener('touchmove', onTouchMove, true)
      }
    }
    function relaxMove() {
      if (!strictMove) return
      strictMove = false
      try {
        document.removeEventListener('touchmove', onTouchMove, { capture: true })
      } catch (e) {
        document.removeEventListener('touchmove', onTouchMove, true)
      }
      try {
        document.addEventListener('touchmove', onTouchMove, { capture: true, passive: true })
      } catch (e) {
        document.addEventListener('touchmove', onTouchMove, true)
      }
    }
    try {
      document.addEventListener('touchstart', onTouchStart, { capture: true, passive: true })
      document.addEventListener('touchmove', onTouchMove, { capture: true, passive: true })
      document.addEventListener('touchend', onTouchEnd, { capture: true, passive: true })
      document.addEventListener('touchcancel', onTouchEnd, { capture: true, passive: true })
    } catch (e) {
      document.addEventListener('touchstart', onTouchStart, true)
      document.addEventListener('touchmove', onTouchMove, true)
      document.addEventListener('touchend', onTouchEnd, true)
      document.addEventListener('touchcancel', onTouchEnd, true)
    }
    window.__dshMyPhoneStrictMove = wantStrictMove
    window.__dshMyPhoneRelaxMove = relaxMove

    // v1.8.62：抽屉只能由宿主的按钮打开，我们看不到 React 状态，
    // 所以在「点完之后」查两次（宿主过渡 0.3s，太早读到的还是旧宽度）。
    var bhT1 = null
    var bhT2 = null
    function bhAfterClick() {
      if (typeof window.__dshMyPhoneSyncBallHidden !== 'function') return
      clearTimeout(bhT1)
      clearTimeout(bhT2)
      bhT1 = setTimeout(function () {
        window.__dshMyPhoneSyncBallHidden()
      }, 80)
      bhT2 = setTimeout(function () {
        window.__dshMyPhoneSyncBallHidden()
      }, 340)
    }
    try {
      document.addEventListener('click', bhAfterClick, { capture: true, passive: true })
    } catch (e) {
      document.addEventListener('click', bhAfterClick, true)
    }
    window.__dshMyPhoneSyncBallHiddenNow = bhAfterClick
  }

  // v1.8.62：左右抽屉一开就把球让开 —— 它悬在最上层，正好盖住抽屉里的按钮。
  // 判据跟手势那套完全一致（竖屏看抽屉、横屏看那片 280px 常驻左栏、右边看右面板），
  // 所以横屏也一样生效。抽屉由宿主自己的按钮打开，我们只能靠轮询时顺手检查。
  var ballHidden = false
  function applyBallHidden(hide) {
    if (!el) return
    if (hide === ballHidden) return
    ballHidden = hide
    try {
      if (hide) {
        el.style.opacity = '0'
        el.style.pointerEvents = 'none'
        el.classList.add('dmp-w-away')
        if (bubble) hideBubble()
      } else {
        // 回来时不能一律清成 ''：revealBall 手里的「已淡入」状态要接住，
        // 否则球在第一帧之后又被写回透明（用户：球该在的时候不在了）。
        el.style.opacity = revealed ? '1' : ''
        el.style.pointerEvents = ''
        el.classList.remove('dmp-w-away')
      }
    } catch (e) {
      /* 忽略 */
    }
  }
  // 手势那边已经算过「哪扇开着」了，直接复用它的结论（用户要的就是这条）：
  // 每次按下手指顺便把球藏起来，不用等 6 秒轮询。
  // v2.0.2：「抽屉开着就让开」纯属手机上的手感问题（手指挡球），桌面端一概不动 ——
  // 用户要求手机端的操作不要影响桌面端。
  function syncBallHiddenBy(leftOn, rightOn) {
    applyBallHidden(mobileish() ? !!(leftOn || rightOn || (panel && panel.isOpen && panel.isOpen())) : false)
  }
  function syncBallHidden() {
    if (!el) return
    var hide = false
    try {
      hide = mobileish()
        ? ballLeftCounts() || !!findEl(isRightDrawer) || (panel && panel.isOpen && panel.isOpen())
        : false
    } catch (e) {
      hide = false
    }
    applyBallHidden(hide)
  }
  window.__dshMyPhoneSyncBallHidden = syncBallHidden
  window.__dshMyPhoneSyncBallHiddenBy = syncBallHiddenBy

  function clamp01(n) {
    return Math.min(1, Math.max(0, n))
  }
  // 位置语义：球心占窗口宽高的比例（缩放窗口后位置按比例保持，不会跑出屏幕）
  function applyPos() {
    if (!el) return
    var x = clamp01(state.xp) * vw() - W / 2
    var y = clamp01(state.yp) * vh() - H / 2
    x = Math.min(Math.max(0, x), Math.max(0, vw() - W))
    y = Math.min(Math.max(0, y), Math.max(0, vh() - H))
    el.style.left = Math.round(x) + 'px'
    el.style.top = Math.round(y) + 'px'
    el.style.rotate = (ROT[state.edge] || 0) + 'deg'
    if (dot) dot.style.rotate = -(ROT[state.edge] || 0) + 'deg'
  }

    // ---------- 音效设置 ----------
  // 存在 dsh-my-phone.sound.v2：{ hover, click, bubble, volume, timbre }（旧版的 on:{join,msg,approval} 不再读）
  var SOUND_KEY = 'dsh-my-phone.sound.v2'
  function toneChoices() {
    return [
    ['bell', bi('风铃', 'Chimes')],
    ['kalimba', bi('卡林巴', 'Kalimba')],
    ['water', bi('水滴', 'Droplet')],
    ['pop', bi('气泡', 'Bubble')],
    ['piano', bi('钢琴', 'Piano')],
    ['violin', bi('小提琴', 'Violin')],
  ]
  }
  // 三个开关：滑入滑出音 / 点击音 / 气泡音，默认全开
  var SOUND_DEFAULT = { hover: true, click: true, bubble: true, volume: 100, timbre: 'bell' }

  function sound() {
    var out = {
      hover: SOUND_DEFAULT.hover,
      click: SOUND_DEFAULT.click,
      bubble: SOUND_DEFAULT.bubble,
      volume: SOUND_DEFAULT.volume,
      timbre: SOUND_DEFAULT.timbre,
    }
    try {
      var raw = window.localStorage && window.localStorage.getItem(SOUND_KEY)
      if (!raw) return out
      var j = JSON.parse(raw) || {}
      ;['hover', 'click', 'bubble'].forEach(function (k) {
        if (typeof j[k] === 'boolean') out[k] = j[k]
        // 老版本记的是 on:{approval,join,msg}，没这三个键就当「没设置过」= 开
      })
      if (typeof j.volume === 'number') out.volume = Math.max(0, Math.min(100, j.volume))
      if (toneChoices().some(function (x) { return x[0] === j.timbre })) out.timbre = j.timbre
    } catch (e) {
      /* 读不到就用默认 */
    }
    return out
  }

  function saveSound(next) {
    try {
      window.localStorage && window.localStorage.setItem(SOUND_KEY, JSON.stringify(next))
    } catch (e) {
      /* 存不了就只在本次会话生效 */
    }
    prep()
  }

  // 每次发声前把音量和音色同步给引擎（引擎可能是刚加载的、也可能被别人改过）
  function prep() {
    var eng = window.__dshMyPhoneAudio
    if (!eng) return null
    var s = sound()
    try {
      if (typeof eng.setVolume === 'function') eng.setVolume(s.volume)
      if (typeof eng.setTimbre === 'function') eng.setTimbre(s.timbre)
    } catch (e) {
      /* 引擎状态异常就别拦着 */
    }
    return eng
  }

  function eng() {
    return window.__dshMyPhoneAudio || null
  }

  // 滑入 / 滑出：各一声短音
  function playHover(kind) {
    var s = sound()
    if (!s.hover) return
    var e = prep()
    if (!e) return
    try {
      if (kind === 'out') e.leave()
      else e.enter()
    } catch (err) {
      /* 忽略 */
    }
  }

  // 点击：按下、松手各一声短音
  function playClick(kind) {
    var s = sound()
    if (!s.click) return
    var e = prep()
    if (!e) return
    try {
      if (kind === 'up') e.release()
      else e.press()
    } catch (err) {
      /* 忽略 */
    }
  }

  // 气泡音：按优先级 P0 五声长音 / P1 三声 / P2 一声
  function playLevel(level) {
    var s = sound()
    if (!s.bubble) return
    var e = prep()
    if (!e) {
      // 引擎还没到（首次加载慢、或网络抖了一下）：顺手催一次，这一声先静音，下一声就有了
      loadAudio()
      return
    }
    try {
      if (level === 0) e.alert()
      else if (level === 1) e.notice()
      else e.short()
    } catch (err) {
      /* 忽略 */
    }
  }

  // 音效引擎：独立脚本，拉到就能出声；拉不到就静音跑，不拦界面
  var audioTries = 0
  var audioTryAt = 0
  function loadAudio() {
    if (window.__dshMyPhoneAudio) {
      prep()
      return
    }
    // v1.8.39：以前试 6 次就永久放弃 —— 那之后再也不会出声，看起来正好就是
    // 「有时候响有时候不响」。现在改成按时间限流（5 秒内最多试一次），只要引擎还缺就一直有补上的机会。
    var nowT = Date.now()
    if (nowT - audioTryAt < 5000) return
    audioTryAt = nowT
    audioTries += 1
    var old = document.getElementById('dmp-audio-js')
    if (old) old.parentNode.removeChild(old)
    var s = document.createElement('script')
    s.id = 'dmp-audio-js'
    s.src = '/__myphone/audio.js?v=2'
    s.onload = function () {
      prep()
    }
    s.onerror = function () {
      setTimeout(loadAudio, 800)
    }
    ;(document.head || document.documentElement).appendChild(s)
  }

  // 第一次真点/真按之前浏览器不许出声，先摸摸它（拿不到就等下一次）
  function unlockAudio() {
    var e = prep()
    if (!e) return
    try {
      if (typeof e.unlock === 'function') e.unlock()
    } catch (err) {
      /* 忽略 */
    }
  }

  // v1.8.39：以前只有在悬浮球和面板上按下（pointerdown）才解锁音频。
  // 结果就是「刚开机没点过球的时候，气泡全哑；点过之后才响」—— 用户感知成「有时候响有时候不响」。
  // 现在在整个文档上兜一次（捕获阶段），点页面任何地方、按任意键、从后台切回来，都能把音频解锁。
  var audioUnlockBound = false
  function bindAudioUnlock() {
    if (audioUnlockBound) return
    audioUnlockBound = true
    var once = function () {
      unlockAudio()
      if (window.__dshMyPhoneAudio) {
        try {
          document.removeEventListener('pointerdown', once, true)
          document.removeEventListener('keydown', once, true)
          document.removeEventListener('touchstart', once, true)
        } catch (err) {
          /* 忽略 */
        }
      }
    }
    try {
      document.addEventListener('pointerdown', once, true)
      document.addEventListener('keydown', once, true)
      document.addEventListener('touchstart', once, true)
      // 手机端从后台切回来时音频上下文可能被挂起，顺手再解一次
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden) unlockAudio()
      })
    } catch (err) {
      /* 忽略 */
    }
  }

  function soundRows() {
    var s = sound()
    var out = []

    var seg = h('div', { class: 'seg' })
    ;[
      ['hover', bi('滑入滑出音', 'Hover sounds'), 2],
      ['click', bi('点击音', 'Click sounds'), 2],
      ['bubble', bi('气泡音', 'Notification sounds'), 0],
    ].forEach(function (kv) {
      seg.appendChild(
        h('button', {
          class: s[kv[0]] ? 'on' : '',
          text: kv[1],
          onclick: function () {
            var n = sound()
            n[kv[0]] = !n[kv[0]]
            saveSound(n)
            if (n[kv[0]]) {
              if (kv[0] === 'hover') playHover('in')
              else if (kv[0] === 'click') playClick('down')
              else playLevel(kv[2])
            }
            // v1.8.32：soundRows() 在顶层作用域，createPanel() 里的 render() 在这儿看不见 ——
            // 原来直接调 render() 会 ReferenceError（桌面端点开关也一样炸）。改走模块级钩子。
            requestRender()
          },
        }),
      )
    })
    out.push(h('div', { style: 'padding:6px 0 8px' }, [seg]))

    var vol = h('input', { type: 'range', min: '0', max: '100', value: String(s.volume), style: 'flex:1;min-width:0' })
    var volTxt = h('span', {
      style: 'width:44px;text-align:right;font:700 12px/1 ui-monospace,Menlo,monospace;color:#0a5f75',
      text: s.volume + '%',
    })
    vol.addEventListener('input', function (ev) {
      volTxt.textContent = ev.target.value + '%'
      var n = sound()
      n.volume = Number(ev.target.value)
      saveSound(n)
    })
    vol.addEventListener('change', function () {
      playHover('in')
    })
    var pickEl = timbreRow(s)
    out.push(
      h('div', { class: 'row', style: 'display:flex;align-items:center;gap:8px' }, [
        h('div', { style: 'font-size:12.5px;color:#43606f;flex:0 0 auto', text: bi('音色', 'Tone') }),
        pickEl,
        h('div', { style: 'font-size:12.5px;color:#43606f;flex:0 0 auto;margin-left:4px', text: bi('音量', 'Volume') }),
        vol,
        volTxt,
      ]),
    )
    out.push(h('div', { class: 'dmp-hint', text: bi('首次点击页面后可播放提示音。', 'Tap the page once to enable sounds.') }))
    return out
  }

  // 音色：自绘下拉（原生 <select> 的列表是系统画的，改不了颜色）
  // 所有「点外面收起」的下拉共用一个 document 监听器（避免每次 render 都新挂一个）
  var PICK_CLOSERS = []
  var pickBound = false
  function bindPickDoc() {
    if (pickBound) return
    pickBound = true
    document.addEventListener('pointerdown', function (ev) {
      for (var i = PICK_CLOSERS.length - 1; i >= 0; i -= 1) {
        try {
          PICK_CLOSERS[i](ev)
        } catch (e) {
          /* 单个下拉出错不影响别的 */
        }
      }
    })
  }

  function timbreRow(s) {
    // 只当「控件工厂」用：真正的排布在音效区那行里（音色 [下拉] 音量 [滑块]）

    var btn = h('button', { class: 'pick' })
    var list = h('div', { class: 'picklist' })
    var open = false
    var label = function (id) {
      for (var i = 0; i < toneChoices().length; i += 1) if (toneChoices()[i][0] === id) return toneChoices()[i][1]
      return bi('卡林巴', 'Kalimba')
    }
    var paint = function () {
      var cur = sound().timbre
      btn.textContent = label(cur) + '  ▾'
      list.textContent = ''
      toneChoices().forEach(function (kv) {
        list.appendChild(
          h('button', {
            class: 'pickopt' + (kv[0] === cur ? ' on' : ''),
            text: kv[1],
            onclick: function (ev) {
              ev.stopPropagation()
              var n = sound()
              n.timbre = kv[0]
              if (remote) setTimeout(previewTone, 0)
              saveSound(n)
              open = false
              list.style.display = 'none'
              paint()
              var e = prep()
              if (e && typeof e.preview === 'function') {
                try {
                  e.preview(kv[0])
                } catch (err) {
                  /* 忽略 */
                }
              }
            },
          }),
        )
      })
      list.style.display = open ? 'block' : 'none'
      // 下拉在面板下半部分时朝上展，不然被面板底边切掉
      if (open) {
        var rb = btn.getBoundingClientRect()
        var need = 46 * toneChoices().length + 12
        list.className = 'picklist' + (rb.bottom + need > window.innerHeight - 12 ? ' up' : '')
      } else {
        list.className = 'picklist'
      }
    }
    btn.addEventListener('click', function (ev) {
      ev.stopPropagation()
      open = !open
      paint()
    })
    list.addEventListener('click', function (ev) {
      ev.stopPropagation()
    })
    bindPickDoc()
    PICK_CLOSERS.push(function (ev) {
      if (!open) return
      if (!btn.isConnected) return
      if (list.contains(ev.target) || btn.contains(ev.target)) return
      open = false
      paint()
    })
    paint()
    var wrap = h('div', { style: 'position:relative;flex:0 0 auto;min-width:92px' }, [btn, list])
    // 标签由外层 soundRows 提供，这里只出控件（以前两边各写一个「音色」）
    return h('div', { class: 'row', style: 'border-bottom:0;padding:0;display:flex;align-items:center;gap:0' }, [
      wrap,
    ])
  }

  // ---------- 数据 ----------
  /**
   * 快照里的 `feed` 是**对象**（`{pending, human, tech, techRaw, unread, pendingCount}`，
   * 见 `src/gate.js` 的 buildFeed），不是数组。
   *
   * v1.8.19 之前的 widget 一直按数组读它（`Array.isArray(data.feed) ? data.feed : []`），
   * 于是永远拿到空数组：气泡不弹、消息列表永远「暂时没有需要你看的消息」、
   * 红点也只剩 pendingCount 那一条路。这里统一摊平成数组，`pending` 排前面。
   */
  function feedItems() {
    // v1.8.29：手机端 data 为 null，快照在 remote 里；原来这里直接 return []，
    // 手机上的「消息/日志」页只能画 remote.events 那 8 条原始日志（无标签、无 NEW）。
    var src = data || remote
    if (!src) return []
    var f = src.feed
    if (Array.isArray(f)) return f // 兼容老形状（手机只读快照可能给的是数组）
    if (!f || typeof f !== 'object') return []
    var out = []
    if (Array.isArray(f.pending))
      for (var i = 0; i < f.pending.length; i++) {
        var p = f.pending[i]
        if (!p) continue
        out.push({
          id: p.id,
          seq: p.seq,
          at: p.at,
          text: p.text,
          name: p.name,
          // gate 的 pending 不带 kind（它就是授权），补上让气泡标签认得出
          kind: 'approval',
          level: p.level == null ? 0 : p.level,
          pending: true,
        })
      }
    if (Array.isArray(f.human))
      for (var j = 0; j < f.human.length; j++) {
        var it = f.human[j]
        if (!it) continue
        out.push({
          id: it.id,
          seq: it.seq,
          at: it.at,
          text: it.text,
          kind: it.kind,
          level: it.level == null ? 2 : it.level,
          pending: false,
        })
      }
    return out
  }

  function unreadCount() {
    // v1.8.38：用户要求「简单点，把所有没看的 P0/P1 都记上」。
    // 以前只看服务端的 pendingCount（= 等授权张数），P0/P1 的普通消息
    // （失败、重试、模型不可用、跑得有点久……）响完就没人记得了。
    // 现在统一按「级别 ≤ P1 且发生在上次看过之后」来数：
    //   - pending（等授权）永远算，它要人真去 DSH 里点，不能因为看过就消失；
    //   - 其余按 feedSeen（打开「消息/日志」页时写的时间戳）判断，
    //     所以 P2 不进红点，P0/P1 点开过就清。
    var feed = feedItems()
    var n = 0
    for (var i = 0; i < feed.length; i++) {
      var it = feed[i]
      if (!it) continue
      if (it.pending) {
        n += 1
        continue
      }
      var lv = Number(it.level)
      if (lv !== 0 && lv !== 1) continue
      if ((Number(it.at) || 0) > feedSeen) n += 1
    }
    return n
  }

  function summary() {
    // v1.8.30：手机端 data 为 null，快照在 remote
    if (!data && !remote) return bi('手机连 DSH · 点一下扫码', 'Tap to pair your phone with DSH')
    var feed = feedItems()
    for (var i = 0; i < feed.length; i++) {
      var it = feed[i]
      if (it && it.pending && it.text) return it.title ? it.title + '：' + it.text : it.text
    }
    for (var j = 0; j < feed.length; j++) if (feed[j] && feed[j].text) return feed[j].text
    return bi('手机连 DSH · 点一下扫码', 'Tap to pair your phone with DSH')
  }

  // 气泡内容按「原来那套信笺」取：等授权 / 新连接 / 默认
  // 气泡只说「最该说的那一条」：级别数字小的优先（P0 > P1 > P2），同级取最新。
  // 标签/颜色/小字按级别与类型给，P0 琥珀、P1 橙、P2 青（与消息列表的色条一致）。
  // 原版那套文案（v1.6 的 client.js）：新连接带设备名 + 时间；多张待授权写条数；单条把会话名上色
  // v1.8.23：顺序改成「等授权 > 新连接」。原来先查 notices —— 只要还有一条**未读**
  // 的连接通知（比如手机连进来后一直没打开面板点掉它）就直接返回「新连接」，
  // 正排队等授权的会话被彻底盖住：用户截图里明明在等老大授权，气泡却写
  // 「isis（iPhone）刚连进来」。未读通知会一直挂着，而授权是眼下真的在等人的事，
  // 所以授权必须排在最前面，且标签与文案必须说清「在等授权」。
  // v1.8.38：把「正文开头的【会话名】」拆出来单独上色。
  // 用户问过「为什么会有两个会话名字」—— 根因是 gate 的文案自带【名字】，
  // 前端又无条件补了一个。现在两边统一走这里：名字只会出现一次，
  // 而且【】里那一段永远跟着级别配色（P0 金 / P1 红 / P2 灰）。
  function nameSpans(body, who, color) {
    var out = []
    var text = String(body || '')
    var lead = text.match(/^【([^】]*)】\s*/)
    if (lead) {
      out.push({ t: '【' + lead[1] + '】', c: color })
      var rest = text.slice(lead[0].length)
      if (rest) out.push({ t: rest })
      return out
    }
    if (who) out.push({ t: '【' + who + '】', c: color })
    if (text) out.push({ t: text })
    return out
  }

  function bubbleCard() {
    // v1.8.30：手机端 data 为 null（快照在 remote），原来这里直接读 data →
    // 手机上永远走不到授权分支，只剩最底下那句「点一下 · 手机扫码连 DSH」。
    var base = data || remote
    var appr = base && Array.isArray(base.approvals) ? base.approvals : []
    if (appr.length > 1) {
      var first = appr[appr.length - 1]
      return {
        tag: bi('等授权', 'Approval needed'),
        tagColor: '#B8790A',
        lv: 0,
        meta: appr.length + bi(' 条', ' entries'),
        main: [{ t: String(first.text || '正在请求授权...') }],
        sign: bi('还有 ', '') + (appr.length - 1) + bi(' 条 · 点开消息看', ' more · View messages'),
      }
    }
    if (appr.length === 1) {
      var one = appr[0]
      var who = String(one.name || '').trim()
      var body = String(one.text || bi('正在请求授权...', 'Requesting approval…'))
      // v1.8.38：统一走 nameSpans —— 名字只念一遍，且【】内那段上色
      return {
        tag: bi('等授权', 'Approval needed'),
        tagColor: '#B8790A',
        lv: 0,
        main: nameSpans(body, who, '#B8790A'),
        sign: bi('请在 DSH 中处理授权', 'Review the request in DSH'),
      }
    }
    // 授权都排完了，才轮到「有人连进来」这种纯通知（只报还没点掉的）
    var notices = base && Array.isArray(base.notices) ? base.notices : []
    var last = notices[notices.length - 1]
    if (last && last.label) {
      return {
        tag: bi('新连接', 'New connection'),
        tagColor: '#1a6fe0',
        lv: 2,
        meta: hhmm(last.at),
        main: [{ t: last.label + '刚连进来' }],
        sign: bi('高级页·已配对设备里可断开', 'Disconnect in Advanced › Paired devices'),
      }
    }
    var u = Number((base && base.unread) || 0)
    if (u > 0) {
      return {
        tag: bi('新连接', 'New connection'),
        tagColor: '#1a6fe0',
        lv: 2,
        meta: u + bi(' 台', ' devices'),
        main: [{ t: '有 ' + u + ' 台设备刚连进来' }],
        sign: bi('高级页·已配对设备里可断开', 'Disconnect in Advanced › Paired devices'),
      }
    }
    return { tag: bi('手机连接', 'Phone connection'), main: [{ t: bi('点一下 · 手机扫码连 DSH', 'Tap to pair your phone with DSH') }] }
  }

  // 气泡标签按**事件种类**给，别只按级别给（v1.8.23）。
  // 原来一律按 level 推标签：level 0 → 「要你决定」，于是「某台手机刚连进来」
  // （gate 里首次连入也是 level 0）这种纯通知被写成「要你决定」，
  // 而会话名在等授权反倒可能被写成「新消息」—— 标签和事件对不上，
  // 用户一眼看过去就以为「你在让我决定什么？」。这里改成先认 kind，
  // 认不出才退回级别文案。
  var KIND_TAG = {
    join: ['新连接', 'New connection'],
    tunneloutage: ['外网连接异常', 'Remote connection issue'],
    autooff: ['入口自动关闭', 'Access turned off automatically'],
    entry: ['入口变更', 'Access changed'],
    turnfail: ['这一轮失败', 'Turn failed'],
    // v1.8.40：`turnstop` = 这一轮被你（或宿主）中止了。跟「失败」分开，
    // 而且只进技术动态、不弹气泡。
    turnstop: ['已停止', 'Stopped'],
    // retry 现在只有一种含义了：「xx 的一次尝试没成功，正在重试」。
    // 原来同一个 kind 底下还有「重试后已恢复正常」，那种「其实没事了」的消息
    // 弹出来只会让人白紧张一次，已经不再产生（v1.8.24），标签也就可以说清。
    retry: ['正在重试', 'Retrying'],
    model: ['模型不可用', 'Model unavailable'],
    longrun: ['跑得有点久', 'Taking longer than usual'],
    ctx: ['上下文用量', 'Context usage'],
    turnok: ['一轮完成', 'Turn complete'],
    approval: ['等授权', 'Approval needed'],
    question: ['等你回答', 'Reply needed'],
    compaction: ['整理上下文', 'Compacting context'],
    error: ['出错了', 'Error'],
    mode: ['模式切换', 'Mode changed'],
    plan: ['会话切换', 'Session changed'],
    session: ['新会话', 'New session'],
    device: ['设备变动', 'Device update'],
    tool: ['正在用工具', 'Using a tool'],
    client: ['界面自检', 'Interface check'],
    pair: ['配对', 'Pairing'],
    upstream: ['上游不通', 'DSH unreachable'],
  }

  // 日志里也用它把 kind 翻成人话（排查日志原来直接印 `tool` / `approval`
  // 这种英文单词，跟旁边那句中文描述对不上，看着像两条不同的东西）
  function kindLabel(kind) {
    var k = String(kind || '')
    if (!Object.prototype.hasOwnProperty.call(KIND_TAG, k)) return k || bi('事件', 'Event')
    return bi(KIND_TAG[k][0], KIND_TAG[k][1])
  }

  // 这些事件**只进消息列表和日志，不弹气泡、不响音**（v1.8.24）。
  // `tool` 是「会话名 正在用 Read」这种，一个回合里能来十几条 ——
  // 全弹的话手机隔一分钟震一次，真正的「等你授权」反而被淹掉。
  // 排查的时候照样查得到（「消息/日志」页的技术动态里全都在）。
  // v1.8.40：`turnstop`（这一轮被停止了）也只记日志 —— 你自己按的停止，
  // 再弹一句告诉你「停了」纯属噪音。
  var NO_BUBBLE_KIND = { tool: true, turnstop: true }
  function bubbleSilent(kind) {
    return Object.prototype.hasOwnProperty.call(NO_BUBBLE_KIND, String(kind || ''))
  }

  // 把一条消息渲染成气泡卡片（v1.8.22：气泡不再只报「最该说的那一条」，
  // 而是每条消息各自弹一次；标签按事件种类给，颜色按级别给）
  function cardFor(it) {
    var lv = Number(it && it.level)
    if (lv !== 0 && lv !== 1) lv = 2
    var kind = String((it && it.kind) || '')
    var known = Object.prototype.hasOwnProperty.call(KIND_TAG, kind) ? kindLabel(kind) : ''
    var tag = it && it.pending
      ? bi('等授权', 'Approval needed')
      : known || (lv === 0 ? bi('要你决定', 'Action needed') : lv === 1 ? bi('值得留意', 'Heads up') : it && it.tech ? bi('技术动态', 'Technical update') : bi('新消息', 'New message'))
    // v1.8.38：与消息卡的三级配色对齐（P0 金 / P1 红 / P2 灰）
    var color = lv === 0 ? '#B8790A' : lv === 1 ? '#CF3B2B' : '#7A8B98'
    // v1.8.38：改成「拆一次、只念一遍」—— 统一交给 nameSpans
    var who = String((it && it.name) || '').trim()
    var body = String((it && it.text) || '')
    var main = nameSpans(body, who, color)
    return {
      tag: tag,
      tagColor: color,
      lv: lv,
      meta: hhmm(it && it.at),
      main: main,
      sign: it && it.pending ? bi('请在 DSH 中处理授权', 'Review the request in DSH') : bi('查看消息', 'View messages'),
    }
  }

  /**
   * 把气泡摆到球旁边（v1.8.19 补上；以前这个函数只被调用、从未实现，
   * 于是 showBubble 第一行就抛 ReferenceError，气泡永远出不来）。
   *
   * 规则：优先摆球的左侧（球默认贴右边），左边放不下就摆右侧；
   * 竖直方向跟球心对齐再夹进视口，尖角始终指向球心。
   * 面板开着时气泡藏在后面，不做特殊处理。
   */
  function placeBubble() {
    if (!bubble || !el) return
    var w = bubble.offsetWidth || 244
    var h = bubble.offsetHeight || 96
    var gap = 14
    var r = el.getBoundingClientRect()
    var cx = r.left + r.width / 2
    var cy = r.top + r.height / 2
    var vwv = vw()
    var vhv = vh()
    // v1.8.28：左边这种用「球的左边缘」算，不能用球心 ——
    // 以前写 cx - gap - w，那是把气泡右边缘放到球心上，整个压住球的一半
    // （右边那支写的是 r.left + r.width + gap，本来就是按边缘算的，所以只有左边出问题）。
    var left = r.left - gap - w
    if (left < 8) left = r.left + r.width + gap
    if (left + w > vwv - 8) left = Math.max(8, vwv - w - 8)
    var top = cy - h / 2
    top = Math.min(Math.max(8, top), Math.max(8, vhv - h - 8))
    bubble.style.left = Math.round(left) + 'px'
    bubble.style.top = Math.round(top) + 'px'
    // 尖角朝向球那一侧，纵向落在球心高度上
    var onLeft = cx > left + w / 2
    bubbleSide = onLeft ? 'left' : 'right'
    if (bubbleTail) {
      bubbleTail.style[bubbleSide === 'right' ? 'left' : 'right'] = '-5px'
      bubbleTail.style[bubbleSide === 'right' ? 'right' : 'left'] = 'auto'
      var ty = Math.round(Math.min(Math.max(16, cy - top - 4.5), Math.max(16, h - 22)))
      bubbleTail.style.top = ty + 'px'
    }
  }

  function showBubble(ms, card) {
    if (!bubble) return
    if (!card) card = bubbleCard()
    bubbleIsMessage = card.tag !== bi('手机连接', 'Phone connection')
    var sig = JSON.stringify(card)
    var already = bubble.style.opacity === '1'
    if (sig === bubbleSig && already) {
      // 内容没变、也还显示着：只校正位置，不重建 DOM，不重播动画
      placeBubble()
      return
    }
    bubbleSig = sig
    bubble.textContent = ''
    // v1.8.46：气泡不再是「死白一张」—— 按级别给底色（P0 米金 / P1 浅红 / P2 白）。
    // 用户反馈「P0 的气泡还是白的，看不出急不急」，跟消息卡的三级配色对上了才一致。
    // 尖角必须跟底色同色，否则白底气泡配米金三角会漏出一块白。
    var lvCard = card && card.lv == null ? 2 : Number(card && card.lv)
    var tint =
      lvCard === 0
        ? { bg: '#fff9ec', bd: 'rgba(184,121,10,.34)' }
        : lvCard === 1
          ? { bg: '#fff5f2', bd: 'rgba(207,59,43,.30)' }
          : { bg: '#fff', bd: 'rgba(26,111,224,.20)' }
    bubble.style.cssText =
      'position:fixed;z-index:2147483001;width:244px;padding:12px 16px 13px;border-radius:16px;' +
      'background:' + tint.bg + ';border:1px solid ' + tint.bd + ';box-shadow:0 8px 22px rgba(6,24,36,.14);' +
      'text-align:left;opacity:0;transform:translateY(-2px);transition:opacity .16s ease,transform .16s ease;pointer-events:none'
    // 尖角（朝球那侧）—— 放在哪个边、纵向落点都由 placeBubble() 决定
    var tail = document.createElement('span')
    tail.style.cssText =
      'position:absolute;top:22px;width:9px;height:9px;background:' + tint.bg + ';border:1px solid ' + tint.bd + ';' +
      'transform:rotate(45deg)'
    bubble.appendChild(tail)
    bubbleTail = tail
    var head = document.createElement('div')
    head.style.cssText = 'display:flex;align-items:center;gap:8px'
    var tag = document.createElement('span')
    tag.style.cssText =
      'font:800 10.5px/1.4 system-ui,sans-serif;letter-spacing:.1em;color:' + (card.tagColor || '#1a6fe0')
    tag.textContent = card.tag
    head.appendChild(tag)
    if (card.meta) {
      var metaEl = document.createElement('span')
      metaEl.style.cssText = 'margin-left:auto;font:700 10.5px/1.4 system-ui,sans-serif;color:#9aa9b8'
      metaEl.textContent = card.meta
      head.appendChild(metaEl)
    }
    bubble.appendChild(head)
    var hair = document.createElement('div')
    hair.style.cssText = 'margin:6px 0 0;height:1px;background:linear-gradient(90deg,rgba(26,111,224,.18),rgba(26,111,224,0))'
    bubble.appendChild(hair)
    var main = document.createElement('div')
    main.style.cssText = 'margin:9px 0 0;font:700 14px/1.5 system-ui,sans-serif;color:#0d2436'
    ;(card.main || []).forEach(function (part) {
      var sp = document.createElement('span')
      var piece = part && typeof part === 'object' ? part : { t: String(part == null ? '' : part) }
      if (piece.c) sp.style.color = piece.c
      sp.textContent = piece.t
      main.appendChild(sp)
    })
    bubble.appendChild(main)
    if (card.sign) {
      var sign = document.createElement('div')
      sign.style.cssText = 'margin:10px 0 0;font:400 11px/1.4 system-ui,sans-serif;color:#7d93a8;text-align:right'
      sign.textContent = '—— ' + card.sign
      bubble.appendChild(sign)
    }
    placeBubble()
    // cssText resets visibility even when replacing a visible message.
    bubble.style.pointerEvents = 'auto'
    bubble.style.cursor = 'pointer'
    bubble.style.opacity = '1'
    bubble.style.transform = 'translateY(0)'
    clearTimeout(bubbleTimer)
    if (ms !== 0) bubbleTimer = setTimeout(hideBubble, ms == null ? 4500 : ms)
  }

  // 事件驱动：快照里出现「新的」消息时主动弹气泡（v1.8.22 起所有消息都弹：
  // 人类消息、待授权、技术动态除外的高频事件；排队一条一条来）。
  // 去重（v1.8.25）：一条消息只要播过，就永不再播 —— 见 autoBubble()。
  var lastBubbleKey = ''
  // 最后一张气泡对应的是哪条消息：鼠标放上去时重画它，而不是退回兜底文案
  var lastShownIt = null

  // 把当前快照里所有「够格弹」的消息按时间正序摊出来
  // v1.8.50：气泡去重键。以前用 `seq`，但 gate 的人工消息没有 seq（只有 id/at/kind/text/level），
  // 于是所有人工消息的 key 都退化成「前缀 + 文案」，**文案完全相同的第二条起永远弹不出来**
  // ——「在等你回答（ask_user_question）」「完成了一轮」都是固定文案，第二次就没反应了。
  // 现在优先用 id + at（每条事件唯一），实在没有才退回文案。
  function itemKey(prefix, it) {
    var id = it && it.id != null ? String(it.id) : ''
    var at = it && it.at != null ? String(it.at) : ''
    var seq = it && it.seq != null ? String(it.seq) : ''
    if (id || at || seq) return prefix + '|' + id + '|' + at + '|' + seq
    return prefix + '|x|' + String((it && it.text) || '')
  }

  function bubbleCandidates() {
    var out = []
    var list = feedItems()
    list = list.slice().sort(function (a, b) {
      return (Number(a && a.at) || 0) - (Number(b && b.at) || 0)
    })
    for (var i = 0; i < list.length; i++) {
      var it = list[i]
      if (!it || !it.text) continue
      // 「xx 正在用 Read」这类频率太高，不弹气泡（只留在消息/日志页里）
      if (bubbleSilent(it.kind)) continue
      out.push({
        // v1.8.50（真 bug）：key 原来用 `it.seq`，可 gate 给的人工消息**没有 seq** 这个字段
        // （只有 id / at / kind / text / level），于是 key 退化成 'f||文案'。
        // 结果：同一个会话里「【会话】 完成了一轮」「【会话】 在等你回答（ask_user_question）」
        // 这类**文案完全相同**的消息，第二次开始 key 一模一样 → playedKeys 里已存在 →
        // 直接 skip，不弹也不响，而且那条消息一直留在列表里，永远不会被 forget 掉。
        // 现在用 id + at 保证每条事件唯一（at 是毫秒时间戳，同一毫秒两条也会靠 id 区分）。
        key: itemKey('f', it),
        at: it.at,
        kind: it.kind,
        level: it.level == null ? 2 : it.level,
        pending: Boolean(it.pending),
        name: it.name,
        text: it.text,
      })
    }
    // 技术动态只留在日志。需要提醒的事件由 gate 分类到人工消息。
    // 兜底：feed 还没准备好（老存档、gate 抽风、只读快照）时，
    // 用 approvals / notices 顶上，免得一条路走死、永远等不到一次气泡
    if (!out.length) {
      var base = data || remote
      var appr = base && Array.isArray(base.approvals) ? base.approvals : []
      for (var k = 0; k < appr.length; k++) {
        var a = appr[k]
        if (!a) continue
        out.push({
          key: 'a|' + String(a.seq == null ? '' : a.seq) + '|' + String(a.text || ''),
          at: a.at,
          kind: 'approval',
          level: 0,
          pending: true,
          name: a.name,
          text: String(a.text || bi('正在请求授权...', 'Requesting approval…')),
        })
      }
      var nts = base && Array.isArray(base.notices) ? base.notices : []
      for (var m = 0; m < nts.length; m++) {
        var n = nts[m]
        if (!n || !n.label) continue
        out.push({
          key: 'n|' + String(n.at == null ? '' : n.at) + '|' + String(n.label),
          at: n.at,
          kind: 'join',
          level: 2,
          pending: false,
          text: n.label + bi('刚连进来', ' just connected'),
        })
      }
    }
    return out
  }

  // 忘掉「已经不在候选列表里」的 key（这条消息已经被挤出列表了，留着没意义）。
  // 关键：**不再按时间忘**。以前 180 秒一到就删，可消息还挂在列表里，
  // 下一轮 autoBubble() 就把它当成新消息再弹一遍。
  function forgetOldKeys(live) {
    var kept = 0
    for (var k in playedKeys) {
      if (!Object.prototype.hasOwnProperty.call(playedKeys, k)) continue
      if (!live || !live[k]) {
        delete playedKeys[k]
        continue
      }
      kept += 1
    }
    // 兜底：真到了几百条（正常最多 40 条 human + 若干 tech），清掉最老的一半
    if (kept > 400) {
      var all = []
      for (var k2 in playedKeys) {
        if (Object.prototype.hasOwnProperty.call(playedKeys, k2)) all.push([k2, Number(playedKeys[k2] || 0)])
      }
      all.sort(function (a, b) {
        return a[1] - b[1]
      })
      for (var d = 0; d < all.length / 2; d++) delete playedKeys[all[d][0]]
    }
  }

  // 一张一张放：气泡同时只能显示一条，排队显示，两条之间留间隔
  function pumpBubble() {
    clearTimeout(bubblePumpTimer)
    if (bubbleBusy) return
    if (!bubbleQueue.length) return
    try {
      if (panel && panel.isOpen && panel.isOpen()) {
        // 面板开着时把气泡压住（看完面板再挨个放）
        bubblePumpTimer = setTimeout(pumpBubble, 1500)
        return
      }
    } catch (e) {
      /* 忽略 */
    }
    var it = bubbleQueue.shift()
    bubbleBusy = true
    // v1.8.35：只有**真的放出来**的才记成已播。以前在 autoBubble() 里一入队就
    // 记成已播，可队列超过 3 条时会把早的先砍掉 —— 被砍掉的那几条永远弹不出来，
    // 用户看到的效果就是「有的消息该弹却没弹」。
    playedKeys[it.key] = Date.now()
    // v1.8.36：所有会响声音的气泡都自动消失，只是按等级给不同的停留时长：
    //   P0（等授权 / 在等你回答）10 秒、P1（值得留意）6 秒、P2（一般消息）3 秒。
    // 以前 P0 是「常驻，必须手点一下才收起」，用户要求不再需要手点。
    var lv = it.level == null ? 2 : Number(it.level)
    if (!(lv >= 0) || lv > 2) lv = 2
    var holdMs = lv <= 0 ? 10000 : lv === 1 ? 6000 : 3000
    lastShownIt = it
    showBubble(holdMs, cardFor(it))
    // v1.8.39：声音已经在消息入队时响过了（见 autoBubble），这里不再重复。
    bubbleBusyTimer = setTimeout(function () {
      bubbleBusy = false
      if (bubbleQueue.length) hideBubble()
      pumpBubble()
    }, holdMs + BUBBLE_GAP)
  }

  function autoBubble() {
    var now = Date.now()
    var cands = bubbleCandidates()
    // 先算出「现在还挂在列表里」的 key，只有不在里面的才允许被忘掉
    var live = {}
    for (var n = 0; n < cands.length; n++) live[cands[n].key] = true
    forgetOldKeys(live)
    if (!bubbleSeeded) {
      // 第一次拿到快照：历史消息不回放（否则一开页就被几十条淹掉），
      // 只把「等你决定」的那些摆出来。其余全记成已播。
      bubbleSeeded = true
      for (var i = 0; i < cands.length; i++) {
        playedKeys[cands[i].key] = now
        if (cands[i].pending) bubbleQueue.push(cands[i])
      }
      if (bubbleQueue.length) {
        // 首次进页面时如果已经压着授权，响一次提神；历史消息一声不响，免得一开页就被淹
        playLevel(bubbleQueue[0].level == null ? 2 : Number(bubbleQueue[0].level))
        pumpBubble()
      }
      return
    }
    var fresh = []
    for (var j = 0; j < cands.length; j++) {
      var c = cands[j]
      // 播过就跳过 —— 只要这条消息还在列表里，就绝不会再弹第二次。
      // （以前这里写的是「45 秒内不重复」，可列表里的旧消息过了 45 秒
      // 又会被当成新的，于是隔一阵就重弹一遍「已经弹过的」气泡。）
      if (Number(playedKeys[c.key] || 0)) continue
      fresh.push(c)
    }
    if (!fresh.length) return
    enqueueBubbles(fresh, now)
    pumpBubble()
  }

  function enqueueBubbles(fresh, now) {
    // 已经排着的不重复入队
    var inQueue = {}
    for (var q = 0; q < bubbleQueue.length; q++) inQueue[bubbleQueue[q].key] = true
    var chimeLv = -1
    for (var m = 0; m < fresh.length; m++) {
      if (inQueue[fresh[m].key]) continue
      inQueue[fresh[m].key] = true
      bubbleQueue.push(fresh[m])
      // v1.8.45：同一批只响**一次**，而且按这批里最紧急的那条来响。
      // 以前是一批里每条各响一次（最多 3 次）：一轮跑完时「跑得有点久」P1 三声 +
      // 「完成了一轮」P2 一声 + 上下文一句，叠起来就是五声连响 —— 用户听成了
      // 「会话完成响 5 声」。现在只响一条，声音和「最该被听见的那件事」对齐。
      var lvNew = fresh[m].level == null ? 2 : Number(fresh[m].level)
      if (!isFinite(lvNew) || lvNew < 0) lvNew = 2
      if (chimeLv < 0 || lvNew < chimeLv) chimeLv = lvNew
    }
    if (chimeLv >= 0) playLevel(chimeLv)
    // 一次涌进来太多（比如手机刚连上补了一屏历史）时不能全排 —— 最多留 8 条。
    // v1.8.35：以前是 `slice(-3)` 直接截断，被截掉的那几条**没有记成已播**，
    // 下一轮又被当成新消息塞回来，于是队列永远在溢出、老是那几条在轮，别的永远轮不到。
    // 现在超出部分按「最老的先放弃」逐条摘掉并记成已播：既不无限刷屏，也不会互相饿死。
    if (bubbleQueue.length > 8) {
      var dropN = bubbleQueue.length - 8
      for (var dq = 0; dq < dropN; dq++) {
        var gone = bubbleQueue.shift()
        if (gone) playedKeys[gone.key] = now
      }
    }
  }

  function hideBubble() {
    if (!bubble) return
    clearTimeout(bubbleTimer)
    bubble.style.pointerEvents = 'none'
    bubbleSig = ''
    bubble.style.opacity = '0'
  }

  function refresh() {
    // v1.8.27：记住「这台机器只能拿只读快照」。
    // 手机上 /__myphone/panel 必然 404（管理口只给回环地址），原来每 6 秒都要先吃一次
    // 404、再转去 /__myphone/state —— 白跑一趟。这里一旦确认是远端模式，就直接打 state，
    // 每轮少一次往返。哪次面板口又能连上了（桌面端），自动切回来。
    if (remoteMode) {
      // 一分钟探一次管理口：桌面端万一刚才只是偶发失败，别让它永远卡在只读模式
      if (Date.now() - remoteSince < 60_000) {
        loadRemote()
        return
      }
      remoteMode = false
    }
    try {
      fetch(API, { headers: { 'x-myphone-panel': '1' }, credentials: 'same-origin' })
        .then(function (r) {
          return r && r.ok ? r.json() : null
        })
        .then(function (json) {
          if (!json) {
            // 手机上管理口够不着：公网口对这个路径回 404（不是网络错误），
            // 以前这里直接 return → 手机永远看不到「手机形态」。
            loadRemote()
            return
          }
          remoteRequest++
          remote = null // 管理口又能连上了：回到本地可写模式
          remoteMode = false
          data = json
          paint()
          autoBubble()
          if (panel && panel.isOpen()) panel.render()
        })
        .catch(function () {
          loadRemote()
        })
    } catch (e) {
      /* 老浏览器没有 fetch 就算了，球照样能点 */
    }
  }

  // 手机上管理口（127.0.0.1）够不着：退到只读快照，至少能看「连没连上 / 共几台 / 消息」
  var remoteRequest = 0
  var remotePending = false
  // A slow response is still useful. Ignore duplicate ticks, not the response.
  function loadRemote() {
    if (remotePending) return
    remotePending = true
    var received = false
    function failed() {
      if (!remote || remote.denied) return
      phoneChecking = false
      phoneUnreachable = true
      if (panel && panel.isOpen()) panel.render()
    }
    var request = ++remoteRequest
    var controller = typeof AbortController === 'function' ? new AbortController() : null
    var deadline = setTimeout(function () {
      if (request !== remoteRequest) return
      remoteRequest++
      failed()
      remotePending = false
      clearTimeout(deadline)
      if (controller) controller.abort()
    }, 15000)
    function release() {
      clearTimeout(deadline)
      if (request !== remoteRequest) return
      remotePending = false
      if (!received) failed()
    }
    try {
      fetch('/__myphone/state', { credentials: 'same-origin', cache: 'no-store', signal: controller ? controller.signal : undefined })
        .then(function (r) {
          if (request !== remoteRequest) return null
          if (r && (r.status === 401 || r.status === 403)) {
            received = true; phoneUnreachable = false; phoneChecking = false
            remote = { denied: true }
            data = null
            remoteMode = true
            remoteSince = Date.now()
            bubbleQueue.length = 0
            bubbleSeeded = false
            playedKeys = {}
            hideBubble()
            paint()
            if (panel && panel.isOpen()) panel.render()
            return null
          }
          return r && r.ok ? r.json() : null
        })
        .then(function (json) {
          if (request !== remoteRequest || !json || !json.device) return
          received = true; phoneUnreachable = false; phoneChecking = false
          remote = json
          data = null
          // 拿到只读快照 = 这端就是手机：下一轮直接打这儿，不再先去撞管理口的 404
          if (!remoteMode) remoteSince = Date.now()
          remoteMode = true
          // v1.8.55：已经确认这端只能走只读快照 —— 把管理口推送流关掉，别再重试
          if (stream) {
            try {
              stream.close()
            } catch (e) {
              /* 忽略 */
            }
            stream = null
          }
          clearTimeout(streamTimer)
          streamRetry = 0
          // v1.8.29：只读快照也要刷红点。原来只 render 面板，悬浮球上的点
          // 永远停在上一次本地快照的数字上（手机端根本收不到本地快照）。
          paint()
          autoBubble()
          if (panel && panel.isOpen()) panel.render()
        })
        .catch(function () {
          /* 连只读口都拿不到：多半是凭据失效，面板会提示重新扫码 */
        })
        .then(release, release)
    } catch (e) {
      release()
    }
  }

  function paint() {
    if (remote && !remote.denied) paintBallPrefs()
    // v1.8.62：每次快照刷新顺手把「抽屉开着没」核对一遍（6 秒一次，成本可忽略），
    // 否则用户从宿主别处打开抽屉时球不会让开。
    try {
      syncBallHidden()
    } catch (e) {
      /* 忽略 */
    }
    // v1.8.32：手机端「logo 比连上桌面还早」的修法 —— 球一开始透明，等第一帧快照
    // （本地 data 或手机只读 remote）到了再显形。启动时 boot() 里有 2.5 秒兜底，
    // 万一快照一直拿不到（凭据失效等），球照样会亮，不会让人连「重新扫码」都点不到。
    revealBall()
    // 提示音改由气泡队列统一负责（pumpBubble 里播）：一条消息 = 一次气泡 + 一次音，
    // 这样才不会「paint 响一遍、队列又响一遍」重复。这里不再播。
    if (dot) {
      var n = unreadCount()
      if (n > 0) {
        dot.style.display = 'block'
      } else {
        dot.style.display = 'none'
      }
    }
    // 以前这里是每秒 textContent = summary()，纯文本覆写会让排版跳一下（隐约闪烁）。
    // v1.8.22 起气泡内容由队列决定（每条消息各自一张卡），这里只校正位置，
    // 绝不能用 bubbleCard() 重画 —— 否则排队中的消息会被兜底文案顶掉。
    if (bubble && bubble.style.opacity === '1') placeBubble()
  }

  function boot() {
    loadAudio()
    bindAudioUnlock()
    refresh()
    // v1.8.57：视口高度写进 --dmp-vv-h（键盘 / 工具栏伸缩时只有 visualViewport 会变）
    syncViewportVar()
    setupBackGuard()
    setupSwipeDismiss()
    // v1.8.32：球默认透明，等第一帧快照到了再显形；2.5 秒兜底（快照拿不到也要能点开面板重新扫码）
    setTimeout(revealBall, 2500)
    // 推送：SSE 到了就用它，断了自动重连；实在连不上才退回 6 秒一次轮询
    //
    // v1.8.54：以前 onerror 里直接 es.close() 就「永久放弃」了 ——
    // 只要断过一次（休眠、换网、宿主重启、代理空转超时），推送就再也不回来，
    // 只能靠 6 秒轮询；而轮询在 document.hidden 时是跳过的，
    // 于是「窗口最小化 + SSE 断过」= 一声不响，用户以为提醒坏了。
    // v1.8.55 测试缝：只读模式有 60 秒黏性探活，测试里没法真等一分钟，
    // 给测试一个直接退回本地模式的口子（跟 __dshMyPhoneOpened 同一类调试钩子）。
    window.__dshMyPhoneModeReset = function () {
      remoteMode = false
      remote = null
      remoteSince = 0
      if (!stream) connectStream()
    }

    // v1.8.55：手机端只读快照口是唯一的通道（/__myphone/panel/stream 只给回环地址），
    // 以前手机也去连它 → 永远 404 → 还按 30 秒永久重试，白耗电、日志也脏。
    function connectStream() {
      if (remoteMode) return
      var es = null
      try {
        es = new EventSource(API + '/stream')
      } catch (e) {
        return /* 没有 EventSource：靠轮询 */
      }
      stream = es
      es.onopen = function () {
        streamRetry = 0
      }
      es.onmessage = function (ev) {
        try {
          var json = JSON.parse(ev.data)
          if (!json) return
          data = json
          paint()
          autoBubble()
          if (panel && panel.isOpen()) panel.render()
        } catch (e) {
          /* 帧坏了就算了，等下一帧 */
        }
      }
      es.onerror = function () {
        try {
          es.close()
        } catch (e) {
          /* 忽略 */
        }
        if (stream === es) stream = null
        // 把「断了的这一路」的收尾做掉：立刻补一次轮询，别等 6 秒
        if (typeof refresh === 'function') refresh()
        var wait = streamRetry ? Math.min(streamRetry * 2, 30000) : 2000
        streamRetry = wait
        clearTimeout(streamTimer)
        streamTimer = setTimeout(connectStream, wait)
      }
    }
    connectStream()
    // 从后台切回来：先补一次快照，推送断了就顺手接回来（不等退避那几秒）
    try {
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) return
        if (typeof refresh === 'function') refresh()
        if (!stream && !remoteMode) {
          clearTimeout(streamTimer)
          streamRetry = 0
          connectStream()
        }
      })
    } catch (e) {
      /* 忽略 */
    }
    setInterval(function () {
      // v1.8.54：后台不再彻底停摆。以前 document.hidden 就直接 return，
      // 于是「窗口最小化 + 推送断过」= 完全不检查 = 一声不响。
      // 现在后台降到约 18 秒一次兜底轮询，前台仍是 6 秒。
      if (document.hidden) {
        hiddenTick += 1
        if (hiddenTick % 3 !== 0) return
      } else {
        hiddenTick = 0
      }
      refresh()
    }, 6000)
  }

  // ---------- 开合 ----------
  function openPanel() {
    window.__dshMyPhoneOpened = false
    // 先让 React 版试一次：它挂着就它开（后备路径，等用户验证完可以删）
    try {
      window.dispatchEvent(new CustomEvent('dsh-my-phone:open'))
    } catch (e) {
      /* 老浏览器没有 CustomEvent */
    }
    if (typeof window.__dshMyPhoneOpen === 'function') {
      try {
        window.__dshMyPhoneOpen()
      } catch (e) {
        /* 忽略 */
      }
    }
    // React 立刻接走了：这次就交给它，避免两套面板叠在一起
    if (window.__dshMyPhoneOpened) return
    if (!panel) panel = createPanel()
    panel.open()
  }

  // 只开 DOM 面板：不碰 React（React 那套在这个宿主里会被清掉，专门留给对比截图用）
  function openPanelDomOnly() {
    clearTimeout(hoverTimer)
    var activity = bubble && bubble.style.opacity === '1' && bubbleIsMessage
    if (!panel) panel = createPanel()
    panel.open(activity ? 'feed' : 'connect')
  }

  // ---------- 球 ----------
  function onDown(ev) {
    if (ev.button !== undefined && ev.button !== 0) return
    dragging = { x0: ev.clientX, y0: ev.clientY, moved: 0 }
    suppressClick = false
    try {
      el.setPointerCapture && el.setPointerCapture(ev.pointerId)
    } catch (e) {
      /* 不支持指针捕获 */
    }
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('pointercancel', onUp, true)
  }

  function onMove(ev) {
    if (!dragging || !el) return
    var dx = ev.clientX - dragging.x0
    var dy = ev.clientY - dragging.y0
    dragging.moved = Math.max(dragging.moved, Math.abs(dx) + Math.abs(dy))
    if (dragging.moved < 4) return
    suppressClick = true
    var x = Math.min(Math.max(0, ev.clientX - W / 2), Math.max(0, vw() - W))
    var y = Math.min(Math.max(0, ev.clientY - H / 2), Math.max(0, vh() - H))
    el.style.left = Math.round(x) + 'px'
    el.style.top = Math.round(y) + 'px'
  }

  function onUp() {
    window.removeEventListener('pointermove', onMove, true)
    window.removeEventListener('pointerup', onUp, true)
    window.removeEventListener('pointercancel', onUp, true)
    if (!dragging || !el) return
    var wasDrag = suppressClick
    var rect = el.getBoundingClientRect()
    var cx = rect.left + rect.width / 2
    var cy = rect.top + rect.height / 2
    if (wasDrag) {
      // 松手吸附到最近的一条边（贴边后图片底边朝墙）
      // 用「矩形边到视口边」的距离：拖动过程被 clamp 住，贴到边时距离正好 0；
      // 以前用球心算、阈值 40，而球心离边最少也有半个球宽，所以永远吸不上边。
      var dist = [
        { edge: 'left', v: rect.left },
        { edge: 'right', v: vw() - rect.right },
        { edge: 'top', v: rect.top },
        { edge: 'bottom', v: vh() - rect.bottom },
      ].sort(function (a, b) {
        return a.v - b.v
      })
      var edge = dist[0].v <= 14 ? dist[0].edge : state.edge
      state.edge = edge
      state.xp = clamp01(cx / vw())
      state.yp = clamp01(cy / vh())
      if (edge === 'left') state.xp = W / 2 / vw()
      if (edge === 'right') state.xp = 1 - W / 2 / vw()
      if (edge === 'top') state.yp = H / 2 / vh()
      if (edge === 'bottom') state.yp = 1 - H / 2 / vh()
      save()
      applyPos()
    }
    dragging = null
  }

  function resetPos() {
    state = defaultAnchor()
    save()
    applyPos()
  }

  function mount() {
    if (el && document.contains(el)) return
    load()
    el = document.createElement('div')
    el.id = 'dsh-my-phone-widget'
    el.setAttribute('role', 'button')
    el.setAttribute('tabindex', '0')
    el.addEventListener('pointerdown', function () { if (remote) el.style.translate = '' })
    ;['pointerup','pointercancel','lostpointercapture'].forEach(function (event) {
      el.addEventListener(event, function () { setTimeout(paintBallPrefs, 0) })
    })
    el.setAttribute('aria-label', bi('手机扫码连接 DSH', 'Scan to connect to DSH'))
    el.style.cssText = [
      'position:fixed',
      'z-index:2147483646',
      'width:' + W + 'px',
      'height:' + H + 'px',
      'cursor:grab',
      'touch-action:none',
      'user-select:none',
      '-webkit-user-select:none',
      'pointer-events:auto',
      'transition:filter .18s ease',
      'will-change:left,top',
    ].join(';')

    ensureCss()

    var img = document.createElement('img')
    img.className = 'dmp-w-img'
    img.src = ICON
    img.alt = ''
    img.draggable = false
    img.style.cssText = 'width:100%;height:100%;object-fit:fill;pointer-events:none;display:block'
    el.appendChild(img)

    dot = document.createElement('span')
    dot.className = 'dmp-w-dot'
    // v1.8.36：红点缩小、不带数字，只要「有未读」就亮一颗会呼吸的小点
    // （原来的 17px 胶囊里塞数字，一动就一大一小，比球本身还抢眼）。
    dot.style.cssText = [
      'position:absolute',
      'top:-2px',
      'right:-2px',
      'width:9px',
      'height:9px',
      'border-radius:999px',
      'background:#e6382b',
      'display:none',
      'box-shadow:0 0 0 2px rgba(255,255,255,.92)',
      'pointer-events:none',
    ].join(';')
    el.appendChild(dot)

    // 悬停气泡（只读，展示完自己消失）
    bubble = document.createElement('div')
    bubble.className = 'dmp-w-bubble'
    bubble.style.opacity = '0'
    document.documentElement.appendChild(bubble)
    bubble.addEventListener('click', function (ev) {
      clearTimeout(hoverTimer)
      clearTimeout(bubbleTimer)
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation()
      hideBubble()
    }, true)

    el.addEventListener('pointerdown', function (ev) {
      unlockAudio()
      playClick('down')
      onDown(ev)
    })
    el.addEventListener('pointerup', function () {
      playClick('up')
    })
    el.addEventListener('pointercancel', function () {
      playClick('up')
    })
    el.addEventListener('pointerenter', function (ev) {
      if (ev.pointerType && ev.pointerType !== 'mouse') return
      playHover('in')
      el.classList.add('dmp-w-hover')
      clearTimeout(hoverTimer)
      hoverTimer = setTimeout(function () {
        // 有「最后一条消息」就重画它，否则才用兜底文案（v1.8.22）
        if (lastShownIt) showBubble(8000, cardFor(lastShownIt))
        else showBubble()
      }, 300)
    })
    el.addEventListener('pointerleave', function () {
      playHover('out')
      el.classList.remove('dmp-w-hover')
      clearTimeout(hoverTimer)
      if (!bubbleIsMessage && bubble && bubble.style.opacity === '1') hideBubble()
    })
    el.addEventListener('click', function () {
      if (suppressClick) {
        suppressClick = false
        return
      }
      openPanelDomOnly()
    })
    el.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault()
        openPanelDomOnly()
      }
    })
    window.addEventListener('resize', function () {
      syncViewportVar()
      applyPos()
    })
    // v1.8.58：横竖屏切换 / 进出全屏时，宿主的布局会整块翻面（`viewport < 768` 决定
    // 侧栏是不是抽屉、右栏会不会被算成 0），我们算热区、认抽屉的那几个判据全都跟着变。
    // 只监听 resize 的话，在部分安卓机上旋转后球会停在旧坐标、气泡错位，
    // 面板也是旧的版式 —— 用户报的「全屏横屏怎么坏了」就是这一层。
    function relayout() {
      // 转屏 / 进出全屏时，旧的高度值一定是错的 —— 先把「记过的朝向」清掉，
      // 让 syncViewportVar() 无条件按当前 innerWidth/innerHeight 重算一次。
      rootLand = null
      syncViewportVar()
      applyPos()
      placeBubble()
      if (panel && panel.isOpen && panel.isOpen()) panel.render()
    }
    // 微信 XWEB 恢复竖屏时 innerHeight/宽度常常晚一两拍才更新，
    // 事件到来那一刻读到的还是旧值，所以再补两次延迟重算（不轮询，只补这几下）。
    function relayoutLater() {
      relayout()
      setTimeout(relayout, 150)
      setTimeout(relayout, 400)
    }
    try {
      window.addEventListener('orientationchange', relayoutLater)
    } catch (e) {
      /* 老浏览器忽略 */
    }
    try {
      document.addEventListener('fullscreenchange', relayoutLater)
      document.addEventListener('webkitfullscreenchange', relayoutLater)
    } catch (e) {
      /* 忽略 */
    }
    // v1.8.56：软键盘 / 浏览器工具栏伸缩时只有 visualViewport 会动，球和气泡要跟着重算，
    // 否则键盘把球盖住、气泡和球错位（手机上最常见的就是「点不到球」）。
    // v1.8.57：顺便把可用高度写进 --dmp-vv-h，弹窗的最大高度跟着让位。
    // v1.8.62 性能：键盘每一帧上滑都会触发 visualViewport.resize，原来每帧都跑
    // syncViewportVar + applyPos + placeBubble，而 placeBubble 里有 offsetWidth /
    // getBoundingClientRect 两次强制同步布局 —— 输入框一聚焦就是十几帧「读布局→改样式」。
    // 现在：① 用 rAF 合并到一帧一次；② 高度变化小于 8px 的抖动直接跳过；
    // ③ 只有弹窗真开着时才需要重算气泡位置。
    try {
      if (window.visualViewport) {
        var vvLastH = 0
        var vvQueued = false
        var vvApply = function () {
          vvQueued = false
          var h = 0
          try {
            h = Math.round(Number(window.visualViewport.height) || 0)
          } catch (e) {
            h = 0
          }
          if (!h) return
          var moved = Math.abs(h - vvLastH)
          vvLastH = h
          syncViewportVar()
          if (moved < 8) return
          applyPos()
          if (panel && panel.isOpen && panel.isOpen()) placeBubble()
        }
        var vvSchedule = function () {
          if (vvQueued) return
          vvQueued = true
          try {
            if (window.requestAnimationFrame) window.requestAnimationFrame(vvApply)
            else setTimeout(vvApply, 16)
          } catch (e) {
            setTimeout(vvApply, 16)
          }
        }
        try {
          vvLastH = Math.round(Number(window.visualViewport.height) || 0)
        } catch (e) {
          vvLastH = 0
        }
        window.visualViewport.addEventListener('resize', vvSchedule)
        window.visualViewport.addEventListener('scroll', vvSchedule)
        window.__dshMyPhoneVvApply = vvApply
      }
    } catch (e) {
      /* 旧的浏览器没有 visualViewport，忽略 */
    }

    // 音效引擎由独立脚本提供（src/audio.js）：先拉它，拉到就能出声，拉不到就静音跑
    try {
      if (!document.getElementById('dmp-audio-js')) {
        var ajs = document.createElement('script')
        ajs.id = 'dmp-audio-js'
        ajs.src = '/__myphone/audio.js'
        ajs.async = true
        document.documentElement.appendChild(ajs)
      }
    } catch (e) {
      /* 拉不到就算了，不影响功能 */
    }

    // 纯 DOM 球就位（v1.7.0：不再有 React 球要躲，这里只负责记住状态）
    try {
      document.documentElement.classList.add('dmp-widget-on')
    } catch (e) {
      /* 加不上就两球共存，不影响功能 */
    }

    document.documentElement.appendChild(el)
    // v1.8.32：先透明待命 —— 等第一帧快照（paint() 里的 revealBall）到了才显形，
    // 这样「手机端 logo 比连上桌面还早出现」就没了：没连上之前它不亮相。
    el.style.opacity = '0'
    applyPos()
  }

  // 球从透明淡入。只做一次；boot() 里 2.5 秒兜底调用，避免快照永远拿不到时球不出现。
  var revealed = false
  function revealBall() {
    if (revealed || !el) return
    revealed = true
    try {
      el.style.opacity = '1'
    } catch (e) {
      /* 忽略 */
    }
  }

  function ensureCss() {
    if (document.getElementById('dmp-w-css')) return
    var st = document.createElement('style')
    st.id = 'dmp-w-css'
    st.textContent = [
      '#dmp-panel .dmp-diagnostics{display:inline-flex;align-items:center;min-height:44px;color:#075d75;text-decoration:underline;text-underline-offset:3px}',
      '#dmp-panel .dmp-connectivity{font-weight:600;color:#264d60;overflow-wrap:anywhere}',
      'html.dmp-mobile #dmp-panel .dmp-head button,html.dmp-mobile #dmp-panel .dmp-tab,html.dmp-mobile #dmp-panel .dmp-orient button{min-height:44px!important;min-width:44px!important}',
      'html.dmp-mobile #dmp-panel .meta,html.dmp-mobile #dmp-panel .dmp-hint{color:#465f71;font-size:13px}',
      'html.dmp-mobile #dmp-panel .dmp-q{position:relative;cursor:pointer}html.dmp-mobile #dmp-panel .dmp-q:after{content:"";position:absolute;inset:-11px}',
      'html.dmp-mobile #dmp-panel input[type=range]{min-height:40px}html.dmp-mobile #dmp-panel .seg{flex-wrap:wrap}',
      '#dsh-my-phone-widget{transition:transform .34s cubic-bezier(.34,1.56,.64,1),filter .18s ease,opacity .3s ease}',
      '#dsh-my-phone-widget.dmp-w-hover{transform:translateY(-8px) scale(1.06);filter:drop-shadow(0 14px 24px rgba(8,38,56,.34))}',
      '#dsh-my-phone-widget:active{transform:scale(.93);transition-duration:.12s}',
      '#dsh-my-phone-widget.dmp-w-away{opacity:0;pointer-events:none;transform:scale(.86)}',
      '.dmp-w-bubble{position:fixed;z-index:2147483647;width:232px;padding:12px 16px 13px;border-radius:14px;',
      '  background:#ffffff;border:1px solid rgba(64,208,208,.55);box-shadow:0 14px 34px rgba(6,24,36,.24);',
      '  color:#12384a;font:12px/1.6 system-ui,-apple-system,"PingFang SC",sans-serif;text-align:left;',
      '  word-break:break-word;pointer-events:none;opacity:0;transform:translateY(6px);',
      '  transition:opacity .2s ease,transform .2s ease}',
      '.dmp-w-bubble .t{font-size:12.5px;font-weight:800;color:#0a5f75;margin-bottom:2px}',
      '.dmp-w-bubble .b{font-size:11.5px;color:#1d4257}',
      '.dmp-w-bubble .s{margin-top:6px;font-size:10.5px;color:#7b93a3}',
      '@media (prefers-reduced-motion: reduce){#dsh-my-phone-widget{transition:none}#dsh-my-phone-widget.dmp-w-hover{transform:none}}',
      // ---- 面板 ----
      '#dmp-panel{position:fixed;inset:0;z-index:2147483647;display:flex}',
      '#dmp-panel .dmp-back{position:absolute;inset:0;background:rgba(8,18,30,.42);backdrop-filter:blur(2px)}',
      '#dmp-panel .dmp-card{position:relative;margin:auto;width:min(430px,calc(100vw - 28px));max-height:calc(100vh - 48px);',
      '  display:flex;flex-direction:column;background:#f7fbfd;color:#0d2130;border-radius:20px;overflow:hidden;',
      '  box-shadow:0 26px 70px rgba(6,20,32,.38);font:13.5px/1.6 system-ui,-apple-system,"PingFang SC",sans-serif}',
      '#dmp-panel .dmp-head{display:flex;align-items:center;gap:10px;padding:14px 16px 10px;background:#fff;border-bottom:1px solid #e3eef4}',
      '#dmp-panel .dmp-head img{width:30px;height:27px;object-fit:contain}',
      '#dmp-panel .dmp-title{min-width:0;font-weight:800}',
      '#dmp-panel .dmp-head .dmp-x{margin-left:auto;flex:none}',
      '#dmp-panel .dmp-x{border:0;background:#eef5f9;color:#4a5f70;width:28px;height:28px;border-radius:999px;cursor:pointer;font-size:15px;line-height:1}',
      '@media (hover:hover){ #dmp-panel .dmp-x:hover{background:#e0eef5} }',
      // v1.8.25：三个页签平分整行（flex:1），不再按文字长短各占一块、右边留空
      '#dmp-panel .dmp-tabs{display:flex;gap:0;padding:10px 16px 0;background:#fff}',
      '#dmp-panel .dmp-tab{flex:1 1 0;min-width:0;border:0;background:transparent;color:#5c7284;font:600 13.5px/1 inherit;padding:9px 4px;border-radius:10px;cursor:pointer;text-align:center}',
      '#dmp-panel .dmp-tab.on{background:#e4f6fa;color:#0a5f75}',
      '#dmp-panel .dmp-warn{margin:10px 0 2px;padding:9px 11px;border-radius:10px;background:#fff8e8;border:1px solid #f3e0b0;color:#b45309;font:700 12.5px/1.5 system-ui}',
      '#dmp-panel .dmp-info{width:22px;height:22px;margin:9px 0 0 auto;padding:0;border-radius:50%;border:1px solid #cfe3ee;background:#f6fbfd;color:#3a7f95;font:800 12px/20px system-ui;cursor:pointer}',
      '#dmp-panel .dmp-info.on{background:#0b7f8c;border-color:#0b7f8c;color:#fff}',
      '#dmp-panel .dmp-infocard{margin:10px 0 2px;padding:10px 12px;border-radius:10px;background:#f2fbfe;border:1px solid #d3ecf4}',
      '#dmp-panel .dmp-infotitle{font:800 12.5px/1.5 system-ui;color:#0d2436;margin-bottom:4px}',
      '#dmp-panel .dmp-inforow{font:400 11.5px/1.62 system-ui;color:#3a587f;margin-top:3px}',
      '#dmp-panel .dmp-body{padding:14px 16px 18px;overflow:auto;flex:1 1 auto}',
      '#dmp-panel h4{margin:16px 0 8px;font-size:12.5px;font-weight:800;letter-spacing:.4px;color:#4a6478;text-transform:none}',
      '#dmp-panel h4:first-child{margin-top:2px}',
      '#dmp-panel .dmp-hint{margin:6px 0 0;font-size:12px;color:#5f7688;line-height:1.6}',
      '#dmp-panel .dmp-lead{margin:16px 0 0;font-size:15px;font-weight:800;color:var(--ink);letter-spacing:.01em}',
      '#dmp-panel .dmp-sub{margin:5px 0 0;font-size:12.5px;color:var(--ink3)}',
      '#dmp-panel .dmp-qr{margin:0;width:214px;height:214px;background:#fff;border:1px solid #dbeaf1;border-radius:16px;',
      '  display:flex;align-items:center;justify-content:center;padding:9px;position:relative}',
      '#dmp-panel .dmp-qr svg{width:100%;height:100%;display:block}',
      '#dmp-panel .dmp-qr.dead{filter:grayscale(1) opacity(.42)}',
      '#dmp-panel .dmp-empty{color:#7b8fa1;font-size:12.5px;text-align:center;padding:56px 10px}',
      '#dmp-panel .dmp-ttl{margin:8px 0 0;max-width:252px;text-align:center;font:700 12px/1.5 ui-monospace,Menlo,monospace;color:#0a7a4b;font-variant-numeric:tabular-nums}',
      '#dmp-panel .dmp-ttl.dead{color:#c0271b}',
      '#dmp-panel .dmp-qrnote{margin:5px 0 0;text-align:center;font:600 11.5px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;color:#5a7484}',
      '#dmp-panel .dmp-qrsw{margin:12px auto 0;width:100%;display:flex;justify-content:center}',
      '#dmp-panel .dmp-qrsw.switchable{cursor:pointer;-webkit-tap-highlight-color:transparent}',
      '#dmp-panel .dmp-qrcard{display:flex;flex-direction:column;align-items:center;animation:dmpQrIn .22s ease}',
      '#dmp-panel .dmp-qrcard .dmp-qr{position:relative}',
      '@keyframes dmpQrIn{from{opacity:0;transform:translateX(10px) scale(.985)}to{opacity:1;transform:none}}',
      // v1.8.34：切换条做成分段页签的样子 —— 选中的实心填色、白字，一眼看出现在看的是哪张
      '#dmp-panel .dmp-sidesw{display:flex;justify-content:center;margin:2px 0 0}',
      '#dmp-panel .seg.side{display:flex;gap:0;width:100%;max-width:270px;padding:3px;border:1px solid #cfe3ee;border-radius:12px;background:#f1f8fb}',
      '#dmp-panel .seg.side button{flex:1;height:32px;min-width:0;border:0;border-radius:9px;background:transparent;color:#5a7484;font:700 12.5px/1 system-ui;padding:0 6px}',
      '#dmp-panel .seg.side button.on{background:#0b7f8c;color:#fff;box-shadow:0 2px 8px rgba(11,127,140,.35)}',
      '#dmp-panel .seg.side button:active{transform:scale(.98)}',
      // v1.8.53：手机端「连接」页的两个小按钮（横屏全屏 / 恢复竖屏），同一排、
      // 等宽、不抢「继续使用 DSH」那个主按钮的注意力
      '#dmp-panel .dmp-orient{display:flex;justify-content:center;gap:8px;margin:12px 0 0}',
      '#dmp-panel .dmp-orient .btn{flex:1 1 0;min-width:0;max-width:134px;height:32px}',
      '#dmp-panel .dmp-link{display:flex;gap:8px;align-items:center;margin-top:12px;background:#eef5f9;border:1px solid #dceaf1;border-radius:11px;padding:8px 10px}',
      '#dmp-panel .dmp-link code{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
      '  font:11.5px/1.5 ui-monospace,Menlo,monospace;color:#26485c}',
      '#dmp-panel button.mini{border:1px solid #cfe4ec;background:#fff;color:#0a5f75;font:700 11.5px/1 inherit;padding:6px 9px;border-radius:8px;cursor:pointer}',
      '@media (hover:hover){ #dmp-panel button.mini:hover{background:#eaf7fb} }',
      '#dmp-panel button.primary:not(.btn){display:block;width:100%;margin:14px auto 0;max-width:268px;border:0;cursor:pointer;',
      '  background:linear-gradient(145deg,#2a86a3,#0a5f75);color:#fff;font:800 14.5px/1 inherit;padding:13px 18px;border-radius:13px;',
      '  box-shadow:0 8px 20px rgba(10,95,117,.28)}',
      '#dmp-panel button.primary:not(.btn):disabled{opacity:.6;cursor:default}',
      '#dmp-panel button.ghost{border:0;background:transparent;color:#5f7688;font:700 12px/1 inherit;cursor:pointer;padding:8px}',
      '@media (hover:hover){ #dmp-panel button.ghost:hover{color:#0a5f75} }',
      '#dmp-panel .dmp-center{text-align:center}',
      '#dmp-panel .row{display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid #eaf2f6}',
      '#dmp-panel .row:last-child{border-bottom:0}',
      '#dmp-panel .seg{display:flex;gap:6px;flex-wrap:wrap}',
      '#dmp-panel .seg button{border:1px solid #cfe3ee;background:#f6fbfd;color:#4b6b7d;font:600 12px/1 system-ui;padding:8px 10px;border-radius:9px;cursor:pointer}',
      '#dmp-panel .seg button.on{background:#0b7f8c;border-color:#0b7f8c;color:#fff}',
      '#dmp-panel .seg.sm{gap:5px}',
      '#dmp-panel .seg.sm button{padding:6px 8px;font-size:11.5px}',
      '#dmp-panel .dmp-q{position:relative;display:inline-flex;align-items:center;justify-content:center;width:11px;height:11px;padding:0;border-radius:50%;border:0;background:linear-gradient(145deg,#7fd9e6,#2aa7bb);color:#fff;cursor:help;user-select:none;box-shadow:0 1px 2px rgba(11,127,140,.32);flex:0 0 auto;vertical-align:middle}',
      '#dmp-panel .dmp-q svg{width:7px;height:7px;display:block;pointer-events:none}',
      '#dmp-panel .dmp-q::before{content:"";position:absolute;inset:-9px;border-radius:50%}',
      '@media (hover:hover){ #dmp-panel .dmp-q:hover{filter:brightness(1.08)} }',
      // ---- v1.8.0 视觉提升（统一 token，覆盖上面的旧值） ----
      '#dmp-panel{--ink:#0d2436;--ink2:#43606f;--ink3:#7d93a8;--line:#e3eef4;--line2:#eef6fa;--brand:#1a6fe0;--brand2:#0e8fa8;--soft:#f5f9ff}',
      '#dmp-panel .dmp-card{border-radius:22px;box-shadow:0 30px 80px rgba(6,24,36,.34);animation:dmp-pop .22s cubic-bezier(.22,1.2,.36,1)}',
      '@keyframes dmp-pop{from{opacity:0;transform:translateY(10px) scale(.975)}to{opacity:1;transform:none}}',
      '#dmp-panel .dmp-title{font:800 15px/1.3 system-ui;color:var(--ink);letter-spacing:.01em}',
      '#dmp-panel .dmp-tabs{gap:4px;border-bottom:1px solid var(--line2)}',
      '#dmp-panel .dmp-tab{position:relative;transition:color .16s ease,background .16s ease}',
      '@media (hover:hover){ #dmp-panel .dmp-tab:hover{color:#20455a} }',
      '#dmp-panel .dmp-tab.on::after{content:"";position:absolute;left:12px;right:12px;bottom:-1px;height:2px;border-radius:2px;background:var(--brand)}',
      '#dmp-panel h4{margin:20px 0 6px;font:800 11.5px/1 system-ui;color:var(--ink3);letter-spacing:.1em;text-transform:uppercase;display:flex;align-items:center;gap:5px}',
      '#dmp-panel h4 .dmp-q{align-self:center;margin:0}',
      '#dmp-panel h4::before{content:"";width:3px;height:11px;border-radius:2px;background:linear-gradient(180deg,var(--brand2),var(--brand));flex:0 0 auto}',
      '#dmp-panel h4:first-child{margin-top:8px}',
      '#dmp-panel .dmp-lead{font:800 16.5px/1.35 system-ui;color:var(--ink);letter-spacing:.01em}',
      '#dmp-panel .dmp-sub{margin-top:2px;color:var(--ink3)}',
      '#dmp-panel .dmp-body{padding-bottom:6px}',
      '#dmp-panel .row{border-bottom-color:var(--line2);transition:background .14s ease}',
      '#dmp-panel .name{font:600 13px/1.4 system-ui;color:var(--ink)}',
      '#dmp-panel .meta{font:400 11.5px/1.5 system-ui;color:var(--ink3)}',
      '#dmp-panel button{transition:transform .12s ease,box-shadow .18s ease,background .16s ease,border-color .16s ease}',
      '#dmp-panel button:active{transform:scale(.97)}',
      '#dmp-panel .primary:not(.btn),#dmp-panel .btn.big{background:linear-gradient(145deg,#1f7bf0,#1358c8);border:0;color:#fff;font:800 14px/1.2 system-ui;padding:12px 16px;border-radius:12px;box-shadow:0 12px 24px rgba(26,111,224,.28)}',
      '@media (hover:hover){ #dmp-panel .primary:not(.btn):hover,#dmp-panel .btn.big:hover{box-shadow:0 14px 28px rgba(11,127,140,.34);transform:translateY(-1px)} }',
      '#dmp-panel .mini,#dmp-panel .btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:30px;padding:0 12px;border-radius:9px;border:1px solid var(--line);background:#fff;color:var(--ink2);font:700 12px/1 system-ui;cursor:pointer;transition:background .15s ease,border-color .15s ease,color .15s ease,box-shadow .15s ease}',
      '@media (hover:hover){ #dmp-panel .btn:hover,#dmp-panel .mini:hover{border-color:#c9e2ef;background:#f7fbfd} }',
      '#dmp-panel .btn.primary{background:linear-gradient(145deg,#1f7bf0,#1358c8);border-color:transparent;color:#fff;box-shadow:0 6px 14px rgba(26,111,224,.24)}',
      '#dmp-panel .btn.warn{border-color:#f2cf9a;background:#fff9f0;color:#b45309}',
      '@media (hover:hover){ #dmp-panel .btn.warn:hover{background:#fff4e3} }',
      '#dmp-panel .btn.danger{border-color:#f0c3bd;background:#fff7f6;color:#c0271b}',
      '@media (hover:hover){ #dmp-panel .btn.danger:hover{background:#ffefed} }',
      '#dmp-panel .btn.ghost{border-color:transparent;background:transparent;color:var(--ink3)}',
      '#dmp-panel .dmp-input{flex:1;min-width:0;height:30px;padding:0 10px;border-radius:9px;border:1px solid #dcebf2;background:#fff;font:12.5px/1 system-ui;color:var(--ink);outline:none}',
      '#dmp-panel .dmp-input:focus{border-color:var(--brand);box-shadow:0 0 0 3px rgba(26,111,224,.12)}',
      '#dmp-panel .dmp-input::placeholder{color:#a8bccb}',
      '@media (hover:hover){ #dmp-panel .mini:hover{background:var(--soft);border-color:#bfe4ee} }',
      '#dmp-panel .pill{border-radius:999px;font:700 11.5px/1 system-ui}',
      '#dmp-panel .dmp-link{border:1px solid var(--line);background:var(--soft);border-radius:10px;padding:8px 10px}',
      '#dmp-panel .dmp-link code{font:12px/1.5 ui-monospace,Menlo,monospace;color:var(--ink2);font-variant-numeric:tabular-nums}',
      '#dmp-panel .dmp-ttl{font-variant-numeric:tabular-nums;letter-spacing:.02em}',
      '#dmp-panel .dmp-qr{border-radius:14px;box-shadow:0 10px 24px rgba(6,24,36,.10);border:1px solid var(--line)}',
      '#dmp-panel .dmp-hint{color:var(--ink3)}',
      '#dmp-panel *::-webkit-scrollbar{width:8px;height:8px}',
      '#dmp-panel *::-webkit-scrollbar-thumb{background:#d6e6ee;border-radius:999px}',
      '@media (hover:hover){ #dmp-panel *::-webkit-scrollbar-thumb:hover{background:#bcdfea} }',
      '#dmp-panel *::-webkit-scrollbar-track{background:transparent}',
      // v1.8.28：红点缩小，动效改成「若隐若现」——原来是戳出去的阴影圈（像在闪），
      // 现在改成整颗球自己的透明度轻微呼吸，安静很多。
      // v1.8.36：红点不再带数字，改成「一会大一会小」的缓慢脉冲（1.6s 一轮，
      // 幅度压得很小 0.86↔1.18），安静但有生命感，不抢球的位置。
      '#dmp-w-dot{animation:dmp-breathe 2.6s ease-in-out infinite,dmp-dotpulse 1.6s ease-in-out infinite}',
      '@keyframes dmp-breathe{0%,100%{opacity:1}50%{opacity:.72}}',
      '@keyframes dmp-dotpulse{0%,100%{transform:scale(.86)}50%{transform:scale(1.18)}}',
      '@media (prefers-reduced-motion: reduce){#dmp-w-dot{animation:none}}',
      '#dmp-panel input[type=range]{-webkit-appearance:none;appearance:none;height:18px;background:transparent;cursor:pointer}',
      '#dmp-panel input[type=range]::-webkit-slider-runnable-track{height:4px;border-radius:999px;background:linear-gradient(90deg,#40d0d0,#0b7f8c)}',
      '#dmp-panel input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:14px;margin-top:-5px;border-radius:50%;background:#fff;border:2px solid #0b7f8c;box-shadow:0 2px 6px rgba(6,40,50,.25)}',
      '#dmp-panel input[type=range]::-moz-range-track{height:4px;border-radius:999px;background:#cfe9ef}',
      '#dmp-panel input[type=range]::-moz-range-thumb{width:14px;height:14px;border-radius:50%;background:#fff;border:2px solid #0b7f8c}',
      '#dmp-w-img{transform-origin:50% 100%;transition:transform .34s cubic-bezier(.34,1.56,.64,1),box-shadow .34s ease}',
      '@media (hover:hover){ #dsh-my-phone-widget:hover .dmp-w-img{transform:scale(1.24) translateY(0);box-shadow:0 26px 52px rgba(8,38,56,.38)} }',
      '#dsh-my-phone-widget:active .dmp-w-img{transform:scale(.9)}',
      '#dsh-my-phone-widget{overflow:visible!important}',
      '#dsh-my-phone-widget .dmp-w-img{backface-visibility:hidden}',
      // 消息卡（信笺格式）：左上角级别徽标（NEW 才显示）、中间文案、右下角时间。
      // 三级都上色；容器最多摊开四五张卡，再多就出滚动条。
      '#dmp-panel .feed{display:flex;flex-direction:column;gap:8px;max-height:322px;overflow-y:auto;overscroll-behavior:contain;padding:2px 4px 2px 2px;margin:2px 0 0}',
      '#dmp-panel .feed .it{position:relative;padding:9px 12px 8px 15px;border-radius:12px;background:#fbfdfe;border:1px solid #dceaf2;transition:background .14s ease}',
      // v1.8.22：把旧的左侧 3px 色条加回来。旧版写的是 left:0;top:8px;bottom:8px，卡片有 12px 圆角时
      // 色条会从圆角外面露出来 —— 看着像「错位」。现在让色条内缩进圆角里、上下各留 9px，两端都圆。
      '#dmp-panel .feed .it::before{content:"";position:absolute;left:0;top:9px;bottom:9px;width:3px;border-radius:0 3px 3px 0;background:#cfe3ee}',
      '#dmp-panel .feed .it.p0::before{background:#b8790a}',
      '#dmp-panel .feed .it.p1::before{background:#cf3b2b}',
      '#dmp-panel .feed .it.p2::before{background:#8a9aa6}',
      '#dmp-panel .feed .it .top{display:flex;align-items:center;gap:6px;min-height:16px;line-height:1}',
      // v1.8.26：左上角的事件标签就是一列带色的小标题，不要胶囊背景（用户要求）
      '#dmp-panel .feed .it .tag{display:inline-block;height:auto;padding:0;border-radius:0;background:none;font:800 11px/1.2 system-ui;letter-spacing:.02em;color:#1a6fe0}',
      '#dmp-panel .feed .it .tag.t0{color:#9d6600}',
      '#dmp-panel .feed .it .tag.t1{color:#b8301f}',
      '#dmp-panel .feed .it .tag.t2{color:#6b7c8a}',
      '#dmp-panel .feed .it .new{display:inline-flex;align-items:center;height:15px;padding:0 6px;border-radius:999px;font:800 9px/1 system-ui;letter-spacing:.1em;color:#fff;background:#8a9aa6}',
      '#dmp-panel .feed .it .tx{margin:5px 0 0;font:600 12.5px/1.5 system-ui;color:var(--ink);word-break:break-word}',
      '#dmp-panel .feed .it .tm{margin:4px 0 0;text-align:right;font:400 10.5px/1.4 ui-monospace,Menlo,monospace;color:var(--ink3);font-variant-numeric:tabular-nums}',
      // v1.8.38：三级配色重新拉开 —— 原来 P0 金 #c88a00 / P1 橙 #e06c00 只差一口气，
      // 一眼分不出哪个更要紧。现在 P0 金、P1 红、P2 灰（普通消息不该抢注意力）。
      '#dmp-panel .feed .it.p0{background:#fff9ec;border-color:#ecd092}',
      '#dmp-panel .feed .it.p0 .new{background:#b8790a}',
      '#dmp-panel .feed .it.p1{background:#fff5f2;border-color:#f3c6bc}',
      '#dmp-panel .feed .it.p1 .new{background:#cf3b2b}',
      '#dmp-panel .feed .it.p2{background:#f6f8fa;border-color:#e1e7ec}',
      '#dmp-panel .feed .it.p2 .new{background:#8a9aa6}',
      // 技术动态：只记录、不弹气泡，做成一行一条的浅色小字
      '#dmp-panel .dmp-tech{display:flex;flex-direction:column;gap:5px;margin:2px 0 0}',
      '#dmp-panel .dmp-tech .titem{display:flex;align-items:baseline;gap:8px;padding:6px 10px;border-radius:9px;background:#f7fafc;border:1px solid #e6eff5}',
      '#dmp-panel .dmp-tech .ttext{flex:1;min-width:0;font:500 11.5px/1.45 system-ui;color:#4a6478;word-break:break-word}',
      '#dmp-panel .dmp-tech .ttime{flex:0 0 auto;font:400 10px/1.4 ui-monospace,Menlo,monospace;color:#8fa5b5}',
      '#dmp-panel .dmp-infotip{position:fixed;z-index:2147483647;display:none;width:214px;padding:10px 12px;border-radius:12px;background:#fff;color:var(--ink);border:1px solid #dfeaf1;font:400 11.5px/1.6 system-ui;box-shadow:0 14px 30px rgba(6,24,36,.16);pointer-events:none}',
      '#dmp-panel .dmp-infotip::before{content:"";position:absolute;left:-4px;top:12px;width:7px;height:7px;background:#fff;border-left:1px solid #dfeaf1;border-bottom:1px solid #dfeaf1;transform:rotate(45deg)}',
      '#dmp-panel .pick{width:100%;text-align:left;border:1px solid #cfe4ec;border-radius:8px;padding:7px 9px;background:#fff;color:#0d2130;font:12.5px/1.4 system-ui;cursor:pointer}',
      '@media (hover:hover){ #dmp-panel .pick:hover{border-color:#8fd3e2} }',
      '#dmp-panel .picklist{position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:9;background:#fff;border:1px solid #cfe4ec;border-radius:10px;box-shadow:0 12px 28px rgba(8,38,56,.18);padding:4px;display:none}',
      '#dmp-panel .pickopt{display:block;width:100%;text-align:left;border:0;background:transparent;color:#0d2130;font:12.5px/1.4 system-ui;padding:7px 9px;border-radius:7px;cursor:pointer}',
      '@media (hover:hover){ #dmp-panel .pickopt:hover{background:#f1f9fc} }',
      '#dmp-panel .pickopt.on{background:#e4f6fa;color:#0a5f75;font-weight:700}',
      '#dmp-panel .picklist.up{top:auto;bottom:calc(100% + 4px)}',
      '#dmp-panel .row .grow{flex:1;min-width:0}',
      '#dmp-panel .row .name{font-size:13px;font-weight:700;color:#0d2130;word-break:break-all}',
      '#dmp-panel .row .meta{font-size:11.5px;color:#6b8394;margin-top:2px}',
      '#dmp-panel .pill{display:inline-flex;align-items:center;justify-content:center;height:30px;padding:0 13px;border:1px solid transparent;cursor:pointer;border-radius:9px;font:800 12px/1 system-ui;transition:background .15s ease,color .15s ease,box-shadow .15s ease,transform .1s ease}',
      '#dmp-panel .pill:active{transform:scale(.97)}',
      '#dmp-panel .pill.on{background:#0a7a4b;color:#fff;box-shadow:0 6px 14px rgba(10,122,75,.22)}',
      '#dmp-panel .pill.off{background:#eef4f8;color:#43606f;border-color:#dceaf1}',
      '@media (hover:hover){ #dmp-panel .pill.off:hover{background:#e6eff6} }',
      '#dmp-panel .pill.hot{background:#c0271b;color:#fff;box-shadow:0 6px 14px rgba(192,39,27,.22)}',
      '#dmp-panel .seg{display:flex;gap:5px;flex-wrap:wrap}',
      '#dmp-panel .seg button{display:inline-flex;align-items:center;justify-content:center;height:30px;min-width:44px;border:1px solid #d8e7ee;background:#fff;color:#43606f;font:700 12px/1 system-ui;padding:0 11px;border-radius:9px;cursor:pointer;transition:background .14s ease,border-color .14s ease,color .14s ease,transform .1s ease}',
      '#dmp-panel .seg button:active{transform:scale(.97)}',
      '#dmp-panel .seg button.on{background:#e4f6fa;border-color:#a8d9e5;color:#0a5f75}',
      // v1.8.57：返回键误触提示。跟面板同层（都是 2147483647），居中靠下，
      // 2.5 秒自己淡出；不挡任何点击（pointer-events:none）。
      '.dmp-toast{position:fixed;left:50%;bottom:calc(28px + env(safe-area-inset-bottom,0px));z-index:2147483647;',
      '  transform:translateX(-50%);max-width:min(78vw,420px);padding:10px 16px;border-radius:999px;',
      '  background:rgba(10,26,38,.92);color:#fff;font:700 13px/1.5 system-ui,-apple-system,"PingFang SC",sans-serif;',
      '  text-align:center;pointer-events:none;display:none;opacity:0;transition:opacity .22s ease;',
      '  box-shadow:0 12px 30px rgba(6,24,36,.3)}',
    ].join('\n')
    document.documentElement.appendChild(st)
  }

  // ---------- 面板 ----------
  function h(tag, props, kids) {
    var n = document.createElement(tag)
    if (props)
      Object.keys(props).forEach(function (k) {
        if (k === 'class') n.className = props[k]
        else if (k === 'text') n.textContent = props[k]
        else if (k === 'html') n.innerHTML = props[k]
        else if (k === 'style') n.style.cssText = props[k]
        else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2).toLowerCase(), props[k])
        else if (props[k] !== undefined && props[k] !== null) n.setAttribute(k, props[k])
      })
    ;(kids || []).forEach(function (c) {
      if (!c) return
      n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c)
    })
    return n
  }

  function post(action, body, done) {
    try {
      fetch(API + '/' + action, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-myphone-panel': '1' },
        credentials: 'same-origin',
        body: JSON.stringify(body || {}),
      })
        .then(function (r) {
          return r && r.ok ? r.json() : null
        })
        .then(function (json) {
          if (json) {
            data = json
            paint()
            if (panel) panel.render()
          }
          if (done) done(json)
        })
        .catch(function (e) {
          if (done) done(null, e)
        })
    } catch (e) {
      if (done) done(null, e)
    }
  }

  function hhmm(at) {
    if (!at) return ''
    var d = new Date(at)
    var p2 = function (n) {
      return n < 10 ? '0' + n : String(n)
    }
    return p2(d.getHours()) + ':' + p2(d.getMinutes())
  }

  function createPanel() {
    ensureCss()
    var tab = 'connect'
    var logOpen = false
    // v1.8.33：「连接」页的两张二维码卡片，哪一张在前。'' = 自动（有局域网就用局域网）
    var qrSide = ''
    var ticker = 0
    // v1.8.57：面板开着时自己压一条历史，专门用来接住手机的返回键（第一下只关面板）。
    var panelOwn = false
    var root = h('div', { id: 'dmp-panel' })
    root.style.display = 'none'
    var back = h('div', { class: 'dmp-back', onclick: close })
    var body = h('div', { class: 'dmp-body' })
    var tabsBar = h('div', { class: 'dmp-tabs' })
    var heading = h('div', { class: 'dmp-title' })
    var dismiss = h('button', { class: 'dmp-x', text: '×', onclick: close })
    var toggleLanguage = h('button', {
      class: 'dmp-lang', type: 'button',
      style: 'flex:none;min-width:40px;min-height:34px;border:1px solid #aed8df;border-radius:10px;background:#eefafd;color:#075a70;font-size:14px;font-weight:600;cursor:pointer',
      onclick: function () {
        language = bi('en', 'zh')
        try { window.localStorage.setItem(localeKey, language) } catch (_) { /* in memory only */ }
        hideInfo()
        updateHeader()
        render()
      },
    })
    function updateHeader() {
      root.setAttribute('lang', language === 'zh' ? 'zh-CN' : 'en')
      heading.textContent = bi('手机连接', 'Phone connection')
      heading.style.minWidth = '0'
      heading.style.overflowWrap = 'anywhere'
      toggleLanguage.textContent = bi('EN', '中')
      toggleLanguage.title = bi('切换到英文', 'Switch to Chinese')
      toggleLanguage.setAttribute('aria-label', toggleLanguage.title)
      dismiss.title = bi('关闭', 'Close')
      dismiss.setAttribute('aria-label', dismiss.title)
      if (el) el.setAttribute('aria-label', bi('手机扫码连接 DSH', 'Scan to connect to DSH'))
    }
    updateHeader()
    var card = h('div', { class: 'dmp-card' }, [
      h('div', { class: 'dmp-head' }, [
        h('img', { src: ICON, alt: '' }),
        heading, toggleLanguage, dismiss,
      ]),
      tabsBar,
      body,
    ])
    root.appendChild(back)
    root.appendChild(card)
    document.documentElement.appendChild(root)

    function close() {
      // v1.8.29：关面板也要落「已读」。用户的正常路径是「点开 → 进消息/日志 → 看完点 × 关掉」，
      // 全程没离开读页，所以原来那条「离开读页才 markFeedSeen」的规则一次都没触发过 ——
      // 这就是「NEW 和红点消不掉」的直接原因。
      if (tab === 'feed' || tab === 'advanced') markFeedSeen()
      root.style.display = 'none'
      clearInterval(ticker)
      ticker = 0
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('dsh-my-phone:closepanel', close)
      // v1.8.57：面板自己压了一条历史（用来接住返回键）。不是从返回键关的话，
      // 得把那条历史弹掉，否则每开关一次面板就多一条，用户连按返回要点好几下才离开。
      if (panelOwn && !closingFromBack) {
        panelOwn = false
        popOwnEntry()
      }
      panelOwn = false
    }
    function onKey(ev) {
      if (ev.key === 'Escape') close()
    }
    function open(initialTab) {
      resetExit()
      hideBubble()
      hideInfo()
      root.style.display = 'flex'
      tab = initialTab === 'feed' ? 'feed' : 'connect'
      render()
      // 打开时如果手里那张已经过期（或压根没有），自动补一张；页面开着期间不再自动轮换
      try {
        var exp = data && data.ticketExpiresAt ? Number(data.ticketExpiresAt) : 0
        if (tab === 'connect' && !remote && data && qrSides().length && (!exp || exp <= Date.now()) &&
            !(data.deviceList || []).some(function (device) { return device.trusted })) post('ticket', {})
      } catch (e) {
        /* 忽略 */
      }
      refresh()
      clearInterval(ticker)
      ticker = setInterval(tickTtl, 1000)
      document.addEventListener('keydown', onKey)
      window.addEventListener('dsh-my-phone:closepanel', close)
      // v1.8.57：面板开着时压一条历史，返回键第一下只关面板（第 4 条）
      if (!panelOwn && histReady()) {
        panelOwn = true
        pushSentinel()
      }
    }

    // 每秒只需要更新卡片下面那行「m:ss 后失效」—— 以前是整块 render() 重建 DOM，
    // 为了几个数字把整个面板拆了重搭，纯浪费。
    function tickTtl() {
      if (typeof document !== 'undefined' && document.hidden) return
      if (!body) return
      var els = body.querySelectorAll ? body.querySelectorAll('.dmp-ttl') : []
      if (!els || !els.length) return
      var left = ttlLeft()
      if (left <= 0) {
        // 到点了才需要整块重画（把二维码变灰 + 文案换成「已失效」）
        for (var i = 0; i < els.length; i += 1) {
          if (String(els[i].className || '').indexOf('dead') < 0) {
            render()
            return
          }
        }
        return
      }
      var txt = leftText(left)
      for (var j = 0; j < els.length; j += 1) {
        if (els[j].textContent !== txt) els[j].textContent = txt
      }
    }

    function tabBtn(key, label) {
      return h('button', {
        class: 'dmp-tab' + (tab === key ? ' on' : ''),
        text: label,
        onclick: function () {
          var wasReadTab = tab === 'feed' || tab === 'advanced'
          var isReadTab = key === 'feed' || key === 'advanced'
          tab = key
          // v1.8.22：改在**离开**消息页时落「已读」。这样刚点进来还能看见哪些卡是新的，
          // 走开再回来 NEW 才消失（红点一并清掉）。
          if (wasReadTab && !isReadTab) markFeedSeen()
          render()
        },
      })
    }

    function renderTabs() {
      tabsBar.textContent = ''
      // v1.8.25：三个页签把一整行占满（各占 1/3），「连接」放正中间 ——
      // 它是最常点的那个，居中比靠左更好按；打开面板默认就落在「连接」。
      tabsBar.appendChild(tabBtn('feed', bi('消息/日志', 'Activity')))
      tabsBar.appendChild(tabBtn('connect', bi('连接', 'Connect')))
      tabsBar.appendChild(tabBtn('advanced', bi('高级', 'Advanced')))
    }

    // ---- v1.8.34：「连接」页两张二维码卡片（局域网 / 外出）--------------------
    // 局域网 / 外出共用同一张一次性票据，只是 base 不同（服务端一次给两张 SVG）。
    //  · 只开了一个连接就只出一张（不出切换条）；两个都关 → 提示去高级页开
    //  · 默认给局域网（快），出门才切外出
    //  · 倒计时单独一行贴在码下面，适用条件单独一行 —— 不再挤成一大截绿字
    //  · 复制前先回读一次快照：票过期就先换一张，绝不把旧地址塞进剪贴板
    function qrSides() {
      var out = []
      if (data && data.lanEnabled) out.push('lan')
      if (data && data.tunnelEnabled) out.push('tun')
      return out
    }
    function curSide() {
      var list = qrSides()
      if (qrSide && list.indexOf(qrSide) >= 0) return qrSide
      return list[0] || ''
    }
    function qrSvgOf(side) {
      if (side === 'lan') return data && data.qrSvgLan ? String(data.qrSvgLan) : ''
      return data && data.qrSvg ? String(data.qrSvg) : ''
    }
    function pairUrlOf(side) {
      if (side === 'lan') return data && data.lanPairUrl ? String(data.lanPairUrl) : ''
      return data && data.pairUrl ? String(data.pairUrl) : ''
    }
    // 适用条件（短句），放在标题下面一行
    function sideNote(side) {
      if (side === 'lan') return bi('手机和电脑需在同一网络', 'Use the same network on both devices.')
      return bi('可跨网络连接，由 Cloudflare 中继', 'Works across networks via Cloudflare.')
    }
    // 倒计时单独成行：m:ss 后失效
    function leftText(left) {
      var mm = Math.floor(left / 60000)
      var ss = Math.floor((left % 60000) / 1000)
      return mm + ':' + (ss < 10 ? '0' + ss : ss) + bi(' 后失效', ' remaining')
    }
    function ttlLeft() {
      return data && data.ticketExpiresAt ? Math.max(0, data.ticketExpiresAt - Date.now()) : 0
    }
    // 「复制」不照抄屏幕上那串旧地址：先回读一次快照，票还在就复制最新地址，
    // 票过期就先换一张再复制（点它的人要的是「现在能用的」）。
    function copyFreshPair(side, btn) {
      var old = btn ? String(btn.textContent || bi('复制', 'Copy')) : ''
      function say(t) {
        if (btn && !document.contains(btn)) return showToast(t)
        if (!btn) return
        btn.textContent = t
        setTimeout(function () {
          try {
            btn.textContent = old
          } catch (e) {
            /* 忽略 */
          }
        }, 1400)
      }
      if (btn) btn.disabled = true
      fetch(API, { headers: { 'x-myphone-panel': '1' }, credentials: 'same-origin' })
        .then(function (r) {
          return r && r.ok ? r.json() : null
        })
        .then(function (json) {
          if (json) {
            data = json
            var exp = Number(json.ticketExpiresAt || 0)
            var u = side === 'lan' ? json.lanPairUrl || json.lanUrl : json.pairUrl
            if (exp > Date.now() && u) {
              return copyText(String(u)).then(function (ok) {
                if (btn) btn.disabled = false
                if (panel) panel.render()
                say(ok ? bi('已复制', 'Copied') : bi('复制失败', 'Copy failed'))
              })
            }
          }
          post('ticket', {}, function (nj) {
            var u2 = nj ? (side === 'lan' ? nj.lanPairUrl || nj.lanUrl : nj.pairUrl) : ''
            if (btn) btn.disabled = false
            if (!u2) return say(bi('生成失败', 'Could not create link'))
            copyText(String(u2)).then(function (ok) { say(ok ? bi('已复制新链接', 'New link copied') : bi('复制失败', 'Copy failed')) })
          })
        })
        .catch(function () {
          if (btn) btn.disabled = false
          say(bi('复制失败', 'Copy failed'))
        })
    }
    // 一张卡：二维码 + 倒计时。过期就变灰并盖「已失效」
    function qrCard(side) {
      var svg = qrSvgOf(side)
      var left = ttlLeft()
      var paired = (data.deviceList || []).filter(function (d) { return d.trusted })
      if (!svg || (left <= 0 && paired.length)) {
        if (!paired.length) return h('div', { class: 'dmp-empty', text: bi('暂无二维码', 'No QR code yet') })
        var last = paired.slice().sort(function (a,b) { return (b.lastSeen || 0) - (a.lastSeen || 0) })[0]
        return h('div',{class:'dmp-paired',style:'text-align:center;padding:20px 12px;border:1px solid #b6e5db;border-radius:16px;background:#eefbf7;overflow-wrap:anywhere'},[
          h('div',{style:'font-size:18px;font-weight:700;color:#086753',text:bi('✓ 已配对设备 · ','✓ Paired devices · ') + paired.length}),
          h('p',{text:(last.note || last.label || bi('设备','Device')) + (last.lastSeen ? bi(' · 最近访问 ',' · Last seen ') + hhmm(last.lastSeen) : '')}),
          h('div',{class:'dmp-hint',text:bi('如需添加设备，请生成新的二维码。','Create a new QR code to pair another device.')})])
      }
      var box = h('div', { class: 'dmp-qr' + (left <= 0 ? ' dead' : '') })
      box.innerHTML = svg
      var cap = h('p', {
        class: 'dmp-ttl' + (left <= 0 ? ' dead' : ''),
        'data-side': side,
        text: left > 0 ? leftText(left) : bi('二维码已失效', 'QR code expired'),
      })
      return h('div', { class: 'dmp-qrcard ' + side }, [box, cap])
    }
    // 卡片切换：点一下卡片 / 点上面的切换条都能换
    function switchSide() {
      var list = qrSides()
      if (list.length < 2) return
      var cur = curSide()
      qrSide = list[(list.indexOf(cur) + 1) % list.length]
      render()
    }
    // 切换条做成「两个页签」的样子：选中的实心填色，一眼看出现在看的是哪张
    function sideSwitch() {
      var list = qrSides()
      if (list.length < 2) return null
      var cur = curSide()
      var seg = h('div', { class: 'seg side' })
      ;[
        ['lan', bi('局域网连接', 'Local network')],
        ['tun', bi('外出连接', 'Remote access')],
      ].forEach(function (kv) {
        if (list.indexOf(kv[0]) < 0) return
        seg.appendChild(
          h('button', {
            class: cur === kv[0] ? 'on' : '',
            text: kv[1],
            onclick: function (ev) {
              try {
                ev.stopPropagation()
              } catch (e) {
                /* 忽略 */
              }
              if (curSide() === kv[0]) return
              qrSide = kv[0]
              render()
            },
          }),
        )
      })
      return seg
    }
    // 两个连接都关着：不给一张假码，直接把人送去高级页开
    function noneOpenPane() {
      return [
        h('p', { class: 'dmp-lead dmp-center', text: bi('未开启访问', 'Access is off') }),
        h('p', { class: 'dmp-hint dmp-center', text: bi('请开启局域网或外网访问。', 'Enable local or remote access.') }),
        h('button', {
          class: 'primary',
          text: bi('前往高级设置', 'Open advanced settings'),
          onclick: function () {
            tab = 'advanced'
            render()
          },
        }),
      ]
    }

    // v1.8.53：手机端横竖屏开关。iOS Safari / 微信 XWEB 不支持方向锁 ——
    // 锁不住就只进全屏。v1.8.60：不再猜「到底横没横过去」（XWEB 的 angle 常年是 0，
    // 三个口径都不可靠），只看全屏本身成不成，然后统一给一句 3 秒提示。
    function orientBtns() {
      function fullEl() {
        return document.fullscreenElement || document.webkitFullscreenElement || null
      }
      function so() {
        if (typeof screen === 'undefined' || !screen) return null
        return screen.orientation || screen.webkitOrientation || screen.mozOrientation || null
      }
      // 只有标准接口，试一次就罢：微信 XWEB 连这个方法都不给，给了也 reject。
      function lockOri(land) {
        var o = so()
        if (!o || typeof o.lock !== 'function') return
        try {
          var r = o.lock(land ? 'landscape' : 'portrait')
          if (r && typeof r.catch === 'function') r.catch(function () {})
        } catch (e) {
          /* 不支持就算了 */
        }
      }
      // 全屏：documentElement → body，标准名 → webkit 前缀，任一成功算成功。
      function fullOn(el) {
        if (!el) return null
        var fn = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen
        if (typeof fn !== 'function') return null
        try {
          return fn.call(el, { navigationUI: 'hide' })
        } catch (e) {
          try {
            return fn.call(el)
          } catch (e2) {
            return null
          }
        }
      }
      var OK_MSG = bi('横屏全屏成功', 'Landscape full screen enabled')
      var FAIL_MSG = bi('此浏览器不支持横屏或未授权', 'Landscape mode is unavailable or not allowed.')
      // 等方向真的变过来再下结论（最多 700ms）：
      // 微信 XWEB 全屏能进、锁却静默失败，只看「全屏成不成」会误报成功。
      function reLock(land) {
        lockOri(land)
        var want = land ? 'landscape' : 'portrait'
        var done = false
        var tm = null
        var fin = function (ok) {
          if (done) return
          done = true
          if (tm) {
            try {
              clearTimeout(tm)
            } catch (e) {
              /* 忽略 */
            }
            tm = null
          }
          showToast(ok ? OK_MSG : FAIL_MSG, 3000)
        }
        var isLand = function () {
          try {
            if (window.innerWidth && window.innerHeight) return window.innerWidth > window.innerHeight
          } catch (e) {
            /* 忽略 */
          }
          return false
        }
        try {
          if (window.matchMedia) {
            var mq = window.matchMedia('(orientation: ' + want + ')')
            if (mq && mq.matches) {
              fin(true)
              return
            }
            if (mq && typeof mq.addEventListener === 'function') {
              var on = function () {
                if (mq.matches) fin(true)
              }
              mq.addEventListener('change', on)
              tm = setTimeout(function () {
                try {
                  mq.removeEventListener('change', on)
                } catch (e) {
                  /* 忽略 */
                }
                fin(mq.matches)
              }, 700)
              return
            }
          }
        } catch (e) {
          /* 忽略 */
        }
        tm = setTimeout(function () {
          fin(isLand())
        }, 700)
      }
      function goFull(land) {
        if (fullEl()) {
          reLock(land)
          return
        }
        var ok = function () {
          // 全屏进去了再补锁一次（有的内核要求先进全屏才受理）
          reLock(land)
        }
        var fail = function () {
          showToast(FAIL_MSG, 3000)
        }
        var p = fullOn(document.documentElement) || fullOn(document.body)
        if (!p) {
          fail()
          return
        }
        if (typeof p.then === 'function') {
          p.then(ok, function () {
            // 标准接口被拒：再试一次 body + webkit 前缀
            var p2 = fullOn(document.body)
            if (p2 && typeof p2.then === 'function') p2.then(ok, fail)
            else if (p2) ok()
            else fail()
          })
        } else {
          ok()
        }
      }
      function backPortrait() {
        var o = so()
        try {
          if (o && typeof o.unlock === 'function') o.unlock()
          else lockOri(false)
        } catch (e) {
          /* 忽略 */
        }
        if (!fullEl()) {
          showToast(bi('已经是竖屏了', 'Already in portrait mode'), 3000)
          return
        }
        var done = function () {
          showToast(bi('已恢复竖屏', 'Portrait mode restored'), 3000)
        }
        try {
          var fn = document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen
          var p = fn && fn.call(document)
          if (p && typeof p.then === 'function') p.then(done, done)
          else done()
        } catch (e) {
          done()
        }
      }
      // 用户要求：点「横屏全屏 / 恢复竖屏」之前先把我们自己的弹窗关掉 ——
      // 否则转屏后那块贴底抽屉还按旧尺寸摊在屏幕上，正好压住刚露出来的输入框。
      // 关面板是同步的，仍在这次点击手势里，不影响全屏接口对「用户手势」的要求。
      function shrinkPanel() {
        try {
          if (panel && panel.isOpen && panel.isOpen()) panel.close()
        } catch (e) {
          /* 关不掉就算了，别把全屏也带崩 */
        }
      }
      return h('div', { class: 'dmp-orient' }, [
        h('button', {
          class: 'btn',
          text: bi('横屏全屏', 'Landscape'),
          onclick: function () {
            shrinkPanel()
            goFull(true)
          },
        }),
        h('button', {
          class: 'btn',
          text: bi('恢复竖屏', 'Portrait'),
          onclick: function () {
            shrinkPanel()
            backPortrait()
          },
        }),
      ])
    }

    function connectPane() {
      var out = []
      if (remote) {
        var d = remote.device || {}
        // 用户要求：横屏全屏 / 恢复竖屏 / 继续使用 DSH 三个按钮放到「这台手机已连上这台电脑」
        // 上面，方便看和点（下面这些是只读信息，不急着看）
        out.push(orientBtns())
        out.push(
          h('button', {
            class: 'primary',
            text: bi('继续使用 DSH', 'Back to DSH'),
            onclick: function () {
              close()
            },
          }),
        )
        out.push(h('p', { class: 'dmp-lead dmp-connectivity', text: connectionText() }))
        out.push(
          h('p', {
            class: 'dmp-sub',
            text: (d.note ? d.note + '（' + d.label + '）' : d.label || bi('设备', 'Device')) + (d.trusted ? bi(' · 已信任', ' · Trusted') : bi(' · 未信任', ' · Not trusted')),
          }),
        )
        out.push(h('div', { class: 'dmp-hint', text: bi('请在电脑端管理连接和设备。', 'Manage connections and devices on your computer.') }))
        out.push(
          h('div', { class: 'dmp-link' }, [
            h('code', { text: String(location.href) }),
            h('button', {
              class: 'btn',
              text: bi('复制', 'Copy'),
              onclick: function () {
                copyText(String(location.href)).then(copyFeedback)
              },
            }),
          ]),
        )
        return out
      }

      if (!qrSides().length) return noneOpenPane()

      var side = curSide()
      var sw = sideSwitch()
      if (sw) out.push(h('div', { class: 'dmp-sidesw' }, [sw]))
      // 卡片区：整块可点，点了就切到另一张（只有一张时不可点）
      out.push(
        h(
          'div',
          {
            class: 'dmp-qrsw' + (sw ? ' switchable' : ''),
            onclick: function () {
              switchSide()
            },
          },
          [qrCard(side)],
        ),
      )
      var left = ttlLeft()
      var hasTicket = Boolean(qrSvgOf(side) && left > 0)
      if (hasTicket) out.push(h('p', { class: 'dmp-lead dmp-center', text: bi('用手机扫码，勿分享二维码或链接', 'Scan with your phone. Never share the code or link.') }))
      if (hasTicket || !(data.deviceList || []).some(function (d) { return d.trusted })) out.push(h('p', { class: 'dmp-qrnote dmp-center', text: sideNote(side) }))
      var onlyUrl = pairUrlOf(side)
      if (onlyUrl && hasTicket) {
        out.push(
          h('div', { class: 'dmp-link' }, [
            h('code', { text: onlyUrl }),
            h('button', {
              class: 'btn',
              text: bi('复制', 'Copy'),
              onclick: function (ev) {
                copyFreshPair(side, ev.currentTarget)
              },
            }),
          ]),
        )
      }
      out.push(
        h('button', {
          class: 'primary',
          text: hasTicket ? bi('更换二维码', 'Replace QR code') : bi('生成二维码', 'Create QR code'),
          onclick: function (ev) {
            var b = ev.currentTarget
            b.disabled = true
            b.textContent = bi('正在生成…', 'Creating…')
            post('ticket', {}, function (result) {
              b.disabled = false
              b.textContent = hasTicket ? bi('更换二维码', 'Replace QR code') : bi('生成二维码', 'Create QR code')
              if (!result || !qrSvgOf(side)) showToast(bi('二维码暂不可用，请检查连接设置', 'QR code unavailable. Check connection settings.'))
            })
          },
        }),
      )
      out.push(
        h('div', { class: 'dmp-center' }, [
          h('button', {
            class: 'ghost',
            text: bi('重置悬浮球位置', 'Reset floating button position'),
            onclick: function () {
              resetPos()
              close()
            },
          }),
        ]),
      )
      return out
    }

    // 一行开关，行尾可以带一个「！」说明图标（v1.8.25：入口那块的两句说明
    // 从大标题上挪到这里，贴着手边更好看到）
    function switchRowI(label, sub, tip, on, onToggle) {
      var head = h('div', { class: 'name', style: 'display:flex;align-items:center;gap:5px', text: label })
      if (tip) head.appendChild(qIcon(tip))
      return h('div', { class: 'row' }, [
        h('div', { class: 'grow' }, [head, sub ? h('div', { class: 'meta', text: sub }) : null]),
        h('button', { class: 'pill ' + (on ? 'on' : 'off'), text: on ? bi('已开启', 'On') : bi('已关闭', 'Off'), onclick: onToggle }),
      ])
    }

    function segRow(label, hint, key, current, choices) {
      var seg = h('div', { class: 'seg sm', style: 'flex:0 0 auto' })
      choices.forEach(function (m) {
        seg.appendChild(
          h('button', {
            class: current === m ? 'on' : '',
            text: m === 0 ? bi('不关', 'Never') : m + bi(' 分', ' min'),
            onclick: function () {
              post('autooff', { key: key, minutes: m })
            },
          }),
        )
      })
      // 用户要求：标题一行、按钮独占一排、说明放最下面（挤成两栏时说明被压成窄条折成一堆）
      return h('div', { style: 'padding:2px 0 10px;border-bottom:1px solid #eaf2f6' }, [
        h('div', { class: 'name', style: 'margin-bottom:6px', text: label }),
        seg,
        h('div', { class: 'meta', style: 'margin-top:6px;line-height:1.55', text: hint }),
      ])
    }

    // 「！」小圆标：鼠标放上去在旁边弹一条说明（同一个东西 h4i() 和开关行都用）
    function qIcon(tip) {
      var icon = h('span', { class: 'dmp-q', title: '' })
      icon.innerHTML =
        '<svg viewBox="0 0 12 12" aria-hidden="true">' +
        '<rect x="4.6" y="2" width="2.8" height="5.1" rx="1.4" fill="#fff"/>' +
        '<circle cx="6" cy="9.4" r="1.5" fill="#fff"/>' +
        '</svg>'
      icon.setAttribute('role', 'button')
      icon.setAttribute('tabindex', '0')
      icon.setAttribute('aria-label', tip)
      function toggleInfo() {
        if (infoEl && infoEl.style.display === 'block' && infoEl.textContent === tip) hideInfo()
        else showInfo(tip, icon)
      }
      icon.addEventListener('click', toggleInfo)
      icon.addEventListener('blur', hideInfo)
      icon.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggleInfo() }
      })
      icon.addEventListener('pointerenter', function (event) {
        if (event.pointerType === 'touch') return
        showInfo(tip, icon)
      })
      icon.addEventListener('pointerleave', function () {
        hideInfo()
      })
      return icon
    }

    // 带「！」的区块标题：鼠标放上去在图标旁边弹一条小气泡说明
    function h4i(title, tip) {
      var row = h('h4', { style: 'display:flex;align-items:center;gap:6px' })
      row.appendChild(document.createTextNode(title))
      if (tip) row.appendChild(qIcon(tip))
      return row
    }

    // 没有说明的区块标题（v1.8.25：入口这条整块说明挪到两个开关行上去了）
    function h4p(title) {
      return h('h4', { style: 'display:flex;align-items:center;gap:6px', text: title })
    }

    var infoEl = null
    function showInfo(text, anchor) {
      if (!infoEl) {
        infoEl = h('div', { class: 'dmp-infotip' })
        root.appendChild(infoEl)
      }
      infoEl.textContent = text
      infoEl.style.display = 'block'
      var r = anchor.getBoundingClientRect()
      var w = 214
      var left = Math.min(Math.max(8, r.right + 10), Math.max(8, window.innerWidth - w - 10))
      var top = Math.min(Math.max(8, r.top - 2), Math.max(8, window.innerHeight - infoEl.offsetHeight - 12))
      if (top + 90 > window.innerHeight) top = Math.max(8, r.top - 8 - infoEl.offsetHeight)
      infoEl.style.left = left + 'px'
      infoEl.style.top = top + 'px'
    }
    function hideInfo() {
      if (infoEl) infoEl.style.display = 'none'
    }



    // Electron 里 window.prompt / confirm 是被禁的（调用会直接抛错），所以备注用行内输入、
    // 删除用「再点一次」确认，全部自己画。
    var editId = null
    var editText = ''
    var delArm = { id: '', at: 0 }
    // v1.8.31：「删除所有设备凭证」的二次确认计时（4 秒内再点才生效）
    var delAllArm = 0

    function deviceRows() {
      var list = data && Array.isArray(data.deviceList) ? data.deviceList : []
      var out = []
      if (!list.length) return [h('div', { class: 'dmp-hint', text: bi('暂无已配对设备', 'No paired devices') })]
      list.forEach(function (d) {
        var name = (d.note ? d.note + '（' + d.label + '）' : d.label) || bi('设备', 'Device')
        var row = h('div', { class: 'row' }, [
          h('div', { class: 'grow', style: 'flex:1;min-width:0' }, [
            h('div', {
              class: 'name',
              style: 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis',
              text: name,
            }),
            h('div', { class: 'meta', text: (d.trusted ? bi('已信任', 'Trusted') : bi('未信任', 'Not trusted')) + (d.lastSeen ? bi(' · 最近 ', ' · Last seen ') + hhmm(d.lastSeen) : '') }),
          ]),
        ])
        // 按钮组必须先建（原来声明在 if 分支后面，备注一进编辑态就 ReferenceError → 整页被清空）
        var actions = h('div', { style: 'display:flex;align-items:center;gap:6px;flex:0 0 auto' })
        row.appendChild(actions)
        if (editId === d.id) {
          // 编辑态：名字占一行，输入框 + 保存/取消 另起一行占满宽度
          actions.style.display = 'none'
          var input = h('input', {
            value: editText,
            maxlength: '24',
            placeholder: bi('设备备注', 'Device nickname'),
            class: 'dmp-input',
          })
          input.addEventListener('input', function (ev) {
            editText = ev.target.value
          })
          input.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter') {
              post('device', { id: d.id, note: editText })
              editId = null
            } else if (ev.key === 'Escape') {
              editId = null
              render()
            }
          })
          setTimeout(function () {
            try {
              input.focus()
            } catch (e) {
              /* 忽略 */
            }
          }, 0)
          input.style.flex = '1 1 auto'
          input.style.minWidth = '0'
          out.push(row)
          out.push(
            h('div', { style: 'display:flex;align-items:center;gap:6px;margin:-2px 0 10px' }, [
              input,
              h('button', {
                class: 'btn primary',
                text: bi('保存', 'Save'),
                onclick: function () {
                  post('device', { id: d.id, note: editText })
                  editId = null
                },
              }),
              h('button', {
                class: 'btn ghost',
                text: bi('取消', 'Cancel'),
                onclick: function () {
                  editId = null
                  render()
                },
              }),
            ]),
          )
          return
        }
        actions.appendChild(
          h('button', {
            class: 'btn',
            text: bi('备注', 'Edit'),
            onclick: function () {
              editId = d.id
              editText = d.note || ''
              render()
            },
          }),
        )
        actions.appendChild(
          h('button', {
            class: 'btn ' + (d.trusted ? 'warn' : 'primary'),
            text: d.trusted ? bi('断开', 'Disconnect') : bi('信任', 'Trust'),
            onclick: function () {
              post('device', { id: d.id, trusted: !d.trusted })
            },
          }),
        )
        var armed = delArm.id === d.id && Date.now() - delArm.at < 4000
        actions.appendChild(
          h('button', {
            class: 'btn danger',
            text: armed ? bi('再点一次', 'Confirm') : bi('删除', 'Remove'),
            style: armed ? 'background:#ffe2dd;border-color:#e8a49b' : '',
            onclick: function () {
              if (!armed) {
                delArm = { id: d.id, at: Date.now() }
                render()
                return
              }
              delArm = { id: '', at: 0 }
              post('device', { id: d.id, remove: true })
            },
          }),
        )
        out.push(row)
      })
      out.push(
        h('div', { class: 'dmp-hint', text: list.length + ' / ' + ((data && data.maxDevices) || 8) + bi(' 台 · 断开后需重新扫码', ' devices · Scan again after disconnecting.') }),
      )
      return out
    }

    function feedRows() {
      // data.feed 是对象（pending/human/tech），这里用摊平后的列表 —— 见 feedItems()
      var feed = feedItems()
      // 时间倒序（最新的在最上面）；没有 at 的老数据排最后
      feed = feed.slice().sort(function (a, b) {
        return (Number(b && b.at) || 0) - (Number(a && a.at) || 0)
      })
      var out = []
      if (!feed.length) {
        out.push(
          h('div', {
            class: 'dmp-hint',
            text: bi('暂无消息', 'No messages yet'),
            style:
              'margin:2px 0 4px;padding:14px 12px;text-align:center;border:1px dashed #d9e8f0;border-radius:10px;background:#fbfdfe',
          }),
        )
      }
      // 超过四五条左右就滚动（.feed 的 max-height 卡在 5 张卡的高度）
      var wrap = h('div', { class: 'feed' })
      feed.forEach(function (it) {
        var lv = Number(it.level)
        if (lv !== 0 && lv !== 1) lv = 2
        var kids = []
        // v1.8.25：事件标签从右下角搬到左上角，当信笺的 title（用户说「这个是每条
        // 消息都有的，都有的就放左上角当 title」）；NEW 徽标紧跟在 title 后面。
        var top = []
        top.push(h('span', { class: 'tag t' + lv, text: kindLabel(it.kind) }))
        if (Number(it.at) > feedSeen) top.push(h('span', { class: 'new', text: 'NEW' }))
        kids.push(h('div', { class: 'top' }, top))
        kids.push(h('div', { class: 'tx', text: it.text || '' }))
        // 右下角只留时间（类型已经在左上角了，不重复说两遍）
        kids.push(h('div', { class: 'tm', text: hhmm(it.at) }))
        wrap.appendChild(h('div', { class: 'it p' + lv }, kids))
      })
      if (feed.length) out.push(wrap)
      return out
    }

    // 技术动态只展示在日志页，不进入气泡队列或红点。
    function techRows() {
      // v1.8.29：手机端快照在 remote 里，data 为 null —— 这里也要认 remote
      var src = data || remote
      var techList = src && src.feed && Array.isArray(src.feed.tech) ? src.feed.tech : []
      if (!techList.length) return []
      var out = [
        h('div', {
          class: 'dmp-hint',
          style: 'margin:10px 0 4px',
          text: bi('技术动态 · 仅记录', 'Technical events · Log only'),
        }),
      ]
      var wrap = h('div', { class: 'dmp-tech' })
      techList.slice(0, 12).forEach(function (t) {
        wrap.appendChild(
          h('div', { class: 'titem' }, [
            h('span', { class: 'ttext', text: t.text || '' }),
            // 时间 · 事件类型 ·（合并了几次）。类型名走 kindLabel()，跟气泡卡片里的说法一致，
            // 不会再出现「同一条动态，气泡写『正在用工具』、列表里写 tool」这种对不上的情况。
            h('span', {
              class: 'ttime',
              text: hhmm(t.at) + ' · ' + kindLabel(t.kind) + (Number(t.count) > 1 ? ' · ' + t.count + bi(' 次', ' times') : ''),
            }),
          ]),
        )
      })
      out.push(wrap)
      return out
    }

    function logRows() {
      // v1.8.30：手机端 data 为 null，日志在 remote.events 里
      var lsrc = data || remote
      var raw = lsrc && Array.isArray(lsrc.events) ? lsrc.events : []
      var out = []
      var head = h('div', { class: 'row' }, [
        h('div', { class: 'grow' }, [h('div', { class: 'name', text: bi('排查日志', 'Diagnostics') }), h('div', { class: 'meta', text: raw.length + bi(' 条', ' entries') })]),
      ])
      head.appendChild(
        h('button', {
          class: 'btn ghost',
          text: logOpen ? bi('收起', 'Hide') : bi('展开', 'Show'),
          onclick: function () {
            logOpen = !logOpen
            render()
          },
        }),
      )
      if (logOpen) {
        head.appendChild(
          h('button', {
            class: 'btn',
            text: bi('复制日志', 'Copy log'),
            onclick: function () {
              var list = lsrc && Array.isArray(lsrc.events) ? lsrc.events : []
              var txt = list
                .map(function (e) {
                  return hhmm(e.at) + ' ' + kindLabel(e.kind) + ' ' + (e.text || '')
                })
                .join('\n')
              if (!txt) return showToast(bi('暂无日志', 'No logs yet'))
              copyText(txt).then(copyFeedback)
            },
          }),
        )
        head.appendChild(
          h('button', {
            class: 'btn warn',
            text: bi('清空', 'Clear'),
            onclick: function () {
              post('clear', {})
            },
          }),
        )
      }
      out.push(head)
      if (logOpen) {
        var box = h('div', { class: 'dmp-logbox', style: 'max-height:170px;overflow:auto;border:1px solid #e3eef4;border-radius:10px;padding:8px;background:#fff' })
        raw.slice(-40).reverse().forEach(function (e) {
          box.appendChild(h('div', { class: 'feed' }, [h('div', { class: 'tx', text: e.text || '' }), h('div', { class: 'tm', text: hhmm(e.at) + ' · ' + kindLabel(e.kind) })]))
        })
        if (!raw.length) box.appendChild(h('div', { class: 'dmp-hint', text: bi('暂无日志。', 'No logs yet.') }))
        out.push(box)
      }
      return out
    }

    function advancedPane() {
      return advancedPaneBody()
    }

    var noteDraft = null
    var noteBusy = false
    var noteError = false
    function ownNote(dev) {
      if (noteDraft === null) return h('button', {
        class: 'dmp-self-edit ghost', type: 'button', style: 'min-height:44px', text: bi('备注', 'Edit nickname'),
        onclick: function () { noteDraft = dev.note || ''; noteError = false; render() },
      })
      var input = h('input', { class: 'dmp-input dmp-self-note', maxlength: '24', placeholder: bi('设备备注', 'Device nickname'), style: 'min-width:0;flex:1 1 125px;font-size:16px' })
      input.value = noteDraft
      input.disabled = noteBusy
      input.addEventListener('input', function () { noteDraft = input.value })
      function submit() {
        if (noteBusy || !remote || remote.denied || remote.device.id !== dev.id) return
        noteDraft = input.value
        noteBusy = true
        noteError = false
        render()
        fetch('/__myphone/device-note', {
            method: 'POST', credentials: 'same-origin',
            headers: { 'content-type': 'application/json', 'x-myphone-phone': '1' },
            body: JSON.stringify({ note: noteDraft }),
          }).then(function (response) {
          if (!response.ok) throw Error('save failed')
          return response.json()
        }).then(function (result) {
          if (!result.ok || typeof result.note !== 'string') throw Error('invalid response')
          if (remote && remote.device && remote.device.id === dev.id) remote.device.note = result.note
          noteDraft = null
        }).catch(function () { noteError = true }).finally(function () { noteBusy = false; render() })
      }
      input.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && !ev.isComposing) submit() })
      return h('div', {style:'display:flex;gap:6px;align-items:center;flex-wrap:wrap'}, [input,
        h('button', {class:'btn dmp-self-save',text:noteBusy ? '…' : bi('保存','Save'), onclick:submit}),
        h('button', {class:'ghost',text:bi('取消','Cancel'),onclick:function(){ if (!noteBusy) { noteDraft=null; noteError=false; render() } }}),
        noteError ? h('div',{role:'alert',text:bi('保存失败，请检查连接后重试','Could not save. Check your connection and retry.')}) : null,
      ])
    }

    function advancedPaneBody() {
      if (remote) {
        var rOut = []
        var dev = remote.device || {}
        rOut.push(h('h4', { text: bi('这台设备', 'This device') }))
        rOut.push(h('div', { class: 'dmp-connectivity', role: 'status', text: connectionText() }))
        rOut.push(h('a', { class: 'dmp-diagnostics', href: '/__myphone/diag', target: '_blank', rel: 'noopener noreferrer', text: bi('网络自检 ↗', 'Network check ↗') }))
        rOut.push(
          h('div', { class: 'row' }, [
            h('div', { class: 'grow' }, [
              h('div', { class: 'name', text: (dev.note ? dev.note + '（' + dev.label + '）' : dev.label) || bi('设备', 'Device') }),
              h('div', { class: 'meta', text: (dev.trusted ? bi('已信任', 'Trusted') : bi('未信任', 'Not trusted')) + (dev.lastSeen ? bi(' · 最近 ', ' · Last seen ') + hhmm(dev.lastSeen) : '') }),
            ]),
          ]),
        )
        rOut.push(ownNote(dev))
        rOut.push(h('div', { class: 'dmp-hint', text: bi('已配对 ', 'Paired devices: ') + (remote.devices || 0) + bi(' 台设备', '') }))
        // v1.8.32：高级页不再堆消息（消息/日志 已单独一页），这里只留设置项。
        // 音效设置是手机本地偏好（localStorage），电脑端与手机端各存各的，可以直接在这里操作。
        rOut.push(h4i(bi('音效', 'Sounds'), bi('气泡提示音：重要 5 声，提醒 3 声，普通 1 声。', 'Alert tones: 5 for urgent, 3 for reminders, 1 for routine updates.')))
        soundRows().forEach(function (n) {
          rOut.push(n)
        })
        rOut.push(h('button',{class:'dmp-preview ghost',type:'button',style:'min-height:44px',text:bi('试听音色','Preview tone'),onclick:previewTone}))
        rOut.push(ballSettings())
        if (remote.version) rOut.push(h('p',{class:'dmp-hint',text:'DSH My Phone · v' + remote.version}))
        return rOut
      }
      var lan = Boolean(data && data.lanEnabled)
      var tun = Boolean(data && data.tunnelEnabled)
      var out = []
      out.push(
        h('div', {
          class: 'dmp-warn',
          text: bi('配对链接 3 分钟内有效，持有者可访问 DSH。请勿分享。', 'Anyone with this link can access DSH. It expires in 3 minutes. Do not share it.'),
        }),
      )
      // v1.8.25：「入口」这块的说明从大标题上的「！」挪到两个开关行后面，贴合各自管的东西
      out.push(h4p(bi('入口', 'Access')))
      // v1.8.34：这一页不再重复贴「链接 + 复制」—— 地址和复制都收进「连接」页的二维码卡片里了
      out.push(
        switchRowI(
          bi('局域网访问', 'Local access'),
          bi('同一网络内直连', 'Direct connection on the same network'),
          bi('仅在可信网络中开启。', 'Enable only on trusted networks.'),
          lan,
          function () {
            post('toggle', { key: 'lan' })
          },
        ),
      )
      out.push(
        switchRowI(
          bi('外网访问', 'Remote access'),
          bi('通过 Cloudflare 跨网络连接', 'Connect via Cloudflare'),
          bi('中继服务可见通信内容，请勿传输敏感信息。', 'The relay can see your traffic. Do not send sensitive information.'),
          tun,
          function () {
            post('toggle', { key: 'tunnel' })
          },
        ),
      )
      out.push(
        segRow(
          bi('外网自动关闭', 'Remote access timeout'),
          bi('空闲超时后断开外网，需手动重新开启。', 'Remote access turns off after inactivity. Turn it back on manually.'),
          'tunnel',
          Number(data && data.tunnelAutoOffMinutes) || 0,
          [0, 30, 60, 90, 120],
        ),
      )
      out.push(h4i(bi('已配对设备', 'Paired devices'), bi('设备已满时，请先删除不用的设备。', 'At the limit? Remove an unused device first.')))
      deviceRows().forEach(function (n) {
        out.push(n)
      })
      // v1.8.31：一键清掉所有设备凭证（用户要求）。放在设备列表正下方 ——
      // 手机上想「把别人踢干净」时不用一台一台点。
      var devCount = data && Array.isArray(data.deviceList) ? data.deviceList.length : 0
      if (devCount) {
        var allArmed = Date.now() - delAllArm < 4000
        out.push(
          h('div', { style: 'display:flex;justify-content:flex-end;margin:-2px 0 10px' }, [
            h('button', {
              class: 'btn ' + (allArmed ? 'danger' : 'ghost'),
              text: allArmed ? bi('确认清除全部（', 'Revoke all (') + devCount + bi(' 台）', ')?') : bi('删除所有设备凭证', 'Revoke all device credentials'),
              style: allArmed ? 'background:#ffe2dd;border-color:#e8a49b' : '',
              onclick: function () {
                if (!allArmed) {
                  delAllArm = Date.now()
                  render()
                  return
                }
                delAllArm = 0
                post('device', { removeAll: true })
              },
            }),
          ]),
        )
      }
      out.push(h4i(bi('音效', 'Sounds'), bi('气泡提示音：重要 5 声，提醒 3 声，普通 1 声。', 'Alert tones: 5 for urgent, 3 for reminders, 1 for routine updates.')))
      soundRows().forEach(function (n) {
        out.push(n)
      })
      // 免打扰 / 一键静音整块已去掉（用户 2026-10-30：静音功能直接去掉）
      // v1.8.22：消息 / 排查日志 / 技术动态三块整体搬到第三个 tab「消息/日志」，
      // 高级页只留入口、设备、音效这些设置项。
      // v1.8.25：末尾那条「消息与日志」的空标题也去掉（用户：高级里消息与日志去掉）——
      // 页签上已经写着「消息/日志」了，设置页留一行指路反而占地方。
      return out
    }

    // 第三个 tab：消息 + 技术动态 + 排查日志（v1.8.22）
    function feedPane() {
      var out = []
      out.push(h4i(bi('消息', 'Messages'), bi('最新消息在前。离开后标为已读。', 'Newest first. Messages are marked as read when you leave.')))
      feedRows().forEach(function (n) {
        out.push(n)
      })
      techRows().forEach(function (n) {
        out.push(n)
      })
      logRows().forEach(function (n) {
        out.push(n)
      })
      return out
    }

    function render() {
      // 同一帧里被多次调用（点击 → post → SSE 帧）只真正画一次；
      // 画面字段没变就跳过，避免每 6 秒整棵重建 DOM（按钮点下去像卡住）
      if (renderQueued) return
      renderQueued = true
      var run = function () {
        renderQueued = false
        try {
          var sig = language + ':' + (remote ? connectionText() : '') + ':' + fingerprint()
          if (sig && sig === lastPaintSig) return
          lastPaintSig = sig
          var nodes = remote && remote.denied
            ? [h('div', { class: 'dmp-hint', text: bi('设备授权已失效，请重新扫描电脑上的二维码。', 'Device access expired. Scan the QR code on your computer again.') })]
            : tab === 'connect' ? connectPane() : tab === 'feed' ? feedPane() : advancedPane()
          // 新内容准备完毕才动旧 DOM：算的时候抛异常也不会把页面清成空白
          renderTabs()
          // v1.8.27：重建前记住滚动位置，重建后放回去。
          // 原来 body.textContent='' 会把里面所有滚动容器的 scrollTop 一起清零，
          // 于是「消息/日志」页往下看几条，一有新消息（或 SSE 一来）就跳回第一行。
          var keepScroll = snapshotScroll()
          body.textContent = ''
          nodes.forEach(function (n) {
            if (n) body.appendChild(n)
          })
          restoreScroll(keepScroll)
        } catch (e) {
          /* 渲染失败不要连累宿主 */
        }
      }
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run)
      else setTimeout(run, 0)
    }
    var renderQueued = false
    var lastPaintSig = ''
    // v1.8.32：把面板的 render 挂到模块级钩子，供顶层的 soundRows() 回调使用
    _requestRender = render

    // v1.8.27：滚动位置的保存/恢复。
    // 面板每次重画都是「清空 body → 重新 append」，新节点的 scrollTop 天然是 0，
    // 所以往下翻着看消息时，只要来一条新消息（或 SSE 推一帧）就跳回第一行。
    // 这里按「容器 + 序号」把位置记下来，重画完放回去。
    var SCROLL_SEL = '.feed, .dmp-logbox'
    function scrollBoxes() {
      var list = []
      if (!body) return list
      // body 自己是「高级页 / 消息页」的整体滚动容器
      list.push(body)
      var inner = body.querySelectorAll ? body.querySelectorAll(SCROLL_SEL) : []
      for (var i = 0; i < inner.length; i++) list.push(inner[i])
      return list
    }
    function snapshotScroll() {
      try {
        return scrollBoxes().map(function (n) {
          return Number(n.scrollTop) || 0
        })
      } catch (e) {
        return []
      }
    }
    function restoreScroll(saved) {
      if (!saved || !saved.length) return
      try {
        var boxes = scrollBoxes()
        for (var i = 0; i < boxes.length && i < saved.length; i++) {
          if (saved[i]) boxes[i].scrollTop = saved[i]
        }
      } catch (e) {
        /* 老浏览器设不上就算了，不影响内容 */
      }
    }

    // 只挑「会影响画面」的字段做指纹
    function fingerprint() {
      try {
        // v1.8.29：手机端 data 为 null、快照在 remote 里 —— 原来这里固定取 data，
        // 手机端每一帧的指纹都是同一串「全 undefined」，指纹永远不变 →
        // 面板内容变了也不重画（「消息/日志」页看着像卡住）。
        if (remote && remote.denied) return 'denied:' + tab
        var d = data || remote || {}
        return JSON.stringify([
          d.lanEnabled,
          d.tunnelEnabled,
          d.tunnelUrl,
          d.lanUrl,
          d.pairUrl,
          // v1.8.33：局域网那张码和当前展示的是哪张，也进指纹
          d.lanPairUrl,
          d.lanAvailable,
          qrSide,
          d.version,
          d.device && [d.device.id, d.device.label, d.device.note, d.device.trusted],
          noteDraft !== null, noteBusy, noteError,
          Boolean(d.qrSvgLan), Boolean(d.qrSvg),
          d.ticketExpiresAt,
          ttlLeft() > 0,
          d.tunnelAutoOffMinutes,
          d.mutedUntil,
          d.unread,
          // v1.8.26：lastSeen 精确到分钟再进指纹。
          // 手机自己每访问一次（含全部静态资源）服务端就刷新 lastSeen，精确值进指纹 = 每几秒指纹变一次
          // → render() 整块重建面板 DOM，看起来就是「一直在重载」。界面上显示的是 hhmm()，分钟粒度足够。
          (d.deviceList || []).map(function (x) {
            return [x.id, x.note, x.trusted, Math.floor(Number(x.lastSeen || 0) / 60000)].join('|')
          }),
          (d.feed || {}).pendingCount,
          // NEW 徽标跟着「上次读消息页的时间」走，这个变了必须重画
          feedSeen,
          (d.feed || {}).unread,
          // 「消息/日志」页的内容指纹：最新一条消息的时间 + 技术动态条数
          ((d.feed || {}).human || []).length,
          ((d.feed || {}).human || [])[0] && ((d.feed || {}).human || [])[0].at,
          ((d.feed || {}).tech || []).length,
          ((d.feed || {}).tech || [])[0] && ((d.feed || {}).tech || [])[0].at,
          (d.feed || {}).techCount,
          (d.feed || {}).techRaw && (d.feed.techRaw || [])[0] && d.feed.techRaw[0].at,
          // v1.8.26：只比长度不够 —— events 到上限 40 条后长度不再变，
          // 「排查日志」里最新那一条就永远刷不出来。带上最新一条的序号与时间。
          (d.events || []).length,
          ((d.events || [])[(d.events || []).length - 1] || {}).seq,
          ((d.events || [])[(d.events || []).length - 1] || {}).at,
          tab,
          editId,
          logOpen,
          // v1.8.31：「删除所有设备凭证」按一下会进二次确认态，这个状态必须进指纹，
          // 否则指纹没变 → render() 直接 return，按钮点上去一点反应都没有。
          delAllArm,
          // v1.8.47：单台设备的「删除」同样是两次点击确认 —— 当时只把 delAllArm 放进了
          // 指纹，漏了 delArm，于是第一次点「删除」时 render() 被指纹拦下、按钮不会变成
          // 「再点一次」，第二次点又回到「没 armed」的分支 → 永远删不掉。
          delArm.id,
          delArm.at,
          // v1.8.26 修：这一行原来写的是 `infoOpen`，而这个变量在整个文件里从未声明过 →
          // fingerprint() 每次都抛 ReferenceError，被下面的 catch 吞掉后返回 ''，
          // 空串让 `sig === lastPaintSig` 永远不成立 → 每次轮询都整块重建面板 DOM。
          // 这就是「每过几秒一直在重载」的真正原因。
          sound(),
        ])
      } catch (e) {
        // 指纹算不出来时返回 ''（= 每次都重画，画面不会错，但会白费力气）。
        // 一定要把异常打出来：v1.8.26 前这里静默吞掉了一个 ReferenceError，
        // 结果就是面板每几秒整块重建，查了很久才找到。
        try {
          if (!window.__dmpFpWarned) {
            window.__dmpFpWarned = true
            console.warn('[dsh-my-phone] fingerprint() 抛异常，已退回「每帧重画」：', e)
          }
        } catch (_) {}
        return ''
      }
    }

    // 面板内统一接线：任何按钮/分段/下拉都给声音（用委托，不用逐个绑）
    function hitTarget(ev) {
      var n = ev.target
      while (n && n !== root) {
        var tag = (n.tagName || '').toLowerCase()
        if (tag === 'button' || tag === 'input' || (n.className || '').indexOf('dmp-tab') >= 0) return n
        n = n.parentNode
      }
      return null
    }
    // 面板内**不出滑动音**：面板每秒重渲染会换掉节点，任何基于节点的判断都会反复触发，
    // 索性整块去掉（用户 2026-10-29 反馈「还是会一直响」）。球的滑入滑出音保留，点击音保留。
    var HOVER_IN_PANEL = false
    root.addEventListener('pointerover', function (ev) {
      if (!HOVER_IN_PANEL) return
      if (ev.pointerType && ev.pointerType !== 'mouse') return
    })
    // 点一下立刻给反馈：先写「…」并变淡，真实数据回来时整块会重新渲染
    root.addEventListener('click', function (ev) {
      var n = ev.target
      while (n && n !== root && (n.tagName || '').toLowerCase() !== 'button') n = n.parentNode
      if (!n || n === root || n.disabled) return
      var cls = String(n.className || '')
      if (cls.indexOf('btn') < 0 && cls.indexOf('pill') < 0 && cls.indexOf('mini') < 0) return
      if (cls.indexOf('on') >= 0 || cls.indexOf('off') >= 0) return
      n.dataset.busy = '1'
      if (!n.dataset.label) n.dataset.label = n.textContent || ''
      n.textContent = '…'
      n.style.opacity = '0.72'
      setTimeout(function () {
        if (!n.dataset.busy) return
        n.dataset.busy = ''
        n.textContent = n.dataset.label || ''
        n.style.opacity = ''
      }, 2500)
    })
    root.addEventListener('pointerdown', function (ev) {
      unlockAudio()
      if (hitTarget(ev)) playClick('down')
    })
    root.addEventListener('pointerup', function (ev) {
      if (hitTarget(ev)) playClick('up')
    })

    return {
      open: open,
      close: close,
      render: render,
      isOpen: function () {
        return root.style.display !== 'none'
      },
    }
  }

  function copyFeedback(ok) {
    showToast(ok ? bi('已复制', 'Copied') : bi('复制失败', 'Copy failed'))
  }

  async function copyText(text) {
    var ta
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text)
        return true
      }
      ta = document.createElement('textarea')
      ta.value = text
      ta.style.cssText = 'position:fixed;opacity:0'
      document.documentElement.appendChild(ta)
      ta.select()
      return Boolean(document.execCommand('copy'))
    } catch (e) {
      return false
    } finally {
      if (ta && ta.parentNode) ta.parentNode.removeChild(ta)
    }
  }



  // ---------- 常驻看护 ----------
  function ensure() {
    try {
      if (!document.documentElement) return
      if (!el || !document.contains(el)) mount()
    } catch (e) {
      /* 极端情况下不要抛到宿主 */
    }
  }

  ensure()
  boot()
  setInterval(ensure, 1200)
})()
