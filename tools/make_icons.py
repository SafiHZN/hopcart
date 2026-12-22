"""Draw Hopcart's icons: a white parcel with a check mark on a teal tile."""
import math
import sys
import cairocffi as cairo

OUT = sys.argv[1] if len(sys.argv) > 1 else "extension/icons"


def rounded_rect(ctx, x, y, w, h, r):
    ctx.new_sub_path()
    ctx.arc(x + w - r, y + r, r, -math.pi / 2, 0)
    ctx.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
    ctx.arc(x + r, y + h - r, r, math.pi / 2, math.pi)
    ctx.arc(x + r, y + r, r, math.pi, 3 * math.pi / 2)
    ctx.close_path()


def draw(size):
    s = size / 128.0
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, size, size)
    ctx = cairo.Context(surf)
    ctx.scale(s, s)

    # Tile
    grad = cairo.LinearGradient(0, 0, 128, 128)
    grad.add_color_stop_rgb(0, 0x14 / 255, 0xB8 / 255, 0xA6 / 255)
    grad.add_color_stop_rgb(1, 0x0F / 255, 0x5E / 255, 0x59 / 255)
    pad = 4 if size >= 32 else 0
    rounded_rect(ctx, pad, pad, 128 - 2 * pad, 128 - 2 * pad, 28)
    ctx.set_source(grad)
    ctx.fill()

    # Parcel
    small = size <= 16
    bx, by, bw, bh = (26, 34, 76, 66) if not small else (20, 28, 88, 76)
    rounded_rect(ctx, bx, by, bw, bh, 10)
    ctx.set_source_rgb(1, 1, 1)
    ctx.fill()
    # Lid band
    if not small:
        ctx.rectangle(bx, by + 18, bw, 5)
        ctx.set_source_rgba(0x0F / 255, 0x76 / 255, 0x6E / 255, 0.35)
        ctx.fill()
    # Check mark
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    ctx.set_line_join(cairo.LINE_JOIN_ROUND)
    ctx.set_line_width(12 if not small else 16)
    ctx.set_source_rgb(0x0F / 255, 0x76 / 255, 0x6E / 255)
    if small:
        ctx.move_to(40, 70)
        ctx.line_to(58, 88)
        ctx.line_to(90, 52)
    else:
        ctx.move_to(46, 72)
        ctx.line_to(60, 86)
        ctx.line_to(84, 58)
    ctx.stroke()
    surf.write_to_png(f"{OUT}/icon{size}.png")


for size in (16, 32, 48, 128):
    draw(size)
print("icons written to", OUT)
