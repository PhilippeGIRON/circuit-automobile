// Piste : l'axe du circuit (x est, y nord, z haut), ses bords, la localisation d'un point sur la piste.
// Cap = cap compas (0 = nord, 90 = est, sens des aiguilles d'une montre) ; « droite » = côté du virage à droite.

export class Piste {
  constructor(d) {
    this.nom = d.nom;
    this.n = d.n;
    this.L = d.longueur;
    this.pas = d.longueur / d.n;
    this.x = Float64Array.from(d.x);
    this.y = Float64Array.from(d.y);
    this.z = Float64Array.from(d.z);
    this.largeur = Float64Array.from(d.largeur);
    this.courbure = Float64Array.from(d.courbure);
    this.virages = d.virages;
    this.tunnel = d.tunnel || null;
    this.cap = new Float64Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const j = (i + 1) % this.n;
      this.cap[i] = Math.atan2(this.x[j] - this.x[i], this.y[j] - this.y[i]);
    }
  }

  // Point de l'axe à l'abscisse s (m, modulo la longueur), par interpolation linéaire.
  point(s) {
    const n = this.n;
    let u = (((s % this.L) + this.L) % this.L) / this.pas;
    const i = Math.floor(u) % n;
    const t = u - Math.floor(u);
    const j = (i + 1) % n;
    const cap = this.cap[i];
    return {
      x: this.x[i] + (this.x[j] - this.x[i]) * t,
      y: this.y[i] + (this.y[j] - this.y[i]) * t,
      z: this.z[i] + (this.z[j] - this.z[i]) * t,
      larg: this.largeur[i] + (this.largeur[j] - this.largeur[i]) * t,
      courb: this.courbure[i] + (this.courbure[j] - this.courbure[i]) * t,
      cap,
    };
  }

  // Pente (dz/ds) à l'abscisse s.
  pente(s) {
    const a = this.point(s - 3), b = this.point(s + 3);
    return (b.z - a.z) / 6;
  }

  // Projette (x, y) sur l'axe. « indice » : dernier indice connu (recherche locale) ; sans lui, recherche complète.
  // Retourne { i, s, d, cap, z, larg } : d = écart latéral à l'axe, positif à droite.
  localiser(x, y, indice = -1) {
    const n = this.n;
    let meilleur = 0, dmin = Infinity;
    if (indice < 0) {
      for (let i = 0; i < n; i++) {
        const dd = (this.x[i] - x) ** 2 + (this.y[i] - y) ** 2;
        if (dd < dmin) { dmin = dd; meilleur = i; }
      }
    } else {
      for (let k = -30; k <= 30; k++) {
        const i = (((indice + k) % n) + n) % n;
        const dd = (this.x[i] - x) ** 2 + (this.y[i] - y) ** 2;
        if (dd < dmin) { dmin = dd; meilleur = i; }
      }
    }
    let res = null, dseg = Infinity;
    for (const i of [(meilleur - 1 + n) % n, meilleur]) {
      const j = (i + 1) % n;
      const ax = this.x[i], ay = this.y[i];
      const bx = this.x[j] - ax, by = this.y[j] - ay;
      const l2 = bx * bx + by * by;
      let t = ((x - ax) * bx + (y - ay) * by) / l2;
      t = Math.max(0, Math.min(1, t));
      const px = ax + bx * t, py = ay + by * t;
      const dd = (x - px) ** 2 + (y - py) ** 2;
      if (dd < dseg) {
        dseg = dd;
        const cap = this.cap[i];
        const d = (x - px) * Math.cos(cap) - (y - py) * Math.sin(cap);
        res = {
          i, s: (i + t) * this.pas, d, cap,
          z: this.z[i] + (this.z[j] - this.z[i]) * t,
          larg: this.largeur[i] + (this.largeur[j] - this.largeur[i]) * t,
        };
      }
    }
    return res;
  }
}

export async function chargerPiste(url = "/static/circuit.json") {
  const r = await fetch(url);
  return new Piste(await r.json());
}
