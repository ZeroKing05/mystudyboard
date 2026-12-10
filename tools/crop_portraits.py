"""Cut tutor portraits and app icons out of the approved reference design.

Usage: python3 tools/crop_portraits.py
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "docs" / "reference-design.webp"
OUT = ROOT / "public" / "portraits"
ICONS = ROOT / "public" / "icons"

# (x0, y0, x1, y1) in the 960x640 reference image
BOXES = {
    "nora": (8, 50, 80, 122),
    "lulu": (8, 130, 80, 203),
    "athena": (8, 210, 80, 283),
    "iris": (8, 290, 80, 363),
    "zoe": (8, 370, 80, 443),
    "mia": (8, 450, 80, 523),
    "wolfie": (8, 530, 80, 610),
    "wolfie-hero": (250, 0, 424, 235),
}
SCALE = 3
BG = (0xFB, 0xF7, 0xEF)


def main() -> None:
    img = Image.open(SRC).convert("RGB")
    OUT.mkdir(parents=True, exist_ok=True)
    ICONS.mkdir(parents=True, exist_ok=True)
    for name, box in BOXES.items():
        crop = img.crop(box)
        crop = crop.resize((crop.width * SCALE, crop.height * SCALE), Image.LANCZOS)
        crop.save(OUT / f"{name}.webp", quality=90)
    hero = Image.open(OUT / "wolfie-hero.webp")
    for size in (192, 512):
        canvas = Image.new("RGB", (size, size), BG)
        h = hero.copy()
        h.thumbnail((int(size * 0.9), int(size * 0.9)), Image.LANCZOS)
        canvas.paste(h, ((size - h.width) // 2, (size - h.height) // 2))
        canvas.save(ICONS / f"icon-{size}.png")


if __name__ == "__main__":
    main()
