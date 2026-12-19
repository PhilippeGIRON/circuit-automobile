"""Relevé du circuit de Monaco, du terrain et des immeubles à partir des données de l'application Carte Menton.

Sources (lues dans ../carte-menton/donnees, jamais modifiées ; Licence Ouverte IGN) :
  - BD TOPO : routes (axes des voies) et bâtiments (emprise et hauteur, déduites du LiDAR) ;
  - LiDAR HD : modèle numérique de terrain (MNT) à 50 cm.

Le tracé est le chemin le plus court dans le réseau routier à travers les points de passage du Grand Prix
(Sainte-Dévote, Casino, épingle du Grand Hôtel, tunnel, port, Rascasse…), lissé puis rééchantillonné tous les ~2 m.
Il mesure environ 3 300 m (3 337 m officiels) : l'écart vient de l'axe de la route, que les voitures ne suivent pas
exactement. Le relevé ne contient ni les chicanes provisoires, ni les largeurs réelles de piste (11 m imposés).

Produit : static/circuit.json, static/terrain.json + static/terrain.bin, static/batiments.json, circuit/apercu.png.
Le repère est local : origine en Lambert-93 (1 056 000 ; 6 303 000), x vers l'est, y vers le nord, z altitude NGF (m).

Usage : python circuit/relever_monaco.py [dossier des données de Carte Menton]
"""
import heapq
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

Image.MAX_IMAGE_PIXELS = None
RACINE = Path(__file__).resolve().parent.parent
DONNEES = Path(sys.argv[1]) if len(sys.argv) > 1 else RACINE.parent / "carte-menton" / "donnees"
ORIGINE = (1056000.0, 6303000.0)
LONGUEUR_OFFICIELLE = 3337.0
PAS = 2.0
LARGEUR_DEFAUT = 11.0
# Zone du terrain (repère local) : 1 500 m d'est en ouest, 1 800 m du sud au nord, mailles de 5 m
TERRAIN = {"x0": -500.0, "x1": 1000.0, "y0": -800.0, "y1": 1000.0, "pas": 5.0}

# Points de passage du tracé (repère local, m), dans l'ordre de course. Le premier est la ligne droite des stands.
PASSAGES = [
    ("départ", 69, -95), ("Sainte-Dévote", 94, 59), ("Casino", 534, 405), ("épingle", 712, 473), ("entrée du tunnel", 733, 474),
    ("sortie du tunnel", 596, 210), ("quai des États-Unis", 215, 86), ("Tabac", 139, 56), ("Piscine", 163, -179),
    ("Rascasse", 266, -391), ("Anthony Noghès", 228, -425), ("Anthony Noghès bis", 182, -433), ("stands (sud)", 174, -392),
    ("stands", 118, -295), ("départ", 69, -95),
]
# Virages nommés : point approximatif (repère local) ; l'étendue est déduite de la courbure
VIRAGES = [
    ("Sainte-Dévote", 90, 62), ("Massenet", 520, 388), ("Casino", 543, 418), ("Mirabeau haut", 655, 560),
    ("Épingle du Grand Hôtel", 706, 505), ("Mirabeau bas", 710, 556), ("Portier", 728, 525),
    ("Nouvelle chicane", 540, 175), ("Tabac", 148, 50), ("Piscine", 125, -95), ("La Rascasse", 258, -405),
    ("Anthony Noghès", 195, -428),
]
CHICANE_DEBUT, CHICANE_LONGUEUR, CHICANE_AMPLITUDE = 3.0, 58.0, 9.0   # m après la sortie du tunnel, m, m
RAYON_EPINGLE = 7.0         # m, rayon d'axe visé pour la boucle de l'épingle du Grand Hôtel (largeur de piste : 1,7 × rayon au plus)
RAYON_MINI = 12.0           # m, rayon minimal de l'axe (épingle du Grand Hôtel : environ 10 m)
DEBUT_AVANT_VIRAGE = 25.0   # la ligne de départ est placée 25 m avant le point « départ »


def lambert93(lon, lat):
    e = 0.0818191910428158

    def iso(p):
        return math.atanh(math.sin(p)) - e * math.atanh(e * math.sin(p))

    def grand_n(p):
        return 6378137 / math.sqrt(1 - (e * math.sin(p)) ** 2)

    p1, p2, p0 = (math.radians(v) for v in (44, 49, 46.5))
    n = math.log(grand_n(p2) * math.cos(p2) / (grand_n(p1) * math.cos(p1))) / (iso(p1) - iso(p2))
    c = grand_n(p1) * math.cos(p1) / n * math.exp(n * iso(p1))
    r, g = c * math.exp(-n * iso(math.radians(lat))), n * math.radians(lon - 3)
    return 700000 + r * math.sin(g), 6600000 + c * math.exp(-n * iso(p0)) - r * math.cos(g)


def local(p):
    x, y = lambert93(p[0], p[1])
    return x - ORIGINE[0], y - ORIGINE[1]


def lignes(c):
    if isinstance(c[0][0], (int, float)):
        yield c
    else:
        for s in c:
            yield from lignes(s)


# ---------------------------------------------------------------- réseau routier et chemin

