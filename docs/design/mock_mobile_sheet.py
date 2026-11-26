# -*- coding: utf-8 -*-
"""v1.8.56 版式对照图：手机端弹窗由「居中悬浮卡片」改成「贴底抽屉」。

不是截图（本机 headless Edge 在沙箱里起不来，见 test/mobile-css-live-test.mjs 的跳过分支），
而是按 DOM 顺序与 CSS 数值复刻的版式图，只为回答一个问题：
390×844 的屏幕上，这两种摆法各剩下多少可用高度。
"""
from PIL import Image, ImageDraw, ImageFont

SCALE = 2
W, H = 390, 844

INK = (13, 36, 54)
SUB = (95, 123, 147)
PRIMARY = (16, 95, 117)
CARD = (255, 255, 255)
BACK = (38, 48, 60)
WHALE = (24, 120, 160)
GOLD = (255, 214, 128)


def f(size, bold=False):
    return ImageFont.truetype(
        "C:/Windows/Fonts/" + ("msyhbd.ttc" if bold else "msyh.ttc"), size * SCALE
    )


def background(d, with_composer=True):
    """背后的宿主网页：顶栏 + 几条深色文字线 + 底部输入框。"""
    d.rectangle([0, 0, W * SCALE, 74 * SCALE], fill=(248, 250, 252))
    d.rounded_rectangle([12 * SCALE, 30 * SCALE, 150 * SCALE, 56 * SCALE],
                        radius=6 * SCALE, fill=(226, 234, 241))
    for i in range(9):
        y = 100 + i * 34
        d.rounded_rectangle([16 * SCALE, y * SCALE, (16 + 300 - i * 12) * SCALE, (y + 9) * SCALE],
                            radius=3 * SCALE, fill=(60, 72, 86))
    if with_composer:
        d.rounded_rectangle([12 * SCALE, 760 * SCALE, 378 * SCALE, 812 * SCALE],
                            radius=10 * SCALE, fill=(246, 249, 251),
                            outline=(214, 226, 236), width=1 * SCALE)
        d.text((24 * SCALE, 778 * SCALE), "输入框（宿主 13px → 16px）", font=f(9), fill=SUB)


