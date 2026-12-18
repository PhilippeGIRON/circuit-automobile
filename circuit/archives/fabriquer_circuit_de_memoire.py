"""Fabrique static/circuit.json : l'axe du circuit de Monaco (3 337 m), un point tous les 2 m.

Le tracé est un dessin stylisé fait de mémoire : un polygone de sommets (un par virage célèbre, en mètres, nord en
haut), dont chaque sommet est arrondi par un arc de rayon donné. Le polygone est mis à l'échelle pour que la boucle
mesure 3 337 m, les rayons des virages restant ceux indiqués. Il respecte l'ordre des passages (Sainte-Dévote,
Massenet, Casino, Mirabeau, épingle, Portier, tunnel, chicane, Tabac, piscine, Rascasse, Anthony Noghès), la longueur
et l'ordre de grandeur des rayons, pas la géographie exacte ni le détail des virages. Pour le remplacer par un relevé
(GPS, OpenStreetMap), il suffit de produire le même fichier.

Chaque sommet : (nom, x, y, rayon de l'arc en m, largeur de piste en m, altitude en m).

Usage : python circuit/fabriquer_circuit.py
"""
import json
import math
from pathlib import Path

import numpy as np

RACINE = Path(__file__).resolve().parent.parent
LONGUEUR_OFFICIELLE = 3337.0
PAS = 2.0

SOMMETS = [
    ("Sainte-Dévote", -210, -140, 24, 12, 8),
    ("Beau Rivage (bas)", -185, 110, 110, 11, 24),
    ("Beau Rivage (haut)", -95, 320, 130, 11, 42),
    ("Massenet", 20, 470, 45, 11, 52),
    ("Casino", 150, 455, 60, 11, 54),
    ("Mirabeau haut", 290, 470, 28, 11, 46),
    ("Mirabeau bas", 270, 330, 13, 10, 38),
    ("Épingle du Grand Hôtel", 135, 290, 10, 8, 34),
    ("Portier", 330, 230, 40, 11, 22),
    ("Nouvelle chicane (droite)", 318, 92, 28, 11, 8),
    ("Nouvelle chicane (gauche)", 306, 62, 28, 11, 7),
    ("Tabac", 300, 20, 36, 12, 5),
    ("Piscine 1", 320, -20, 42, 12, 4),
    ("Piscine 2", 300, -55, 38, 12, 3),
    ("Piscine 3", 310, -90, 42, 12, 3),
    ("La Rascasse", 312, -125, 15, 11, 4),
    ("Anthony Noghès", 230, -140, 24, 12, 6),
    ("Ligne droite des stands", -70, -122, 400, 12.5, 7),
]
# Tracé du départ : ligne droite des stands au sud, ligne de départ à 60 m avant Anthony Noghès → x = 60
LIGNE_DEPART = (60.0, -140.0)
A_NOMMER = {"Sainte-Dévote", "Massenet", "Casino", "Mirabeau haut", "Mirabeau bas", "Épingle du Grand Hôtel", "Portier",
            "Nouvelle chicane (droite)", "Nouvelle chicane (gauche)", "Tabac", "Piscine 1", "Piscine 2", "Piscine 3",
            "La Rascasse", "Anthony Noghès"}


def contour(echelle):
    """Polygone arrondi à l'échelle donnée (les rayons ne changent pas) : points (x, y) et, par sommet, l'indice
    de début et de fin de son arc. Retourne aussi les rayons réellement utilisés."""
    P = np.array([(s[1], s[2]) for s in SOMMETS], float) * echelle
    n = len(P)
    pts, debuts, fins, rayons = [], [], [], []
    tang = []
    for i in range(n):
        a, b, c = P[i - 1], P[i], P[(i + 1) % n]
        u1 = (b - a) / np.linalg.norm(b - a)
        u2 = (c - b) / np.linalg.norm(c - b)
        theta = math.acos(max(-1, min(1, float(u1 @ u2))))
        r = SOMMETS[i][3]
        t = r * math.tan(theta / 2)
        t = min(t, 0.45 * np.linalg.norm(b - a), 0.45 * np.linalg.norm(c - b))
        r = t / math.tan(theta / 2) if theta > 1e-6 else r
        tang.append((u1, u2, theta, t, r))
    for i in range(n):
        u1, u2, theta, t, r = tang[i]
        b = P[i]
        depart = b - u1 * t
        signe = 1 if (u1[0] * u2[1] - u1[1] * u2[0]) < 0 else -1      # + : virage à droite (sens des aiguilles d'une montre)
        centre = depart + signe * np.array([u1[1], -u1[0]]) * r
        a0 = math.atan2(depart[1] - centre[1], depart[0] - centre[0])
        debuts.append(len(pts))
        m = max(2, int(math.ceil(theta * r / 0.5)))
        for k in range(m + 1):
            ang = a0 - signe * theta * k / m
            pts.append(centre + r * np.array([math.cos(ang), math.sin(ang)]))
        fins.append(len(pts) - 1)
        rayons.append(r)
    return np.array(pts), debuts, fins, rayons


