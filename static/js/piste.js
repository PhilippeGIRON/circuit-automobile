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
    this.stands = d.stands || null;      // voie des stands (axe, largeur, lignes d'entrée et de sortie) ; absente : arrêt sur la piste
    // Largeur des vibreurs (hors chaussée) : 1,6 m, sauf dans l'épingle du Grand Hôtel (Fairmont) où la piste est bordée
    // directement par le trottoir et la glissière, sans vibreur : ramp de 12 m aux deux bouts
    this.vib = new Float64Array(this.n).fill(1.6);
    const ep = (this.virages || []).find((v) => /pingle/i.test(v.nom));
    if (ep) {
      for (let i = 0; i < this.n; i++) {
        const s = i * this.pas;
        const dist = Math.max(ep.debut - s, s - ep.fin, 0);
        this.vib[i] = 0.15 + (1.6 - 0.15) * Math.min(1, dist / 12);
      }
    }
    // Côté droit : vibreurs et glissière ; la voie des stands longe la glissière sans vibreur, avec des ouvertures à l'entrée et à la sortie
    this.vibD = Float64Array.from(this.vib);
    this.ouvD = new Uint8Array(this.n);
    if (this.stands) {
      const ouv = this.stands.ouverture;                       // intervalles d'abscisses dépliées autour de la ligne (L = ligne d'arrivée)
      const zone = [ouv[0][1], ouv[1][0]];                      // entre les deux ouvertures : voie parallèle, sans vibreur
      for (let i = 0; i < this.n; i++) {
        const s = i * this.pas;
        const u = s < this.L / 2 ? s + this.L : s;
        if (ouv.some(([a, b]) => u >= a && u <= b)) this.ouvD[i] = 1;
        const dist = Math.max(zone[0] - u, u - zone[1], 0);
        this.vibD[i] = Math.min(this.vibD[i], 0.15 + (1.6 - 0.15) * Math.min(1, dist / 12));
      }
    }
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
      vib: this.vib[i] + (this.vib[j] - this.vib[i]) * t,
      vibD: this.vibD[i] + (this.vibD[j] - this.vibD[i]) * t,
      courb: this.courbure[i] + (this.courbure[j] - this.courbure[i]) * t,
      cap,
    };
  }

  // La voie des stands comme une piste à part (mêmes indices que la piste : même abscisse s) : identique à la piste hors de la zone,
  // axe et largeur propres de l'entrée à la fusion de sortie. Une voiture qui la suit s'y repère comme sur la piste.
  voieStands() {
    const S = this.stands;
    if (!S) return null;
    const x = Array.from(this.x), y = Array.from(this.y), larg = Array.from(this.largeur);
    for (let k = 0; k < S.n; k++) {
      const i = (S.i0 + k) % this.n;
      x[i] = S.x[k]; y[i] = S.y[k]; larg[i] = S.largeur[k];
    }
    const d = { nom: this.nom + " (voie des stands)", n: this.n, longueur: this.L, x, y, z: Array.from(this.z), largeur: larg, courbure: Array.from(this.courbure), virages: [], tunnel: null };
    const v = new Piste(d);
    v.vib.fill(0.15); v.vibD.fill(0.15);
    return v;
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
          vib: this.vib[i] + (this.vib[j] - this.vib[i]) * t,
          vibD: this.vibD[i] + (this.vibD[j] - this.vibD[i]) * t,
        };
      }
    }
    return res;
  }
}

export async function chargerPiste(url = "static/circuit.json") {
  const r = await fetch(url);
  return new Piste(await r.json());
}