def charger_routes():
    j = json.loads((DONNEES / "troncon_de_route.geojson").read_text(encoding="utf-8"))
    aretes = []
    for f in j["features"]:
        P = f["properties"]
        if P["nature"] in ("Sentier", "Escalier", "Chemin", "Piste cyclable"):
            continue
        for l in lignes(f["geometry"]["coordinates"]):
            pts = [local(p) for p in l]
            if not (-600 < pts[0][0] < 1100 and -900 < pts[0][1] < 1100):
                continue
            longueur = sum(math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1))
            aretes.append({"a": (round(pts[0][0], 1), round(pts[0][1], 1)), "b": (round(pts[-1][0], 1), round(pts[-1][1], 1)),
                           "L": longueur, "pts": pts, "nom": P.get("nom_collaboratif_gauche") or "",
                           "pos": P["position_par_rapport_au_sol"], "larg": P.get("largeur_de_chaussee")})
    # fusion des extrémités distantes de moins de 2,5 m (jonctions mal fermées)
    bouts = sorted({a["a"] for a in aretes} | {a["b"] for a in aretes})
    rep = {}
    for n in bouts:
        for m in bouts:
            if m != n and math.dist(m, n) < 2.5:
                rep[n] = min(rep.get(n, n), m, n)

    def racine(n):
        while rep.get(n, n) != n:
            n = rep[n]
        return n

    for a in aretes:
        a["a"], a["b"] = racine(a["a"]), racine(a["b"])
    # liaison manquante de la BD TOPO : sortie du tunnel de Portier vers le boulevard Louis II (18 m)
    noeuds = sorted({a["a"] for a in aretes} | {a["b"] for a in aretes})
    proche = lambda x, y: min(noeuds, key=lambda n: (n[0] - x) ** 2 + (n[1] - y) ** 2)
    na, nb = proche(596, 210), proche(596, 192)
    aretes.append({"a": na, "b": nb, "L": math.dist(na, nb), "pts": [na, nb], "nom": "LIAISON", "pos": "0", "larg": None})
    return aretes


def chemin(aretes):
    adj = {}
    for i, a in enumerate(aretes):
        adj.setdefault(a["a"], []).append((a["b"], i, False))
        adj.setdefault(a["b"], []).append((a["a"], i, True))
    noeuds = list(adj)
    proche = lambda x, y: min(noeuds, key=lambda n: (n[0] - x) ** 2 + (n[1] - y) ** 2)

    def plus_court(s, t):
        dist, prev, q = {s: 0}, {}, [(0, s)]
        while q:
            d, u = heapq.heappop(q)
            if u == t:
                break
            if d > dist.get(u, 1e18):
                continue
            for v, i, rev in adj[u]:
                nd = d + aretes[i]["L"]
                if nd < dist.get(v, 1e18):
                    dist[v], prev[v] = nd, (u, i, rev)
                    heapq.heappush(q, (nd, v))
        p, u = [], t
        while u != s:
            u, i, rev = prev[u][0], prev[u][1], prev[u][2]
            p.append((i, rev))
        return p[::-1]

    ns = [proche(x, y) for _, x, y in PASSAGES]
    for (nom, x, y), n in zip(PASSAGES, ns):
        if math.dist(n, (x, y)) > 25:
            print(f"  ATTENTION : le passage « {nom} » est à {math.dist(n, (x, y)):.0f} m du réseau")
    p = []
    for s, t in zip(ns, ns[1:]):
        p += plus_court(s, t)
    return p


# ---------------------------------------------------------------- relief

def charger_mnt():
    """MNT à 1 m sur x 1 055 000–1 057 000, y 6 302 000–6 305 000 (Lambert-93) ; mer à 0 faute de dalle."""
    z = np.zeros((3000, 2000), np.float32)
    for kx in (1055, 1056):
        for ky in (6303, 6304):
            f = DONNEES / "mnt" / f"LHD_FXX_{kx}_{ky}_MNT_O_0M50_LAMB93_IGN69.tif"
            if not f.exists():
                continue
            a = np.array(Image.open(f), np.float32)[::2, ::2]
            a[a < -100] = 0
            r0, c0 = 6305000 - ky * 1000, kx * 1000 - 1055000
            z[r0:r0 + 1000, c0:c0 + 1000] = a
    return z


def echantillon(Z, x, y):
    """Altitude (bilinéaire) aux points (x, y) du repère local."""
    c = x + ORIGINE[0] - 1055000 - 0.5
    r = 6305000 - (y + ORIGINE[1]) - 0.5
    c0 = np.clip(np.floor(c).astype(int), 0, Z.shape[1] - 2)
    r0 = np.clip(np.floor(r).astype(int), 0, Z.shape[0] - 2)
    fc, fr = np.clip(c - c0, 0, 1), np.clip(r - r0, 0, 1)
    return (Z[r0, c0] * (1 - fc) * (1 - fr) + Z[r0, c0 + 1] * fc * (1 - fr)
            + Z[r0 + 1, c0] * (1 - fc) * fr + Z[r0 + 1, c0 + 1] * fc * fr)


# ---------------------------------------------------------------- utilitaires de courbes

def periodique_gauss(a, sigma_pas):
    """Lissage gaussien d'une courbe fermée (tableau n × k), sigma en nombre de points."""
    n = len(a)
    r = int(4 * sigma_pas)
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma_pas) ** 2)
    k /= k.sum()
    ext = np.concatenate([a[-r:], a, a[:r]])
    if a.ndim == 1:
        return np.convolve(ext, k, mode="valid")
    return np.stack([np.convolve(ext[:, i], k, mode="valid") for i in range(a.shape[1])], 1)


