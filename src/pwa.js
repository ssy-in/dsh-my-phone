/**
 * PWA 资源（v1.8.56）
 *
 * 宿主自带一个 manifest（`dsh-web-frontend/dist/manifest.webmanifest`，图标是官方 DSH 鲸鱼），
 * 所以「添加到主屏幕」装出来是官方图标 —— 用户装的是 My Phone，拿到却是别人的图标。
 * 这里自己出一份：图标换成插件自己的，其余字段跟宿主保持一致，
 * 免得换 manifest 把已经装好的 PWA 弄坏（scope/start_url 都写死成站点根）。
 *
 * 三个图标文件放在包根目录，由下面的 `PWA_FILES` 统一描述：
 *   - 命名路由（`src/panel.js`，回环地址）与服务端静态放行表（`src/gate.js`，公网口）
 *     两边读同一份定义，加图不会漏掉一边。
 */
export const MANIFEST_PATH = '/__myphone/manifest.webmanifest'
export const MANIFEST_TYPE = 'application/manifest+json; charset=utf-8'

/** 安装到主屏幕用的图：192/512 两档 + 一张 maskable（安卓圆形裁切时内容不会被切头）。 */
export const PWA_FILES = {
  '/__myphone/icon-192.png': new URL('../icon-192.png', import.meta.url),
  '/__myphone/icon-512.png': new URL('../icon-512.png', import.meta.url),
  '/__myphone/icon-maskable-512.png': new URL('../icon-maskable-512.png', import.meta.url),
}

/**
 * name/short_name 沿用宿主的（主屏幕上的名字不该因为装了个插件就变成别的），
 * 只有 icons 换掉。`scope`/`start_url` 必须是站点根：manifest 本身挂在
 * `/__myphone/` 下面，相对写法会把作用域缩到那个目录，点图标就 404。
 */
export const MANIFEST_TEXT = JSON.stringify(
  {
    name: 'DeepSeek Harness',
    short_name: 'DSH',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    icons: [
      { src: '/__myphone/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/__myphone/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/__myphone/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  },
  null,
  2,
)

/**
 * 注入到 `<head>` 的那几行。
 *
 * 宿主 index.html 里原本就有一条 `<link rel="manifest" href="./manifest.webmanifest">`；
 * 我们的 head 行是插在 `<head>` 开标签之后的，**排在它前面**，所以浏览器读到的是我们这条。
 */
export const HEAD_HTML =
  '<link rel="manifest" href="' + MANIFEST_PATH + '">' +
  '<link rel="apple-touch-icon" sizes="192x192" href="/__myphone/icon-192.png">' +
  '<meta name="theme-color" content="#ffffff">'
