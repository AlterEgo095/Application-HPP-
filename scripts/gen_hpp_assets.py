"""Génère les assets dérivés du logo HPP (Phase 8J)."""
from PIL import Image
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "public", "hpp-logo.jpg")
im = Image.open(SRC).convert("RGB")
# Cadre de la marque (globe + avion + cargo), sans le bloc typographique HPP.
MARK_BOX = (365, 5, 785, 425)
mark = im.crop(MARK_BOX)
mark.save(os.path.join(ROOT, "public", "hpp-mark.png"), "PNG", optimize=True)

fav = Image.new("RGB", (64, 64), (255, 255, 255))
fav.paste(mark.resize((54, 54), Image.LANCZOS), (5, 5))
fav.save(os.path.join(ROOT, "public", "favicon-64.png"), "PNG", optimize=True)

for size, name in ((192, "hpp-mark-192.png"), (512, "hpp-mark-512.png")):
    pad = int(size * 0.08)
    canvas = Image.new("RGB", (size, size), (255, 255, 255))
    canvas.paste(mark.resize((size - 2 * pad, size - 2 * pad), Image.LANCZOS), (pad, pad))
    canvas.save(os.path.join(ROOT, "public", name), "PNG", optimize=True)
print("OK", mark.size)