def longueur(pts):
    d = np.diff(np.vstack([pts, pts[:1]]), axis=0)
    return float(np.hypot(d[:, 0], d[:, 1]).sum())


def main():
    lo, hi = 0.8, 3.0
    for _ in range(60):
        mid = (lo + hi) / 2
        if longueur(contour(mid)[0]) < LONGUEUR_OFFICIELLE:
            lo = mid
        else:
            hi = mid
    echelle = (lo + hi) / 2
    brut, debuts, fins, rayons = contour(echelle)
    print(f"échelle du polygone {echelle:.3f}, longueur {longueur(brut):.1f} m")

    # Échantillonnage régulier tous les 2 m, le long de la boucle fermée
    ferme = np.vstack([brut, brut[:1]])
    seg = np.hypot(*np.diff(ferme, axis=0).T)
    s_brut = np.concatenate([[0], np.cumsum(seg)])
    total = float(s_brut[-1])
    n = int(round(total / PAS))
    cibles = np.linspace(0, total, n, endpoint=False)
    xs = np.interp(cibles, s_brut, ferme[:, 0])
    ys = np.interp(cibles, s_brut, ferme[:, 1])
    # Abscisses (sur le polygone brut) de début et de fin de chaque arc
    arcs = [(s_brut[d], s_brut[f]) for d, f in zip(debuts, fins)]
    apex = [(a + b) / 2 for a, b in arcs]

    # Légère régularisation (les raccords droite/arc sont anguleux) : moyenne mobile de 3 points sur la boucle
    for _ in range(2):
        xs = (np.roll(xs, 1) + 2 * xs + np.roll(xs, -1)) / 4
        ys = (np.roll(ys, 1) + 2 * ys + np.roll(ys, -1)) / 4
    # Nouvelle abscisse curviligne et remise à la longueur officielle
    pas = np.hypot(np.diff(np.append(xs, xs[0])), np.diff(np.append(ys, ys[0])))
    k = LONGUEUR_OFFICIELLE / pas.sum()
    xs, ys = xs * k, ys * k
    brut_ech = brut * k
    pas = pas * k
    arc = np.concatenate([[0], np.cumsum(pas)[:-1]])
    total = float(pas.sum())

    # Le point d'indice 0 est la ligne de départ
    ligne = np.array(LIGNE_DEPART) * echelle * k
    i0 = int(np.argmin(np.hypot(xs - ligne[0], ys - ligne[1])))
    # (le polygone a été mis à l'échelle autour de l'origine : la ligne reste sur la droite des stands)
    xs, ys = np.roll(xs, -i0), np.roll(ys, -i0)
    decal = arc[i0]
    arc = (arc - decal) % total
    arc = np.roll(arc, -i0)
    zs_ref = [s[5] for s in SOMMETS]
    larg_ref = [s[4] for s in SOMMETS]
    # Abscisse de l'apex de chaque sommet sur la boucle échantillonnée (plus proche point)
    ap_idx = []
    for i, s in enumerate(SOMMETS):
        p = np.array(s[1:3], float) * echelle * k
        # l'apex est le point de l'arc le plus proche du sommet
        ap_idx.append(int(np.argmin(np.hypot(xs - p[0], ys - p[1]))))
    sp = np.array([arc[i] for i in ap_idx])
    ordre = np.argsort(sp)
    sp = sp[ordre]
    az = np.array(zs_ref, float)[ordre]
    aw = np.array(larg_ref, float)[ordre]

    def periodique(valeurs, s):
        j1 = np.searchsorted(sp, s, side="right") % len(sp)
        j0 = (j1 - 1) % len(sp)
        d = (sp[j1] - sp[j0]) % total or total
        t = ((s - sp[j0]) % total) / d
        return valeurs[j0] + (valeurs[j1] - valeurs[j0]) * (1 - np.cos(np.pi * t)) / 2

    zs = np.array([periodique(az, s) for s in arc])
    largeur = np.array([periodique(aw, s) for s in arc])
    pas = np.hypot(np.diff(np.append(xs, xs[0])), np.diff(np.append(ys, ys[0])))
    cap = np.arctan2(np.diff(np.append(xs, xs[0])), np.diff(np.append(ys, ys[0])))
    dcap = (np.diff(np.append(cap, cap[0])) + np.pi) % (2 * np.pi) - np.pi
    courbure = dcap / pas

    def lisser(a, w):
        ker = np.ones(2 * w + 1) / (2 * w + 1)
        return np.convolve(np.concatenate([a[-w:], a, a[:w]]), ker, mode="valid")

    courbure = lisser(courbure, 3)
    # Contrôles
    pm = np.stack([xs, ys], 1)
    voisins = int(80 / PAS)
    mini = 1e9
    for i in range(0, n, 3):
        d = np.hypot(*(pm - pm[i]).T)
        d[[(i + j) % n for j in range(-voisins, voisins + 1)]] = 1e9
        mini = min(mini, d.min())
    sens = np.sum(np.diff(np.append(xs, xs[0])) * (np.append(ys[1:], ys[0]) + ys)) > 0
    print(f"{n} points, longueur {total:.0f} m, écart minimal entre deux parties {mini:.0f} m (≥ 30 attendu), "
          f"altitude {zs.min():.0f}–{zs.max():.0f} m, rayon minimal {1 / np.abs(courbure).max():.1f} m, "
          f"{'sens des aiguilles d’une montre' if sens else 'SENS INVERSE'}")
    # Virages nommés (début et fin de chaque arc) et tunnel (de la sortie de Portier à la première chicane)
    virages = []
    for i, s in enumerate(SOMMETS):
        if s[0] not in A_NOMMER:
            continue
        centre = ap_idx[i]
        ang = 0.0
        j = centre
        # étendue : tant que la courbure garde le même signe et dépasse 1/150 m
        a = centre
        while abs(courbure[a - 1]) > 1 / 150 and centre - a < 200:
            a -= 1
        b = centre
        while abs(courbure[(b + 1) % n]) > 1 / 150 and b - centre < 200:
            b += 1
        virages.append({"nom": s[0], "debut": round(float(arc[a % n]), 1), "fin": round(float(arc[b % n]), 1),
                        "sens": "droite" if courbure[centre] > 0 else "gauche"})
    portier = next(v for v in virages if v["nom"] == "Portier")
    chicane = next(v for v in virages if v["nom"] == "Nouvelle chicane (droite)")
    donnees = {
        "nom": "Circuit de Monaco (tracé reconstitué de mémoire)",
        "longueur": round(total, 1), "pas": round(total / n, 4), "n": n,
        "x": [round(float(v), 2) for v in xs], "y": [round(float(v), 2) for v in ys], "z": [round(float(v), 2) for v in zs],
        "largeur": [round(float(v), 2) for v in largeur], "courbure": [round(float(v), 5) for v in courbure],
        "virages": virages,
        "tunnel": {"debut": portier["fin"] + 30, "fin": chicane["debut"] + 10},
    }
    (RACINE / "static" / "circuit.json").write_text(json.dumps(donnees, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    for v in virages:
        print(f"  {v['nom']:<28} {v['debut']:7.0f} → {v['fin']:7.0f} m  {v['sens']}")
    print("  tunnel", donnees["tunnel"])
    from PIL import Image, ImageDraw
    img = Image.new("RGB", (900, 900), "white")
    d = ImageDraw.Draw(img)
    e = 800 / max(np.ptp(xs), np.ptp(ys))
    Q = lambda i: (50 + (xs[i] - xs.min()) * e, 850 - (ys[i] - ys.min()) * e)
    d.line([Q(i) for i in range(n)] + [Q(0)], fill=(40, 40, 40), width=5)
    for v in virages:
        i = int(((v["debut"] + v["fin"]) / 2) / (total / n)) % n
        d.text((Q(i)[0] + 8, Q(i)[1]), v["nom"], fill=(200, 0, 0))
    d.ellipse([Q(0)[0] - 6, Q(0)[1] - 6, Q(0)[0] + 6, Q(0)[1] + 6], fill=(0, 160, 0))
    img.save(RACINE / "circuit" / "apercu.png")


if __name__ == "__main__":
    main()
