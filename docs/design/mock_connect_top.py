# -*- coding: utf-8 -*-
"""v1.8.58 版式对照图：手机端「连接」页把主操作挪到最上面。

不是截图（本机 headless Edge 在沙箱里起不来，见 test/mobile-css-live-test.mjs 的跳过分支），
而是按 DOM 顺序与 CSS 数值复刻的版式图，回答一个问题：
390×844 的屏幕上，三个按钮在上 vs 在下，第一眼能点的东西差多远。
"""
from PIL import Image, ImageDraw, ImageFont

SCALE = 2
W, H = 390, 844

INK = (13, 36, 54)
SUB = (95, 123, 147)
PRIMARY = (16, 95, 117)
CARD = (255, 255, 255)
BACK = (226, 232, 240)
WHALE = (24, 120, 160)
LINE = (207, 228, 236)


def f(size, bold=False):
    return ImageFont.truetype(
        "C:/Windows/Fonts/" + ("msyhbd.ttc" if bold else "msyh.ttc"), size * SCALE
    )


def background(d):
    d.rectangle([0, 0, W * SCALE, H * SCALE], fill=(248, 250, 252))
    for i in range(9):
        y = 100 + i * 34
        d.rounded_rectangle([16 * SCALE, y * SCALE, (16 + 320 - i * 14) * SCALE, (y + 9) * SCALE],
                            radius=3 * SCALE, fill=(198, 206, 216))