def reechantillonner(pts, pas):
    """Courbe fermée → points régulièrement espacés (longueur d'arc)."""
    fermee = np.vstack([pts, pts[:1]])
    d = np.hypot(*np.diff(fermee, axis=0).T)
    s = np.concatenate([[0], np.cumsum(d)])
    n = int(round(s[-1] / pas))
    t = np.linspace(0, s[-1], n, endpoint=False)
    return np.stack([np.interp(t, s, fermee[:, 0]), np.interp(t, s, fermee[:, 1])], 1), s[-1]


def sol_terrain(h, px, py):
    """Altitude du terrain fabriqué (grille h, rangée 0 au nord) aux points (px, py) du repère local."""
    c = (px - TERRAIN["x0"]) / TERRAIN["pas"] - 0.5
    r = (TERRAIN["y1"] - py) / TERRAIN["pas"] - 0.5
    c0 = np.clip(np.floor(c).astype(int), 0, h.shape[1] - 2)
    r0 = np.clip(np.floor(r).astype(int), 0, h.shape[0] - 2)
    fc, fr = np.clip(c - c0, 0, 1), np.clip(r - r0, 0, 1)
    return (h[r0, c0] * (1 - fc) * (1 - fr) + h[r0, c0 + 1] * fc * (1 - fr)
            + h[r0 + 1, c0] * (1 - fc) * fr + h[r0 + 1, c0 + 1] * fc * fr)


def couvre_tunnel(ax, xs, ys, idx_tun):
    """Vrai si un point de l'axe du tunnel tombe dans l'emprise (polygone ax)."""
    k = np.where(idx_tun)[0]
    bx0, by0 = int(ax[:, 0].min()) - 1, int(ax[:, 1].min()) - 1
    loc = Image.new("L", (int(ax[:, 0].max()) - bx0 + 3, int(ax[:, 1].max()) - by0 + 3), 0)
    ImageDraw.Draw(loc).polygon([(q[0] - bx0, loc.size[1] - (q[1] - by0)) for q in ax], fill=255)
    m = np.array(loc) > 0
    px, py = (xs[k] - bx0).astype(int), (loc.size[1] - (ys[k] - by0)).astype(int)
    ok = (px >= 0) & (px < m.shape[1]) & (py >= 0) & (py < m.shape[0])
    return bool(ok.any() and m[py[ok], px[ok]].any())


def chicane(pts, Z, bats):
    """Nouvelle chicane (droite-gauche) après la sortie du tunnel : l'axe des routes y est droit. L'axe est décalé
    latéralement d'une bosse en cosinus surélevé (AMPLITUDE m sur LONGUEUR m), du côté où il y a de la place
    (ni immeuble ni mer sur toute la largeur de la piste décalée)."""
    pas = np.hypot(*(np.roll(pts, -1, 0) - pts).T).mean()
    sortie = np.array(PASSAGES[5][1:])
    c0 = int(np.argmin(np.hypot(pts[:, 0] - sortie[0], pts[:, 1] - sortie[1])))
    i0, i1 = c0 + int(CHICANE_DEBUT / pas), c0 + int((CHICANE_DEBUT + CHICANE_LONGUEUR) / pas)
    idx = np.arange(i0, i1 + 1) % len(pts)
    tang = np.roll(pts, -1, 0) - np.roll(pts, 1, 0)
    tang /= np.hypot(*tang.T)[:, None]
    normale = np.stack([tang[:, 1], -tang[:, 0]], 1)            # vers la droite
    u = (np.arange(i0, i1 + 1) - i0) / (i1 - i0)
    bosse = CHICANE_AMPLITUDE * (1 - np.cos(2 * np.pi * u)) / 2
    # carte des obstacles à 1 m : immeubles et mer
    x0, x1, y0, y1 = -50, 900, -450, 520
    img = Image.new("L", (x1 - x0, y1 - y0), 0)
    dd = ImageDraw.Draw(img)
    for f in bats:
        g = f["geometry"]
        for poly in (g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]):
            a = [local(q) for q in poly[0]]
            if any(x0 < q[0] < x1 and y0 < q[1] < y1 for q in a):
                # les bâtiments qui recouvrent la route elle-même (passages couverts, tunnel) ne bloquent pas
                bx0, by0 = int(min(q[0] for q in a)) - 1, int(min(q[1] for q in a)) - 1
                loc = Image.new("L", (int(max(q[0] for q in a)) - bx0 + 3, int(max(q[1] for q in a)) - by0 + 3), 0)
                ImageDraw.Draw(loc).polygon([(q[0] - bx0, loc.size[1] - (q[1] - by0)) for q in a], fill=255)
                m = np.array(loc) > 0
                px, py = (pts[:, 0] - bx0).astype(int), (loc.size[1] - (pts[:, 1] - by0)).astype(int)
                dedans = (px >= 0) & (px < m.shape[1]) & (py >= 0) & (py < m.shape[0])
                if dedans.any() and m[py[dedans], px[dedans]].any():
                    continue
                dd.polygon([(q[0] - x0, y1 - q[1]) for q in a], fill=255)
    obst = np.array(img) > 0

    def libre(p):
        i, j = int(p[0] - x0), int(y1 - p[1])
        if not (0 <= i < obst.shape[1] and 0 <= j < obst.shape[0]):
            return False
        return not obst[j, i] and echantillon(Z, np.array([p[0]]), np.array([p[1]]))[0] > 0.9
    #print('  debug', [(int(pts[k][0]), int(pts[k][1]), bool(obst[int(y1 - pts[k][1]), int(pts[k][0] - x0)]), round(float(echantillon(Z, pts[k:k+1, 0], pts[k:k+1, 1])[0]), 1)) for k in idx[::10]])
    meilleur = None
    for cote in (1, -1):
        marge = min(
            min(1e9 if libre(pts[k] + normale[k] * cote * (bosse[m] + e)) else e
                for e in np.arange(0, 6.5 + 5.25 + 1.5, 1.0))
            for m, k in enumerate(idx))
        print(f"  chicane : côté {'droit' if cote > 0 else 'gauche'}, premier obstacle à {marge:.1f} m du bord de la piste décalée")
        # on préfère le décalage à droite (entrée de chicane à droite, comme en course) s'il laisse la place
        if meilleur is None or (marge > meilleur[0] and meilleur[0] < 5.75):
            meilleur = (marge, cote)
    cote = meilleur[1]
    # l'entrée de la chicane se fait du côté opposé au décalage (droite d'abord quand le décalage est à gauche)
    nouv = pts.copy()
    nouv[idx] = pts[idx] + normale[idx] * (cote * bosse)[:, None]
    return reechantillonner(nouv, PAS)


