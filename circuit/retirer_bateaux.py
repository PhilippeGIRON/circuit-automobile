"""Retire les bateaux du port de Monaco dans le terrain : ils sont de petites bosses isolées au milieu de l'eau (le LiDAR a relevé les coques et
les mâts). On les remplace par de la mer.

Méthode : les mailles de terre (altitude ≥ 0,7 m) qui disparaissent quand on enlève tout ce qui fait moins de 7 mailles (35 m) de large (ouverture
morphologique) et qui sont à moins de 20 m d'une grande étendue d'eau sont des bateaux (ou des pontons trop fins pour être utiles) ; elles
sont mises au niveau de la mer, ainsi que le fond irrégulier des mailles d'eau voisines. Le quai, large, et tout ce qui est à moins de 14 m d'une route sont conservés.

Usage : `python circuit/retirer_bateaux.py` (retouche static/terrain.bin en place ; sans effet une seconde fois),
ou appelé par `relever_monaco.py` juste avant l'écriture du terrain.
"""
import json
from pathlib import Path

import numpy as np

RACINE = Path(__file__).resolve().parent.parent
BOITE = (20.0, 520.0, -600.0, 120.0)   # port Hercule (x min, x max, y min, y max du repère local) : le reste de la côte n'est pas touché
HAUTEUR_MAX = 20.0        # on ne retire rien de plus haut (falaises, immeubles au bord de l'eau)
NIVEAU_MER = 0.0          # altitude donnée à l'eau (m)
SEUIL_TERRE = 0.7         # au-dessus : terre ou bateau (cf. couleur de la mer dans vue3d.js)


def _decaler(m, dj, di):
    r = np.zeros_like(m)
    ny, nx = m.shape
    r[max(0, dj):ny + min(0, dj), max(0, di):nx + min(0, di)] = m[max(0, -dj):ny - max(0, dj), max(0, -di):nx - max(0, di)]
    return r


def _erosion(m, r):
    out = m.copy()
    for dj in range(-r, r + 1):
        for di in range(-r, r + 1):
            out &= _decaler(m, dj, di)
    return out


def _dilatation(m, r):
    out = m.copy()
    for dj in range(-r, r + 1):
        for di in range(-r, r + 1):
            out |= _decaler(m, dj, di)
    return out


def _composantes(m):
    """Taille de la composante connexe (4-voisinage) de chaque maille vraie, par propagation d'étiquettes."""
    ny, nx = m.shape
    etiq = np.zeros(m.shape, np.int32)
    n = 0
    tailles = [0]
    pile = []
    for j in range(ny):
        for i in range(nx):
            if m[j, i] and not etiq[j, i]:
                n += 1; etiq[j, i] = n; pile.append((j, i)); t = 0
                while pile:
                    a, b = pile.pop(); t += 1
                    for da, db in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        u, v = a + da, b + db
                        if 0 <= u < ny and 0 <= v < nx and m[u, v] and not etiq[u, v]:
                            etiq[u, v] = n; pile.append((u, v))
                tailles.append(t)
    return etiq, np.array(tailles)


def retirer_bateaux(h, x0, y1, pas, route_x, route_y, route_larg, rayon_route=14.0):
    """h : altitudes (rangée 0 au nord), route_* : axe et largeur du circuit (et de la voie des stands). Retourne (h corrigé, nombre de mailles changées)."""
    ny, nx = h.shape
    eau = h < SEUIL_TERRE
    etiq, tailles = _composantes(eau)
    grande = np.isin(etiq, np.nonzero(tailles > 3000)[0]) & eau            # la rade : grandes étendues d'eau
    pres_eau = _dilatation(grande, 4)                                       # à moins de 20 m de la rade
    terre = ~eau
    ouverte = _dilatation(_erosion(terre, 3), 3)                            # ce qui est plus large que 7 mailles (35 m)
    bateaux = terre & ~ouverte & pres_eau
    # protection : à moins de `rayon_route` d'une route
    jj, ii = np.mgrid[0:ny, 0:nx]
    px = x0 + (ii + 0.5) * pas; py = y1 - (jj + 0.5) * pas
    dmin = np.full(h.shape, np.inf)
    for k in range(0, len(route_x), 3):
        dmin = np.minimum(dmin, np.hypot(px - route_x[k], py - route_y[k]) - route_larg[k] / 2)
    bateaux &= (dmin > rayon_route) & (h < HAUTEUR_MAX)
    bateaux |= eau & pres_eau & (dmin > rayon_route) & (h > NIVEAU_MER + 0.01) | eau & pres_eau & (dmin > rayon_route) & (h < NIVEAU_MER - 0.01)   # coques à moitié noyées, creux : fond plat
    # les mailles voisines des bateaux (flancs de coque) partent aussi
    bateaux |= _dilatation(bateaux, 1) & terre & pres_eau & (dmin > rayon_route) & (h < HAUTEUR_MAX)
    # îlots : petites masses de terre isolées dans la rade (restes de flottes serrées)
    etq, tl = _composantes(terre)
    petit = np.isin(etq, np.nonzero(tl < 400)[0]) & terre & pres_eau & (dmin > rayon_route) & (h < HAUTEUR_MAX)
    bateaux |= petit
    bateaux &= (px >= BOITE[0]) & (px <= BOITE[1]) & (py >= BOITE[2]) & (py <= BOITE[3])
    out = h.copy()
    out[bateaux] = NIVEAU_MER
    return out, int(bateaux.sum())


def main():
    d = json.loads((RACINE / "static" / "terrain.json").read_text(encoding="utf-8"))
    c = json.loads((RACINE / "static" / "circuit.json").read_text(encoding="utf-8"))
    h = np.frombuffer((RACINE / "static" / "terrain.bin").read_bytes(), dtype="<i2").reshape(d["ny"], d["nx"]) / d["echelle"]
    rx, ry, rl = list(c["x"]), list(c["y"]), list(c["largeur"])
    s = c.get("stands")
    if s:
        rx += list(s["x"]); ry += list(s["y"]); rl += list(s["largeur"])
    h2, n = retirer_bateaux(h, d["x0"], d["y1"], d["pas"], np.array(rx), np.array(ry), np.array(rl))
    (RACINE / "static" / "terrain.bin").write_bytes(np.round(h2 * d["echelle"]).astype("<i2").tobytes())
    print(f"bateaux retirés : {n} mailles de 5 m mises au niveau de la mer")


if __name__ == "__main__":
    main()