def draw_panel(d, x0, y0, x1, top_buttons):
    """一张贴底抽屉。top_buttons=True 时三个按钮放在「这台手机已连上」上面。"""
    px = 16
    mx = (x0 + x1) // 2
    # 捏手
    d.rounded_rectangle([(mx - 19) * SCALE, (y0 + 6) * SCALE, (mx + 19) * SCALE, (y0 + 10) * SCALE],
                        radius=2 * SCALE, fill=(211, 228, 238))
    ty = y0 + 20
    d.ellipse([(x0 + px) * SCALE, (ty + 4) * SCALE, (x0 + px + 18) * SCALE, (ty + 20) * SCALE],
              fill=WHALE)
    d.text(((x0 + px + 26) * SCALE, (ty + 5) * SCALE), "手机连到这台电脑", font=f(11, True), fill=INK)
    cx = x1 - px - 7
    d.ellipse([(cx - 7) * SCALE, (ty + 3) * SCALE, (cx + 7) * SCALE, (ty + 17) * SCALE], fill=(238, 245, 249))
    d.text(((cx - 3) * SCALE, (ty + 5) * SCALE), "×", font=f(9), fill=(74, 95, 112))

    tabsy = ty + 30
    wpi = (x1 - x0 - px * 2) / 3
    for i, n in enumerate(["消息/日志", "连接", "高级"]):
        tx = x0 + px + i * wpi
        on = i == 1
        d.rounded_rectangle([tx * SCALE, tabsy * SCALE, (tx + wpi) * SCALE, (tabsy + 28) * SCALE],
                            radius=8 * SCALE, fill=(228, 246, 250) if on else (255, 255, 255))
        d.text(((tx + 8) * SCALE, (tabsy + 9) * SCALE), n, font=f(9), fill=PRIMARY if on else (92, 114, 132))
        if on:
            d.rounded_rectangle([(tx + 10) * SCALE, (tabsy + 26) * SCALE, (tx + wpi - 10) * SCALE, (tabsy + 28) * SCALE],
                                radius=1 * SCALE, fill=PRIMARY)
    by = tabsy + 42

    def draw_orient(by):
        bw = 118
        for i, n in enumerate(["横屏全屏", "恢复竖屏"]):
            bx = x0 + px + i * (bw + 8)
            d.rounded_rectangle([bx * SCALE, by * SCALE, (bx + bw) * SCALE, (by + 38) * SCALE],
                                radius=9 * SCALE, fill=CARD, outline=LINE, width=1 * SCALE)
            d.text(((bx + 26) * SCALE, (by + 14) * SCALE), n, font=f(9), fill=(75, 107, 125))
        return by + 38 + 10

    def draw_primary(by):
        d.rounded_rectangle([(x0 + px) * SCALE, by * SCALE, (x1 - px) * SCALE, (by + 44) * SCALE],
                            radius=11 * SCALE, fill=PRIMARY)
        d.text((((x0 + x1) // 2) - 42 * SCALE, (by + 16) * SCALE), "继续使用 DSH", font=f(11, True), fill=(255, 255, 255))
        return by + 44 + 14

    def draw_info(by):
        d.text(((x0 + px) * SCALE, by * SCALE), "这台手机已连上这台电脑", font=f(12, True), fill=INK)
        by += 24
        d.text(((x0 + px) * SCALE, by * SCALE), "Android 设备 · 已信任", font=f(8), fill=SUB)
        by += 18
        d.text(((x0 + px) * SCALE, by * SCALE), "手机上是只读视图：开关、配对都在电脑上做。", font=f(8), fill=SUB)
        by += 22
        d.rounded_rectangle([(x0 + px) * SCALE, by * SCALE, (x1 - px) * SCALE, (by + 30) * SCALE],
                            radius=7 * SCALE, fill=(238, 245, 249), outline=(220, 234, 241), width=1 * SCALE)
        d.text(((x0 + px + 6) * SCALE, (by + 10) * SCALE), "http://192.168.1.107:8096/#_k=G7…", font=f(7), fill=(38, 72, 92))
        d.rounded_rectangle([(x1 - px - 44) * SCALE, (by + 5) * SCALE, (x1 - px - 6) * SCALE, (by + 25) * SCALE],
                            radius=6 * SCALE, fill=CARD, outline=LINE, width=1 * SCALE)
        d.text(((x1 - px - 36) * SCALE, (by + 11) * SCALE), "复制", font=f(8), fill=PRIMARY)
        return by + 30 + 14

    if top_buttons:
        by = draw_orient(by)
        by = draw_primary(by)
        by = draw_info(by)
    else:
        by = draw_info(by)
        by = draw_orient(by)
        by = draw_primary(by)

    d.text(((x0 + px) * SCALE, by * SCALE), "DSH My Phone · 管理口只在本机可用", font=f(8), fill=SUB)
    return by + 16


def frame(panel_draw, title, note):
    img = Image.new("RGB", (W * SCALE, H * SCALE), (255, 255, 255))
    d = ImageDraw.Draw(img)
    background(d)
    # 面板贴底：白卡片从 y0 开始
    y0 = 300
    box = [10 * SCALE, y0 * SCALE, (W - 10) * SCALE, 820 * SCALE]
    d.rounded_rectangle(box, radius=18 * SCALE, fill=CARD)
    panel_draw(d, 10, y0, W - 10)
    # 标题条
    d.rectangle([0, 0, W * SCALE, 46 * SCALE], fill=(255, 255, 255))
    d.text((14 * SCALE, 14 * SCALE), title, font=f(12, True), fill=INK)
    d.text((14 * SCALE, 30 * SCALE), note, font=f(8), fill=SUB)
    return img


left = frame(lambda d, x0, y0, x1: draw_panel(d, x0, y0, x1, False),
             "v1.8.57 之前：按钮在信息下方",
             "第一眼看到的是地址栏和说明文字，能点的东西在最底下")
right = frame(lambda d, x0, y0, x1: draw_panel(d, x0, y0, x1, True),
              "v1.8.58：三个按钮在最上面",
              "打开面板第一眼就能点，信息区退到下面")

gap = 30
out = Image.new("RGB", (W * SCALE * 2 + gap * SCALE, H * SCALE), (255, 255, 255))
out.paste(left, (0, 0))
out.paste(right, (W * SCALE + gap * SCALE, 0))
out.save("H:/因爱而生的鱼/dsh-my-phone/docs/design/connect-buttons-top.png")
print("saved", out.size)