def voie_des_stands(xs, ys, larg, cap, pas, total):
    """Voie des stands : axe (mêmes indices que la piste) à droite de la ligne droite, avec entrée coupant l'épingle d'Antony Noghès
    par l'intérieur, voie parallèle de 7 m (centre à 12,3 m de l'axe), sortie à droite de la ligne jaune de Sainte-Dévote.
    Retourne les points de la voie pour les indices i0 … i0 + n − 1 (modulo n), ou None."""
    n = len(xs)
    L = total
    dl = L - 3081.67                          # les abscisses ci-dessous ont été relevées pour un tour de 3 081,67 m
    s_a, s_b = 2722.0 + dl, 2832.0 + dl                  # début et fin de l'entrée (coupe de l'épingle)
    s_c, s_d = L + 112.0, L + 168.0            # fin de la voie parallèle, puis arrivée sur le bord droit de la piste
    s_e, s_f = L + 218.0, L + 265.0            # sortie : voie de 3,6 m le long du bord droit, puis fusion avec la piste
    DEC, LV, LS, DS = 12.3, 7.0, 3.6, 4.5
    BAIE = 2.2                                 # écart de la voiture vers la droite pour se garer devant le stand      # décalage et largeur de la voie ; largeur et décalage de la voie de sortie
    ia, ib, ic = int(s_a / pas), int(s_b / pas), int(s_f / pas)
    smooth = lambda t: t * t * (3 - 2 * t)
    nx, ny = np.cos(cap), -np.sin(cap)
    P0 = np.array([xs[ia % n], ys[ia % n]])
    P1 = np.array([xs[ib % n] + nx[ib % n] * DEC, ys[ib % n] + ny[ib % n] * DEC])
    ch = np.linalg.norm(P1 - P0)
    T0 = np.array([np.sin(cap[ia % n]), np.cos(cap[ia % n])]) * ch
    T1 = np.array([np.sin(cap[ib % n]), np.cos(cap[ib % n])]) * ch
    pts, lg, dec = [], [], []
    for i in range(ia, ic + 1):
        k = i % n
        s = i * pas
        if i <= ib:
            t = (i - ia) / (ib - ia)
            h00, h10, h01, h11 = 2 * t**3 - 3 * t**2 + 1, t**3 - 2 * t**2 + t, -2 * t**3 + 3 * t**2, t**3 - t**2
            q = h00 * P0 + h10 * T0 + h01 * P1 + h11 * T1
            w = larg[k] + (LV - larg[k]) * smooth(t)
            d = DEC * smooth(t)
        else:
            if s <= s_c:
                # baie du stand : la voie s'élargit vers la droite (bord gauche fixe, voie rapide libre) ; l'axe s'y décale de BAIE m
                e = smooth(min(1, max(0, (s - 2990 - dl) / 55))) * (1 - smooth(min(1, max(0, (s - 3110 - dl) / 50))))
                d, w = DEC + BAIE * e, LV + 2 * BAIE * e
            elif s <= s_d:
                t = smooth((s - s_c) / (s_d - s_c)); d, w = DEC + (DS - DEC) * t, LV + (LS - LV) * t
            elif s <= s_e: d, w = DS, LS
            else:
                t = smooth(min(1, (s - s_e) / (s_f - s_e))); d, w = DS * (1 - t), LS + (larg[k] - LS) * t
            q = np.array([xs[k] + nx[k] * d, ys[k] + ny[k] * d])
        pts.append(q); lg.append(w); dec.append(d)
    pts = np.array(pts)
    return {"i0": ia, "n": ic - ia + 1, "x": pts[:, 0], "y": pts[:, 1], "largeur": lg, "decal": dec,
            "s_entree": 2745.0 + dl, "s_sortie": L + 135.0, "limite": 60, "longueur": L + 135.0 - 2745.0,
            "s_boxes": [2850.0 + dl, L + 70.0], "ouverture": [[s_a - 4, s_b + 4], [L + 125.0, s_f + 6]]}


