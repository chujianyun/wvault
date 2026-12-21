#!/usr/bin/env python3
"""Generate industrial V-05 VAULT app icons (PNG, ICNS, ICO, tray)."""
import math
import os
import struct
import subprocess
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "src-tauri" / "icons"
ICONS_DIR.mkdir(parents=True, exist_ok=True)


def clamp(v):
    return 0 if v < 0 else 255 if v > 255 else int(v)


def blend(dst, src_r, src_g, src_b, alpha):
    if alpha <= 0:
        return dst
    if alpha >= 1:
        return (clamp(src_r), clamp(src_g), clamp(src_b), 255)
    dr, dg, db, da = dst
    da_f = da / 255.0
    out_a = alpha + da_f * (1.0 - alpha)
    if out_a <= 1e-6:
        return (0, 0, 0, 0)
    or_ = (src_r * alpha + dr * da_f * (1.0 - alpha)) / out_a
    og_ = (src_g * alpha + dg * da_f * (1.0 - alpha)) / out_a
    ob_ = (src_b * alpha + db * da_f * (1.0 - alpha)) / out_a
    return (clamp(or_), clamp(og_), clamp(ob_), clamp(out_a * 255.0))


def rounded_rect_sdf(px, py, cx, cy, hw, hh, r):
    dx = abs(px - cx) - hw + r
    dy = abs(py - cy) - hh + r
    outside = math.hypot(max(dx, 0.0), max(dy, 0.0))
    inside = min(max(dx, dy), 0.0)
    return outside + inside - r


def write_png(path, width, height, pixels_rgba):
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        row_start = y * width * 4
        raw.extend(pixels_rgba[row_start : row_start + width * 4])

    def chunk(ctype, data):
        c = ctype + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=6)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")
    path.write_bytes(png)


def render_app_icon(size):
    buf = bytearray(size * size * 4)
    c = size * 0.5
    s = size / 1024.0

    for y in range(size):
        for x in range(size):
            px = x + 0.5
            py = y + 0.5
            col = (0, 0, 0, 0)

            # Outer rounded-square chassis
            d_outer = rounded_rect_sdf(px, py, c, c, 415 * s, 415 * s, 185 * s)
            if d_outer < 1.5:
                a = max(0.0, min(1.0, 0.5 - d_outer))
                t = py / size
                r = 56 - 30 * t
                g = 60 - 32 * t
                b = 67 - 35 * t
                # Subtle brushed sheen
                sheen = max(0.0, 1.0 - abs((px + py) / (size * 1.45) - 0.38) * 3.8)
                r += sheen * 16
                g += sheen * 16
                b += sheen * 18
                col = blend(col, r, g, b, a)

                # Rim highlight
                if -14 * s < d_outer < 0:
                    rim_a = (1.0 - abs(d_outer + 7 * s) / (7 * s)) * 0.36
                    col = blend(col, 155, 165, 180, rim_a * a)

            # Recessed steel door bezel
            d_bezel = rounded_rect_sdf(px, py, c, c + 12 * s, 326 * s, 326 * s, 118 * s)
            if d_bezel < 1.5:
                a = max(0.0, min(1.0, 0.5 - d_bezel))
                col = blend(col, 19, 21, 25, a * 0.94)
                if -6 * s < d_bezel < 0:
                    col = blend(col, 255, 255, 255, 0.14 * a)

            # 4 corner hex bolts
            for bx, by in [
                (c - 318 * s, c - 318 * s),
                (c + 318 * s, c - 318 * s),
                (c - 318 * s, c + 318 * s),
                (c + 318 * s, c + 318 * s),
            ]:
                db = math.hypot(px - bx, py - by) - 24 * s
                if db < 1.5:
                    ba = max(0.0, min(1.0, 0.5 - db))
                    col = blend(col, 95, 102, 114, ba)
                    di = math.hypot(px - bx, py - by) - 10 * s
                    if di < 1.0:
                        col = blend(col, 22, 24, 28, max(0.0, min(1.0, 0.5 - di)))

            # Dial outer knurled ring
            dx = px - c
            dy = py - (c + 12 * s)
            dist = math.hypot(dx, dy)
            ang = math.atan2(dy, dx)

            r_dial_outer = 248 * s
            d_dial = dist - r_dial_outer
            if d_dial < 1.5:
                da = max(0.0, min(1.0, 0.5 - d_dial))
                knurl = math.sin(ang * 48.0) * 10 if dist > 220 * s else 0
                col = blend(col, 30 + knurl, 33 + knurl, 39 + knurl, da)

            # Precision dial inner face
            if dist < 214 * s:
                da = max(0.0, min(1.0, 214 * s - dist))
                col = blend(col, 16, 18, 22, da)

            # 60 engraved tick marks
            if 170 * s < dist < 208 * s:
                deg = (math.degrees(ang) + 90.0) % 360.0
                nearest = round(deg / 6.0) * 6.0
                diff_deg = abs(deg - nearest)
                arc_dist = math.radians(diff_deg) * dist
                is_major = (int(round(nearest / 6.0)) % 5) == 0
                inner_tick = 172 * s if is_major else 188 * s
                half_w = (4.8 if is_major else 2.6) * s
                if dist > inner_tick and arc_dist < half_w:
                    ta = max(0.0, min(1.0, half_w - arc_dist))
                    col = blend(col, 240 if is_major else 160, 244 if is_major else 168, 250 if is_major else 180, ta)

            # Orange 12-o'clock index triangle
            tri_top = (c + 12 * s) - 208 * s
            tri_bot = (c + 12 * s) - 252 * s
            if tri_bot <= py <= tri_top:
                frac = (tri_top - py) / (tri_top - tri_bot)
                half_tri = frac * 28 * s
                if abs(px - c) <= half_tri + 1.0:
                    pa = max(0.0, min(1.0, half_tri + 0.5 - abs(px - c)))
                    col = blend(col, 255, 118, 26, pa)

            # Center brushed cap
            if dist < 116 * s:
                ca = max(0.0, min(1.0, 116 * s - dist))
                grad = 1.0 - (dy + 116 * s) / (232 * s)
                cr = 44 + grad * 52
                cg = 48 + grad * 54
                cb = 55 + grad * 58
                col = blend(col, cr, cg, cb, ca)
                if 108 * s < dist < 115 * s:
                    col = blend(col, 255, 255, 255, 0.24 * ca)

            # Glowing orange keyhole / core ring
            if 44 * s < dist < 56 * s:
                ra = max(0.0, min(1.0, 6 * s - abs(dist - 50 * s)))
                col = blend(col, 255, 128, 36, ra)

            # Center horizontal LED dot
            if abs(dx) < 28 * s and abs(dy) < 5 * s:
                col = blend(col, 124, 255, 178, 0.92)

            # Subtle status LED top-left on bezel
            ld = math.hypot(px - (c - 220 * s), py - (c - 235 * s)) - 17 * s
            if ld < 12 * s:
                if ld < 0:
                    col = blend(col, 255, 128, 32, max(0.0, min(1.0, -ld)))
                else:
                    glow = max(0.0, 1.0 - ld / (12 * s)) * 0.45
                    col = blend(col, 255, 122, 26, glow)

            idx = (y * size + x) * 4
            buf[idx] = col[0]
            buf[idx + 1] = col[1]
            buf[idx + 2] = col[2]
            buf[idx + 3] = col[3]
    return bytes(buf)


