from PIL import Image, ImageDraw, ImageFont

# 手机端「连接」页（只读视图）按 v1.8.53 的 DOM 顺序复刻一遍，
# 只为确认「横屏全屏 / 恢复竖屏」这一排的位置与大小。不是截图。
W, H = 430, 620
BACK = (20, 24, 30)
CARD = (255, 255, 255)
INK = (13, 36, 54)
TEXT = (16, 26, 43)
SUB = (95, 123, 147)
FAINT = (124, 141, 160)
LINE = (222, 231, 240)
SOFT = (241, 247, 252)
PRIMARY = (23, 86, 122)
BTN_BG = (238, 245, 251)
WHALE = (24, 120, 160)


def f(size, bold=False):
    return ImageFont.truetype("C:/Windows/Fonts/" + ("msyhbd.ttc" if bold else "msyh.ttc"), size)


img = Image.new("RGB", (W, H), BACK)
d = ImageDraw.Draw(img)

x0, y0, x1, y1 = 18, 18, W - 18, H - 18
d.rounded_rectangle([x0, y0, x1, y1], radius=20, fill=CARD)
pad = 16

# 标题行
d.rounded_rectangle([x0 + pad, y0 + 16, x0 + pad + 22, y0 + 38], radius=6, fill=WHALE)
d.text((x0 + pad + 30, y0 + 18), "手机连到这台电脑", font=f(15, True), fill=INK)
cx, cy = x1 - pad - 8, y0 + 27
d.ellipse([cx - 12, cy - 12, cx + 12, cy + 12], fill=SOFT)
d.text((cx - 5, cy - 9), "×", font=f(14), fill=SUB)

# 页签
ty = y0 + 52
tabs = ["消息/日志", "连接", "高级"]
tw = (x1 - x0 - pad * 2) / 3
for i, t in enumerate(tabs):
    tx = x0 + pad + tw * i
    bold = i == 1
    if bold:
        d.rounded_rectangle([tx + 6, ty, tx + tw - 6, ty + 28], radius=8, fill=SOFT)
        d.rectangle([tx + tw * 0.24, ty + 26, tx + tw * 0.76, ty + 28], fill=PRIMARY)
    wtxt = d.textlength(t, font=f(13, bold))
    d.text((tx + (tw - wtxt) / 2, ty + 6), t, font=f(13, bold), fill=INK if bold else SUB)
d.line([x0, ty + 32, x1, ty + 32], fill=LINE)

# 正文
by = ty + 50
d.text((x0 + pad, by), "这台手机已连上这台电脑", font=f(15, True), fill=INK)
d.text((x0 + pad, by + 26), "isis（Android 设备）· 已信任", font=f(12), fill=SUB)
d.text((x0 + pad, by + 50), "手机上是只读视图：开关、配对都在电脑上的悬浮球里操作。", font=f(11), fill=FAINT)

# 连接地址框
ly = by + 78
d.rounded_rectangle([x0 + pad, ly, x1 - pad, ly + 36], radius=8, outline=LINE)
d.text((x0 + pad + 10, ly + 11), "http://192.168.1.107:8096/#_k=G7…", font=f(10), fill=TEXT)
d.rounded_rectangle([x1 - pad - 50, ly + 7, x1 - pad - 8, ly + 29], radius=6, outline=LINE)
d.text((x1 - pad - 42, ly + 11), "复制", font=f(10), fill=SUB)

# 新增：一排两个小按钮（对应 .dmp-orient）
oy = ly + 50
gap = 10
bw = (x1 - x0 - pad * 2 - gap) / 2
for i, t in enumerate(["横屏全屏", "恢复竖屏"]):
    bx = x0 + pad + (bw + gap) * i
    d.rounded_rectangle([bx, oy, bx + bw, oy + 32], radius=8, fill=BTN_BG, outline=LINE)
    wtxt = d.textlength(t, font=f(12))
    d.text((bx + (bw - wtxt) / 2, oy + 8), t, font=f(12), fill=INK)

# 主按钮：继续使用 DSH
py = oy + 46
d.rounded_rectangle([x0 + pad, py, x1 - pad, py + 42], radius=21, fill=PRIMARY)
wtxt = d.textlength("继续使用 DSH", font=f(14, True))
d.text(((x0 + x1) / 2 - wtxt / 2, py + 11), "继续使用 DSH", font=f(14, True), fill=(255, 255, 255))

# 页脚
foot = "DSH My Phone · 管理口只在本机可用"
wtxt = d.textlength(foot, font=f(10))
d.text(((x0 + x1) / 2 - wtxt / 2, py + 58), foot, font=f(10), fill=FAINT)

out = "docs/design/orient-buttons.png"
img.resize((W * 2, H * 2), Image.LANCZOS).save(out)
print("saved", out)