def draw_card_body(d, x0, y0, x1, sheet):
    """面板内容：捏手 / 头 / 页签 / 正文 / 地址条 / 横竖屏按钮 / 主按钮。

    返回内容自然结束时的 y（卡片高度是内容撑的，不是铺满整屏）。
    """
    px = 16
    if sheet:
        mx = (x0 + x1) // 2
        d.rounded_rectangle([(mx - 19) * SCALE, (y0 + 6) * SCALE,
                             (mx + 19) * SCALE, (y0 + 10) * SCALE],
                            radius=2 * SCALE, fill=(211, 228, 238))
    ty = y0 + (18 if sheet else 14)
    d.ellipse([(x0 + px) * SCALE, (ty + 4) * SCALE, (x0 + px + 18) * SCALE, (ty + 20) * SCALE],
              fill=WHALE)
    d.text(((x0 + px + 26) * SCALE, (ty + 5) * SCALE), "手机连到这台电脑", font=f(11, True), fill=INK)

    cx = x1 - px - 7
    d.ellipse([(cx - 7) * SCALE, (ty + 3) * SCALE, (cx + 7) * SCALE, (ty + 17) * SCALE],
              fill=(238, 245, 249))
    d.text(((cx - 3) * SCALE, (ty + 5) * SCALE), "×", font=f(9), fill=(74, 95, 112))

    tabsy = ty + 30
    wpi = (x1 - x0 - px * 2) / 3
    for i, n in enumerate(["消息/日志", "连接", "高级"]):
        tx = x0 + px + i * wpi
        on = i == 1
        d.rounded_rectangle([tx * SCALE, tabsy * SCALE, (tx + wpi) * SCALE, (tabsy + 28) * SCALE],
                            radius=8 * SCALE, fill=(228, 246, 250) if on else (255, 255, 255))
        d.text(((tx + 8) * SCALE, (tabsy + 9) * SCALE), n, font=f(9),
               fill=PRIMARY if on else (92, 114, 132))
        if on:
            d.rounded_rectangle([(tx + 10) * SCALE, (tabsy + 26) * SCALE,
                                 (tx + wpi - 10) * SCALE, (tabsy + 28) * SCALE],
                                radius=1 * SCALE, fill=PRIMARY)

    by = tabsy + 42
    d.text(((x0 + px) * SCALE, by * SCALE), "这台手机已连上这台电脑", font=f(12, True), fill=INK)
    by += 24
    d.text(((x0 + px) * SCALE, by * SCALE), "Android 设备 · 已信任", font=f(8), fill=SUB)
    by += 18
    d.text(((x0 + px) * SCALE, by * SCALE), "手机上是只读视图：开关、配对都在电脑上做。",
           font=f(8), fill=SUB)
    by += 22

    d.rounded_rectangle([(x0 + px) * SCALE, by * SCALE, (x1 - px) * SCALE, (by + 30) * SCALE],
                        radius=7 * SCALE, fill=(238, 245, 249),
                        outline=(220, 234, 241), width=1 * SCALE)
    d.text(((x0 + px + 6) * SCALE, (by + 10) * SCALE), "http://192.168.1.107:8096/#_k=G7…",
           font=f(7), fill=(38, 72, 92))
    d.rounded_rectangle([(x1 - px - 44) * SCALE, (by + 5) * SCALE,
                         (x1 - px - 6) * SCALE, (by + 25) * SCALE],
                        radius=6 * SCALE, fill=CARD, outline=(207, 228, 236), width=1 * SCALE)
    d.text(((x1 - px - 36) * SCALE, (by + 11) * SCALE), "复制", font=f(8), fill=PRIMARY)
    by += 40

    bw = 118
    hh = 38 if sheet else 32
    for i, n in enumerate(["横屏全屏", "恢复竖屏"]):
        bx = x0 + px + i * (bw + 8)
        d.rounded_rectangle([bx * SCALE, by * SCALE, (bx + bw) * SCALE, (by + hh) * SCALE],
                            radius=9 * SCALE, fill=CARD,
                            outline=(207, 228, 236), width=1 * SCALE)
        d.text(((bx + 26) * SCALE, (by + (hh - 10) // 2) * SCALE), n, font=f(9),
               fill=(75, 107, 125))
    by += hh + 12

    d.rounded_rectangle([(x0 + px) * SCALE, by * SCALE, (x1 - px) * SCALE, (by + 44) * SCALE],
                        radius=11 * SCALE, fill=PRIMARY)
    d.text((((x0 + x1) // 2) - 40 * SCALE, (by + 16) * SCALE), "继续使用 DSH",
           font=f(11, True), fill=(255, 255, 255))
    by += 54
    d.text(((x0 + px) * SCALE, by * SCALE), "DSH My Phone · 管理口只在本机可用",
           font=f(8), fill=SUB)
    return by + 16


def panel_before():
    img = Image.new("RGB", (W * SCALE, H * SCALE), BACK)
    d = ImageDraw.Draw(img)
    background(d)
    h = 400
    y0 = (H - h) // 2
    x0, x1 = 14, W - 14
    d.rounded_rectangle([x0 * SCALE, y0 * SCALE, x1 * SCALE, (y0 + h) * SCALE],
                        radius=20 * SCALE, fill=CARD)
    draw_card_body(d, x0, y0 + 2, x1, False)
    d.line([(9 * SCALE, y0 * SCALE), (9 * SCALE, (y0 + h) * SCALE)], fill=GOLD, width=2 * SCALE)
    d.text((26 * SCALE, (y0 - 30) * SCALE), "↑ 上下各白扔 222px", font=f(10, True), fill=GOLD)
    d.text(((W - 140) * SCALE, 44 * SCALE), "v1.8.55 居中悬浮", font=f(10, True), fill=(40, 60, 78))
    return img


def panel_after():
    img = Image.new("RGB", (W * SCALE, H * SCALE), BACK)
    d = ImageDraw.Draw(img)
    background(d, with_composer=False)
    # 卡片高度由内容决定（不是铺满整屏），贴底、只留上两个圆角
    y0 = H - 386
    d.rounded_rectangle([0, y0 * SCALE, W * SCALE, (H + 20) * SCALE],
                        radius=22 * SCALE, fill=CARD)
    # 键盘 / 手势条安全区：贴底那一块不再放内容
    d.rectangle([0, (H - 24) * SCALE, W * SCALE, H * SCALE], fill=(243, 247, 250))
    d.text((12 * SCALE, (H - 17) * SCALE), "env(safe-area-inset-bottom) 留白",
           font=f(7), fill=SUB)
    draw_card_body(d, 0, y0, W, True)
    # 悬浮球：键盘没弹时在底下也够得着；弹起来时靠 visualViewport 重算，不会压到内容上
    d.ellipse([(W - 46) * SCALE, (y0 - 56) * SCALE, (W - 8) * SCALE, (y0 - 18) * SCALE], fill=WHALE)
    d.text(((W - 38) * SCALE, (y0 - 46) * SCALE), "球", font=f(9, True), fill=(255, 255, 255))
    d.text(((W - 140) * SCALE, 44 * SCALE), "v1.8.56 贴底抽屉", font=f(10, True), fill=(40, 60, 78))
    return img


left = panel_before()
right = panel_after()
GAP = 16
out = Image.new("RGB", (W * SCALE * 2 + GAP, H * SCALE), (18, 22, 28))
out.paste(left, (0, 0))
out.paste(right, (W * SCALE + GAP, 0))
out.save("docs/design/mobile-sheet.png", optimize=True)
print("wrote docs/design/mobile-sheet.png", out.size)