def main():
    print("Réseau routier…")
    aretes = charger_routes()
    p = chemin(aretes)
    brut, tunnel_pts, largeurs = [], [], []
    for i, rev in p:
        a = aretes[i]
        pts = a["pts"][::-1] if rev else a["pts"]
        for q in pts:
            if not brut or math.dist(brut[-1], q) > 0.01:
                brut.append(q)
                largeurs.append(float(a["larg"]) if a["larg"] and 6 <= float(a["larg"]) <= 16 else LARGEUR_DEFAUT)
                if a["pos"] == "-1":
                    tunnel_pts.append(q)
    brut = np.array(brut[:-1] if math.dist(brut[0], brut[-1]) < 3 else brut)
    largeurs = np.array(largeurs[:len(brut)])
    print(f"  chemin brut : {len(brut)} points, {sum(math.dist(brut[i], brut[i - 1]) for i in range(len(brut))):.0f} m")

    # Lissage (écarte les coudes de l'axe des routes) puis pas régulier de ~2 m
    fin, _ = reechantillonner(brut, 1.0)
    lisse = periodique_gauss(fin, 4.5)
    # Rayon minimal : là où l'axe des routes fait un coude plus serré que RAYON_MINI, on le remplace
    # progressivement par une version plus lissée (épingles dont la boucle de la route est trop étroite)
    fort = periodique_gauss(fin, 16.0)
    for _ in range(12):
        d1 = np.roll(lisse, -1, 0) - lisse
        cp = np.arctan2(d1[:, 0], d1[:, 1])
        dc = (cp - np.roll(cp, 1) + np.pi) % (2 * np.pi) - np.pi
        k = np.abs(periodique_gauss(dc / (np.hypot(*d1.T) + 1e-9), 3.0))
        w = periodique_gauss(np.convolve((k > 1 / RAYON_MINI).astype(float), np.ones(61), "same").clip(0, 1), 15.0)
        if k.max() <= 1 / RAYON_MINI * 1.05:
            break
        lisse = (1 - w[:, None]) * lisse + w[:, None] * fort
        fort = periodique_gauss(fort, 3.0)
    pts, total = reechantillonner(lisse, PAS)
    # Épingle du Grand Hôtel : la boucle de la route est très serrée (rayon d'axe ~3 m) et irrégulière. On la remplace par deux
    # alignements droits raccordés par un demi-cercle (rayon = demi-écart des deux branches, ~7 m), au même endroit : l'extérieur
    # du virage devient un arc régulier et la chaussée garde sa pleine largeur.
    ex, ey = next((x, y) for nom, x, y in VIRAGES if nom.startswith("Épingle"))
    n0 = len(pts)
    d1 = np.roll(pts, -1, 0) - pts
    cp = np.arctan2(d1[:, 0], d1[:, 1])
    dc = np.abs((cp - np.roll(cp, 1) + np.pi) % (2 * np.pi) - np.pi) / (np.hypot(*d1.T) + 1e-9)
    cand = np.where(np.hypot(pts[:, 0] - ex, pts[:, 1] - ey) < 45)[0]
    c = int(cand[np.argmax(dc[cand])])                       # sommet de la boucle
    ia = c - int(round(24 / PAS))                              # sur la première branche, avant la boucle
    if 5 < ia < c < n0 - 60:
        A = pts[ia]
        dirA = (pts[ia + 3] - pts[ia - 3]) / np.linalg.norm(pts[ia + 3] - pts[ia - 3])
        gauche = np.array([-dirA[1], dirA[0]]) * (1 if dirA[0] * (pts[c] - A)[1] - dirA[1] * (pts[c] - A)[0] > 0 else -1)   # côté de la deuxième branche
        T0 = 7.0                                               # alignement droit avant le demi-cercle
        along = (pts[c:c + 80] - A) @ dirA
        jb = int(np.argmax(along <= T0))                       # première branche de retour à l'abscisse T0
        ib = c + jb
        D = float((pts[ib] - A) @ gauche)
        R = D / 2
        Ap = A + dirA * T0
        centre = Ap + gauche * R
        droit = [A + dirA * t for t in np.arange(0, T0, PAS)]
        arc = [centre + R * (-gauche * math.cos(th) + dirA * math.sin(th)) for th in np.linspace(0, math.pi, max(8, int(math.pi * R / PAS)))]
        nouveau = np.array(droit + arc)
        print(f"  épingle : branches écartées de {D:.1f} m, demi-cercle de rayon {R:.1f} m (boucle d'origine : {np.hypot(*d1[ia:ib].T).sum():.0f} m → {np.hypot(*np.diff(nouveau, axis=0).T).sum():.0f} m)")
        pts = np.vstack([pts[:ia], nouveau, pts[ib:]])
    pts, total = reechantillonner(pts, PAS)
    Z = charger_mnt()
    bats = json.loads((DONNEES / "batiment.geojson").read_text(encoding="utf-8"))["features"]
    pts, total = chicane(pts, Z, bats)
    n = len(pts)
    pas = total / n
    xs, ys = pts[:, 0], pts[:, 1]
    # largeur : valeur de l'arête la plus proche, lissée
    larg = np.array([largeurs[int(np.argmin(np.hypot(brut[:, 0] - x, brut[:, 1] - y)))] for x, y in pts])
    larg = np.full(n, LARGEUR_DEFAUT)   # largeur imposée : 11 m (les largeurs de la BD TOPO, rarement renseignées, ne sont pas fiables)

    # Ligne de départ : 25 m avant le point « départ »
    dep = np.array(PASSAGES[0][1:])
    i_dep = int(np.argmin(np.hypot(xs - dep[0], ys - dep[1])))
    i0 = (i_dep - int(round(DEBUT_AVANT_VIRAGE / pas))) % n
    xs, ys, larg = np.roll(xs, -i0), np.roll(ys, -i0), np.roll(larg, -i0)
    arc = np.arange(n) * pas

    dx, dy = np.diff(np.append(xs, xs[0])), np.diff(np.append(ys, ys[0]))
    cap = np.arctan2(dx, dy)
    dcap = (np.diff(np.append(cap, cap[0])) + np.pi) % (2 * np.pi) - np.pi
    courbure = periodique_gauss(dcap / np.hypot(dx, dy), 1.5)
    # la piste ne peut pas être plus large que le double du rayon (sinon le bord intérieur se replie)
    larg = periodique_gauss(np.minimum(larg, 1.8 / np.maximum(np.abs(courbure), 1e-3)), 3.0)
    # idem avec le rayon mesuré entre points voisins (la courbure lissée ci-dessus sous-estime les coudes très serrés d'une épingle) :
    # la chaussée se rétrécit au sommet du virage pour que son bord intérieur, les vibreurs et la glissière ne se replient pas
    dcr = np.abs((np.roll(cap, -1) - cap + np.pi) % (2 * np.pi) - np.pi) / (np.hypot(dx, dy) + 1e-9)
    kmax = np.max([np.roll(dcr, j) for j in range(-4, 5)], axis=0)
    larg = np.minimum(larg, periodique_gauss(1.7 / np.maximum(kmax, 1e-3), 1.5))
    sens_horaire = np.sum(dx * (np.append(ys[1:], ys[0]) + ys)) > 0

    # Altitude de l'axe : MNT lissé ; dans le tunnel, interpolation entre les deux entrées
    print("Relief…")
    zs = periodique_gauss(echantillon(Z, xs, ys), 6.0)
    tun = None
    if tunnel_pts:
        idx = sorted({int(np.argmin(np.hypot(xs - q[0], ys - q[1]))) for q in tunnel_pts})
        # la plus longue suite d'indices consécutifs (le tunnel ne passe pas par la ligne de départ)
        a, b = idx[0], idx[-1]
        tun = {"debut": round(float(arc[a]), 1), "fin": round(float(arc[b]), 1)}
        # altitudes de part et d'autre : moyennes sur quelques mètres de route ouverte (le MNT est faussé tout près des
        # portails par les ouvrages et les immeubles), puis profil linéaire dans le tunnel
        za = float(np.mean(zs[max(a - 22, 0):max(a - 6, 1)]))
        zb = float(np.mean(zs[min(b + 25, n - 2):min(b + 45, n - 1)]))
        for i in range(a, b + 1):
            zs[i] = za + (zb - za) * (i - a) / (b - a)
        print(f"  tunnel : {tun['debut']:.0f} → {tun['fin']:.0f} m (altitude {za:.1f} → {zb:.1f} m)")
    # pente limitée à 9 % (le MNT a des ressauts aux ouvrages), en avant puis en arrière, puis léger lissage
    pmax = 0.09 * pas
    for _ in range(2):
        for i in range(1, 2 * n):
            zs[i % n] = min(max(zs[i % n], zs[(i - 1) % n] - pmax), zs[(i - 1) % n] + pmax)
        for i in range(2 * n - 2, -1, -1):
            zs[i % n] = min(max(zs[i % n], zs[(i + 1) % n] - pmax), zs[(i + 1) % n] + pmax)
    zs = periodique_gauss(zs, 2.0)

    # Virages nommés
    virages = []
    for nom, x, y in VIRAGES:
        c = int(np.argmin(np.hypot(xs - x, ys - y)))
        if math.hypot(xs[c] - x, ys[c] - y) > 40:
            print(f"  ATTENTION : virage « {nom} » à {math.hypot(xs[c] - x, ys[c] - y):.0f} m du tracé")
        a = c
        while abs(courbure[(a - 1) % n]) > 1 / 200 and c - a < 120:
            a -= 1
        b = c
        while abs(courbure[(b + 1) % n]) > 1 / 200 and b - c < 120:
            b += 1
        if b - a < 8:
            a, b = c - 10, c + 10
        virages.append({"nom": nom, "debut": round(float(arc[a % n]), 1), "fin": round(float(arc[b % n]), 1) if b < n else round(float(arc[b % n] + total), 1),
                        "sens": "droite" if courbure[c] > 0 else "gauche"})
    virages.sort(key=lambda v: v["debut"])

    # Contrôles
    pm = np.stack([xs, ys], 1)
    voisins = int(80 / pas)
    mini = 1e9
    for i in range(0, n, 3):
        d = np.hypot(*(pm - pm[i]).T)
        d[[(i + j) % n for j in range(-voisins, voisins + 1)]] = 1e9
        mini = min(mini, d.min())
    print(f"{n} points, longueur {total:.0f} m (officielle {LONGUEUR_OFFICIELLE:.0f}), écart minimal entre deux parties {mini:.0f} m, "
          f"altitude {zs.min():.0f}–{zs.max():.0f} m, rayon minimal {1 / np.abs(courbure).max():.1f} m, "
          f"{'sens des aiguilles d’une montre' if sens_horaire else 'SENS INVERSE'}")
    for v in virages:
        print(f"  {v['nom']:<26} {v['debut']:7.0f} → {v['fin']:7.0f} m  {v['sens']}")

    # ---------------------------------------------------------------- voie des stands
    stands = voie_des_stands(xs, ys, larg, cap, pas, total)
    idx_t = np.zeros(n, bool)
    if tun:
        idx_t[int(tun["debut"] / pas):int(tun["fin"] / pas) + 1] = True
    xr, yr, zr, lr, tr = xs, ys, zs, larg, idx_t
    if stands:
        ids = [(stands["i0"] + k) % n for k in range(stands["n"])]
        sup = [k for k, i in enumerate(ids) if abs(stands["decal"][k]) > 0.5]
        xr = np.concatenate([xs, np.array(stands["x"])[sup]])
        yr = np.concatenate([ys, np.array(stands["y"])[sup]])
        zr = np.concatenate([zs, zs[[ids[k] for k in sup]]])
        lr = np.concatenate([larg, np.array(stands["largeur"])[sup] + 2.0])
        tr = np.concatenate([idx_t, np.zeros(len(sup), bool)])
        # zone dégagée à droite de la voie parallèle (côté garages) : une route virtuelle, 14 m plus à droite, aplanit le terrain
        # au niveau de la voie et écarte les bâtiments
        par = [k for k in range(stands["n"]) if 12.25 <= stands["decal"][k] <= 15.0]
        ncap = np.array([np.cos(cap[ids[k]]) for k in par]), np.array([-np.sin(cap[ids[k]]) for k in par])
        vx = np.array(stands["x"])[par] + ncap[0] * 14.0
        vy = np.array(stands["y"])[par] + ncap[1] * 14.0
        xr, yr = np.concatenate([xr, vx]), np.concatenate([yr, vy])
        zr = np.concatenate([zr, zs[[ids[k] for k in par]]])
        lr = np.concatenate([lr, np.full(len(par), 16.0)])
        tr = np.concatenate([tr, np.zeros(len(par), bool)])
        print(f"  voie des stands : {stands['s_entree']:.0f} → {stands['s_sortie']:.0f} m ({stands['longueur']:.0f} m de voie)")

    donnees = {
        "nom": "Circuit de Monaco (axe des routes, IGN BD TOPO et LiDAR HD)",
        "longueur": round(total, 2), "pas": round(pas, 4), "n": n,
        "x": [round(float(v), 2) for v in xs], "y": [round(float(v), 2) for v in ys], "z": [round(float(v), 2) for v in zs],
        "largeur": [round(float(v), 2) for v in larg], "courbure": [round(float(v), 5) for v in courbure],
        "virages": virages, "origine_l93": list(ORIGINE),
    }
    if tun:
        donnees["tunnel"] = tun
    if stands:
        donnees["stands"] = {k: ([round(float(v), 2) for v in stands[k]] if k in ("x", "y", "largeur", "decal") else stands[k])
                             for k in ("i0", "n", "x", "y", "largeur", "decal", "s_entree", "s_sortie", "limite", "longueur", "s_boxes", "ouverture")}
    (RACINE / "static" / "circuit.json").write_text(json.dumps(donnees, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # ---------------------------------------------------------------- terrain
    T = TERRAIN
    nx, ny = int((T["x1"] - T["x0"]) / T["pas"]), int((T["y1"] - T["y0"]) / T["pas"])
    gx = T["x0"] + (np.arange(nx) + 0.5) * T["pas"]
    gy = T["y1"] - (np.arange(ny) + 0.5) * T["pas"]          # première rangée au nord
    bloc = int(T["pas"])
    c0 = int(T["x0"] + ORIGINE[0] - 1055000)
    r0 = int(6305000 - (T["y1"] + ORIGINE[1]))
    sous = Z[r0:r0 + ny * bloc, c0:c0 + nx * bloc]
    h = sous.reshape(ny, bloc, nx, bloc).mean(axis=(1, 3))
    # Terrassement : la plate-forme de la piste est gardée plane en travers et raccordée au terrain sur quelques mètres
    X, Y = np.meshgrid(gx, gy)
    tx, ty = X.ravel(), Y.ravel()
    dmin = np.full(tx.size, 1e9)
    zroute = np.zeros(tx.size)
    demi = np.zeros(tx.size)
    idx_tun = np.zeros(n, bool)
    if tun:
        idx_tun[int(tun["debut"] / pas):int(tun["fin"] / pas) + 1] = True
    tun_pt = np.zeros(tx.size, bool)
    plafond = np.full(tx.size, np.inf)      # altitude maximale du terrain : sous toute route voisine (épingle, deux tronçons côte à côte)
    reach = lr / 2 + 6.0
    for k in range(0, tx.size, 4000):
        sl = slice(k, k + 4000)
        d = np.hypot(tx[sl, None] - xr[None, :], ty[sl, None] - yr[None, :])
        plafond[sl] = np.where((d < reach[None, :]) & ~tr[None, :], zr[None, :] - 0.25, np.inf).min(1)
        j = d.argmin(1)
        dmin[sl] = d[np.arange(d.shape[0]), j]
        zroute[sl] = zr[j]
        demi[sl] = lr[j] / 2
        tun_pt[sl] = tr[j]
    w = np.clip((dmin - (demi + 1.5)) / 9.0, 0, 1)
    w = w * w * (3 - 2 * w)
    hv = h.ravel()
    # au-dessus du tunnel, le terrain reste au moins 9 m au-dessus de la chaussée (voûte de 7 m + dalle)
    hv = np.where(tun_pt, np.maximum(hv, zroute + 9.0), hv)
    sol = np.where(tun_pt, hv, zroute - 0.12 + (hv - (zroute - 0.12)) * w)
    sol = np.where(dmin < demi + 10.5, sol, hv)
    sol = np.where(tun_pt, sol, np.minimum(sol, plafond))
    h = sol.reshape(ny, nx)
    (RACINE / "static" / "terrain.bin").write_bytes(np.round(h * 10).astype("<i2").tobytes())
    (RACINE / "static" / "terrain.json").write_text(json.dumps({
        "x0": T["x0"], "y1": T["y1"], "pas": T["pas"], "nx": nx, "ny": ny, "echelle": 10,
        "origine_l93": list(ORIGINE), "source": "IGN LiDAR HD (MNT 50 cm), moyenné par mailles de 5 m"}), encoding="utf-8")
    print(f"terrain : {nx} × {ny} points, altitude {h.min():.1f}–{h.max():.1f} m")
    # les bateaux du port (relevés par le LiDAR) sont remplacés par de la mer
    import retirer_bateaux
    retirer_bateaux.main()

    # ---------------------------------------------------------------- bâtiments
    sortie, ignores, sans_hauteur = [], 0, 0
    marge = 40
    for f in bats:
        P = f["properties"]
        g = f["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        for poly in polys:
            anneau = [local(p) for p in poly[0]]
            if len(anneau) > 1 and anneau[0] == anneau[-1]:
                anneau = anneau[:-1]
            if len(anneau) < 3:
                continue
            ax = np.array(anneau)
            if (ax[:, 0].max() < T["x0"] + marge or ax[:, 0].min() > T["x1"] - marge
                    or ax[:, 1].max() < T["y0"] + marge or ax[:, 1].min() > T["y1"] - marge):
                continue
            haut = P.get("hauteur")
            if not haut:
                sans_hauteur += 1
                haut = 6.0
            if haut < 2.5:
                ignores += 1
                continue
            # jamais sur la piste (sauf au-dessus du tunnel)
            d = np.hypot(ax[:, None, 0] - xr[None, :], ax[:, None, 1] - yr[None, :])
            j = d.argmin(1)
            if np.any((d.min(1) < lr[j] / 2 + 1.5) & ~tr[j]):
                ignores += 1
                continue
            base = float(echantillon(Z, ax[:, 0], ax[:, 1]).min())
            # pied du mur : sous le terrain terrassé aussi (sinon l'immeuble flotte au bord de la route)
            pied = min(base, float(sol_terrain(h, ax[:, 0], ax[:, 1]).min()))
            # au-dessus du tunnel : le mur ne descend pas dans le tunnel (on verrait les fondations à l'intérieur)
            sur_tunnel = tun is not None and (np.any(tr[j] & (d.min(1) < lr[j] / 2 + 4)) or couvre_tunnel(ax, xs, ys, idx_tun))
            if sur_tunnel:
                k = np.where(idx_tun)[0]
                dk = np.hypot(ax[:, None, 0] - xs[None, k], ax[:, None, 1] - ys[None, k]).min(0)
                proches = k[dk < 40]
                pied = max(pied, float(zs[proches].max()) + 9.0) if len(proches) else pied
            sortie.append([round(base, 1), round(float(haut), 1), [round(float(v), 1) for v in ax.ravel()], round(pied - 1.0, 1)])
    (RACINE / "static" / "batiments.json").write_text(json.dumps(
        {"origine_l93": list(ORIGINE), "source": "IGN BD TOPO (emprise, hauteur) et LiDAR HD (sol)", "b": sortie},
        separators=(",", ":")), encoding="utf-8")
    print(f"bâtiments : {len(sortie)} (ignorés : {ignores} sur la piste ou trop bas ; hauteur inconnue, prise à 6 m : {sans_hauteur})")

    # ---------------------------------------------------------------- aperçu
    img = Image.new("RGB", (1000, 1000), "white")
    dd = ImageDraw.Draw(img)
    x0, x1, y0, y1 = -150, 900, -500, 560
    e = 1000 / max(x1 - x0, y1 - y0)
    Q = lambda x, y: ((x - x0) * e, (y1 - y) * e)
    for _, bh, anneau, _p in sortie:
        a = np.array(anneau).reshape(-1, 2)
        if len(a) >= 3:
            dd.polygon([Q(*p) for p in a], fill=(200, 200, 200))
    dd.line([Q(xs[i], ys[i]) for i in range(n)] + [Q(xs[0], ys[0])], fill=(200, 20, 20), width=4)
    for v in virages:
        i = int(((v["debut"] + v["fin"]) / 2) / pas) % n
        dd.text((Q(xs[i], ys[i])[0] + 8, Q(xs[i], ys[i])[1]), v["nom"], fill=(0, 0, 120))
    dd.ellipse([Q(xs[0], ys[0])[0] - 6, Q(xs[0], ys[0])[1] - 6, Q(xs[0], ys[0])[0] + 6, Q(xs[0], ys[0])[1] + 6], fill=(0, 160, 0))
    img.save(RACINE / "circuit" / "apercu.png")


if __name__ == "__main__":
    main()