def render_tray_icon(size=32):
    buf = bytearray(size * size * 4)
    c = size * 0.5
    for y in range(size):
        for x in range(size):
            px = x + 0.5
            py = y + 0.5
            col = (0, 0, 0, 0)
            d_box = rounded_rect_sdf(px, py, c, c, 12.0, 12.0, 4.0)
            if abs(d_box) < 1.8:
                col = blend(col, 255, 255, 255, max(0.0, min(1.0, 1.3 - abs(d_box))))
            dist = math.hypot(px - c, py - c)
            if abs(dist - 6.8) < 1.6:
                col = blend(col, 255, 255, 255, max(0.0, min(1.0, 1.2 - abs(dist - 6.8))))
            if dist < 2.2:
                col = blend(col, 255, 255, 255, max(0.0, min(1.0, 2.2 - dist)))
            idx = (y * size + x) * 4
            buf[idx : idx + 4] = bytes(col)
    return bytes(buf)


def write_ico(path, png_blobs):
    header = struct.pack("<HHH", 0, 1, len(png_blobs))
    offset = 6 + 16 * len(png_blobs)
    entries = bytearray()
    payload = bytearray()
    for sz, blob in png_blobs:
        dim = 0 if sz >= 256 else sz
        entries.extend(struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(blob), offset))
        payload.extend(blob)
        offset += len(blob)
    path.write_bytes(header + bytes(entries) + bytes(payload))


def main():
    print("Rendering 1024x1024 master icon...")
    master_1024 = render_app_icon(1024)
    master_path = ICONS_DIR / "icon.png"
    write_png(master_path, 1024, 1024, master_1024)

    # Use sips on macOS to generate crisp resized PNGs
    sizes = [16, 32, 48, 64, 128, 256, 512]
    tmp_dir = ICONS_DIR / ".tmp_resize"
    tmp_dir.mkdir(exist_ok=True)
    for sz in sizes:
        out = tmp_dir / f"{sz}.png"
        subprocess.run(
            ["sips", "-z", str(sz), str(sz), str(master_path), "--out", str(out)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

    (ICONS_DIR / "32x32.png").write_bytes((tmp_dir / "32.png").read_bytes())
    (ICONS_DIR / "128x128.png").write_bytes((tmp_dir / "128.png").read_bytes())
    (ICONS_DIR / "128x128@2x.png").write_bytes((tmp_dir / "256.png").read_bytes())

    # Build Windows ICO (multi-resolution embedded PNGs)
    ico_blobs = [(sz, (tmp_dir / f"{sz}.png").read_bytes()) for sz in [16, 32, 48, 64, 128, 256]]
    write_ico(ICONS_DIR / "icon.ico", ico_blobs)

    # Build macOS ICNS via iconutil
    iconset = ICONS_DIR / "icon.iconset"
    iconset.mkdir(exist_ok=True)
    mapping = {
        "icon_16x16.png": 16,
        "icon_16x16@2x.png": 32,
        "icon_32x32.png": 32,
        "icon_32x32@2x.png": 64,
        "icon_128x128.png": 128,
        "icon_128x128@2x.png": 256,
        "icon_256x256.png": 256,
        "icon_256x256@2x.png": 512,
        "icon_512x512.png": 512,
    }
    for fname, sz in mapping.items():
        (iconset / fname).write_bytes((tmp_dir / f"{sz}.png").read_bytes())
    (iconset / "icon_512x512@2x.png").write_bytes(master_path.read_bytes())

    subprocess.run(["iconutil", "-c", "icns", str(iconset), "-o", str(ICONS_DIR / "icon.icns")], check=True)

    # Tray icon
    write_png(ICONS_DIR / "tray.png", 32, 32, render_tray_icon(32))

    # Clean up temp dirs
    for f in tmp_dir.iterdir():
        f.unlink()
    tmp_dir.rmdir()
    for f in iconset.iterdir():
        f.unlink()
    iconset.rmdir()
    print("Generated icons in", ICONS_DIR)


if __name__ == "__main__":
    main()
