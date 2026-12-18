"""Dessine icone.ico (et static/icone.ico, static/icone.png) : le tracé du circuit de Monaco en gris sur la mer, avec
la ligne de départ à damier, dans un carré arrondi au cadre rouge. Le tracé vient de static/circuit.json.
Usage : python raccourci/fabriquer_icone.py
"""
import json
from pathlib import Path

from PIL import Image, ImageDraw

RACINE = Path(__file__).resolve().parent.parent
TAILLES = [16, 24, 32, 48, 64, 128, 256]
K = 4
COTE = 256 * K


def main():
    d = json.loads((RACINE / "static" / "circuit.json").read_text(encoding="utf-8"))
    xs, ys = d["x"], d["y"]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    ech = 150 * K / max(x1 - x0, y1 - y0)
    ox = COTE / 2 - (x0 + x1) / 2 * ech
    oy = COTE / 2 + (y0 + y1) / 2 * ech

    def p(i):
        return (ox + xs[i] * ech, oy - ys[i] * ech)

    pts = [p(i) for i in range(0, len(xs), 3)]
    img = Image.new("RGBA", (COTE, COTE), (0, 0, 0, 0))
    g = ImageDraw.Draw(img)
    g.rounded_rectangle((6 * K, 6 * K, 250 * K, 250 * K), radius=38 * K, fill=(150, 18, 30, 255))
    g.rounded_rectangle((20 * K, 20 * K, 236 * K, 236 * K), radius=26 * K, fill=(150, 205, 235, 255))
    g.line(pts + pts[:1], fill=(245, 245, 245, 255), width=24 * K, joint="curve")
    g.line(pts + pts[:1], fill=(52, 56, 64, 255), width=16 * K, joint="curve")
    # ligne de départ : petit damier en travers de la piste
    cx, cy = p(0)
    for i in range(4):
        for j in range(2):
            g.rectangle((cx - 12 * K + i * 6 * K, cy - 6 * K + j * 6 * K, cx - 6 * K + i * 6 * K, cy + j * 6 * K),
                        fill=(255, 255, 255, 255) if (i + j) % 2 else (20, 20, 20, 255))
    # voiture : point rouge
    vx, vy = p(len(xs) // 3)
    g.ellipse((vx - 11 * K, vy - 11 * K, vx + 11 * K, vy + 11 * K), fill=(216, 35, 42, 255), outline=(255, 255, 255, 255), width=3 * K)
    img = img.resize((256, 256), Image.LANCZOS)
    img.save(RACINE / "icone.ico", sizes=[(t, t) for t in TAILLES])
    img.save(RACINE / "static" / "icone.ico", sizes=[(t, t) for t in TAILLES])
    img.resize((64, 64), Image.LANCZOS).save(RACINE / "static" / "icone.png")
    print(RACINE / "icone.ico")


if __name__ == "__main__":
    main()
