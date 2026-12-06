#!/usr/bin/env python3
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent
SVG_PATH = ROOT / "extension" / "icon.svg"
OUT_DIR = ROOT / "extension" / "icons"
SIZES = [16, 48, 128]


def convert_with_cli() -> bool:
    rsvg = shutil.which("rsvg-convert")
    if rsvg and SVG_PATH.exists():
        for size in SIZES:
            out = OUT_DIR / f"icon{size}.png"
            subprocess.run([rsvg, "-w", str(size), "-h", str(size), str(SVG_PATH), "-o", str(out)], check=True)
        return True

    magick = shutil.which("magick")
    if magick and SVG_PATH.exists():
        for size in SIZES:
            out = OUT_DIR / f"icon{size}.png"
            subprocess.run(
                [magick, "-background", "none", "-density", "384", str(SVG_PATH), "-resize", f"{size}x{size}", str(out)],
                check=True,
            )
        return True

    return False


def render_with_pillow():
    from PIL import Image, ImageDraw

    for size in SIZES:
        scale = (size * 4) / 64.0
        canvas = size * 4
        img = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
        draw = ImageDraw.Draw(img)

        # Background rounded square (#12141c)
        draw.rounded_rectangle([0, 0, canvas - 1, canvas - 1], radius=round(14 * scale), fill="#12141c")

        # Handle line (40,40 -> 53,53) with round caps
        lw = max(2, round(5 * scale))
        x1, y1, x2, y2 = round(40 * scale), round(40 * scale), round(53 * scale), round(53 * scale)
        draw.line([(x1, y1), (x2, y2)], fill="#60a5fa", width=lw)
        r_cap = lw / 2
        draw.ellipse([x1 - r_cap, y1 - r_cap, x1 + r_cap, y1 + r_cap], fill="#60a5fa")
        draw.ellipse([x2 - r_cap, y2 - r_cap, x2 + r_cap, y2 + r_cap], fill="#60a5fa")

        # Lens circle (cx=28, cy=28, r=16)
        cx, cy, r = 28 * scale, 28 * scale, 16 * scale
        draw.ellipse(
            [round(cx - r), round(cy - r), round(cx + r), round(cy + r)],
            outline="#60a5fa",
            width=max(2, round(4.5 * scale)),
        )

        # 3 sentiment bars (green, amber, red)
        bars = [
            (20, 27, 4, 8, "#22c55e"),
            (26, 22, 4, 13, "#eab308"),
            (32, 25, 4, 10, "#ef4444"),
        ]
        for bx, by, bw, bh, colour in bars:
            draw.rounded_rectangle(
                [round(bx * scale), round(by * scale), round((bx + bw) * scale), round((by + bh) * scale)],
                radius=max(1, round(1.5 * scale)),
                fill=colour,
            )

        img = img.resize((size, size), Image.Resampling.LANCZOS)
        img.save(OUT_DIR / f"icon{size}.png", format="PNG")


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    if convert_with_cli():
        print("Generated PNG icons via native SVG converter in extension/icons/")
        return

    try:
        render_with_pillow()
        print("Generated PNG icons via Pillow (4x supersampled) in extension/icons/")
    except ImportError:
        print("Install Pillow (`pip install pillow`) or `librsvg` (`rsvg-convert`) and re-run.", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
