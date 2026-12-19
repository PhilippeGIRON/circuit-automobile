// Moteur de simulation : la voiture (mécanique), ses capteurs, son pilote automatique (asservissements et règles)
// et la course (tours, temps, usure). Aucune dépendance au navigateur : le même code tourne sous Node pour les essais.
//
// Le pilote ne voit que les CAPTEURS : positions relatives (dans le repère de la voiture) des bords de piste sur la
// portion devant elle, voiture devant et derrière, et ses propres mesures (vitesse, usures, température de frein).
// Repère de la voiture : X vers l'avant, Y vers la droite.

export const G = 9.81;
export const CONSTANTES = {
  masse: 800, empattement: 3.4, demiLargeur: 0.9, rho: 1.2,
  CdA: 1.9, ClA: 5.8, puissance: 750e3, rendement: 0.95, forceMoteurMax: 26000,
  roulement: 0.015, freinMax: 44000, braquageMax: 0.62,
  // répartition des charges : hauteur du centre de gravité, part du poids à l'avant, part de l'appui aérodynamique à l'avant
  hauteurCG: 0.25, chargeAvant: 0.46, appuiAvant: 0.46,
  // transmission : voie (m), part du transfert de charge latéral prise par l'essieu arrière, part maximale du couple reportée sur la roue intérieure par un différentiel bloqué
  voie: 1.55, biaisDiffMax: 0.2,
  // pneus : l'adhérence par newton baisse quand la charge de la roue augmente (μ × (1 − sensibilité × (Fz/Fz nominale − 1))) ; roulis : constante de temps (s)
  sensibiliteCharge: 0.15, chargeNominale: 4500, tauRoulis: 0.06, glissementLong: 0.02,
  // chaîne de traction : réponse du moteur (retard pur, constante de temps), du frein (constante de temps), boîte à 8 rapports
  // (vitesses en km/h à 12 500 tr/min de chaque rapport), plage de passage des rapports, interruption de couple à chaque passage
  retardMoteur: 0.03, tauMoteur: 0.1, tauFrein: 0.05,
  seuilsRapports: [95, 140, 180, 215, 250, 280, 310, 400], regimeMax: 12500, regimeMonte: 12200, regimeDescend: 7800, tempsPassage: 0.04, sousVirage: 0.06,
  // pneus (angle de dérive du pic 0,12 rad, forme de la courbe, longueur de relaxation) et inertie en lacet
  pneuC: 1.3, pneuB: Math.tan(Math.PI / 2.6) / 0.12, pneuRelax: 0.4, inertieLacet: 1100,
  // freins : capacité thermique (J/K), refroidissement (W/K) = h0 + h1·v
  freinC: 8000, freinH0: 100, freinH1: 3.5, tAir: 40,
  // pneus (thermique) : capacité thermique de la couche de gomme des 4 pneus (J/K), refroidissement (W/K) = h0 + h1·v, part de la puissance de
  // glissement et de roulement qui chauffe la gomme
  pneuCth: 20000, pneuH0: 60, pneuH1: 3.2, pneuPartGlissement: 0.65, pneuPartRoulement: 0.6,
  // carburant : rendement thermique du moteur, pouvoir calorifique (J/kg), débit maximal imposé (kg/s), débit au ralenti (kg/s)
  rendementThermique: 0.5, pci: 43e6, debitMax: 100 / 3600, debitRalenti: 0.004,
};
// Gommes : adhérence (g par g de poids apparent) et vitesse d'usure (part de l'usure totale par seconde à pleine sollicitation).
// Étalonnage (19/12/2026) : écart d'environ 0,7 s par tour entre gommes voisines (réel : 0,5 à 0,8 s) ; durée de vie à Monaco d'environ 27, 40 et
// 55 tours de 86 s (usure moyenne mesurée par tour : 3,7, 2,5 et 1,8 %, car la sollicitation moyenne est bien inférieure à la pleine sollicitation).
export const GOMMES = {
  tendre: { mu: 1.84, usure: 1 / 860, tOpt: 92, couleur: "#e8262d" },
  moyen: { mu: 1.8, usure: 1 / 1330, tOpt: 100, couleur: "#f2c200" },
  dur: { mu: 1.76, usure: 1 / 1870, tOpt: 108, couleur: "#e9e9e9" },
  // Gommes de pluie (météo, 19/12/2026) : sculptées, donc moins adhérentes que les slicks sur piste sèche (moins de gomme au sol, pains qui bougent),
  // elles chauffent peu et s'usent très vite sans eau (la gomme grille). Leur intérêt est ailleurs : voir `Voiture.adherenceEau`.
  inter: { mu: 1.45, usure: 1 / 1330, tOpt: 55, couleur: "#3cb44b", humide: true, usureSec: 3 },
  pluie: { mu: 1.25, usure: 1 / 1500, tOpt: 45, couleur: "#1e88e5", humide: true, usureSec: 6 },
};
// Adhérence sur piste mouillée. Une pellicule d'eau de hauteur h (mm) sépare la gomme du sol ; les rainures évacuent l'eau.
//  - adhérence résiduelle : 1/(1 + (h/hc)^n) (hc : hauteur d'eau qui divise l'adhérence par deux ; un slick n'a aucune rainure : hc = 0,5 mm ;
//    une intermédiaire évacue ~4 mm, une pluie ~9 mm) ;
//  - aquaplanage : au-dessus d'une vitesse critique vaq = vref/√h (m/s) la gomme flotte : facteur 1/(1 + (v/vaq)^4).
export const EAU_GOMMES = {
  slick: { hc: 0.5, n: 1.3, vref: 50 }, inter: { hc: 4, n: 1.5, vref: 80 }, pluie: { hc: 9, n: 1.5, vref: 100 },
};
export const typeEau = (g) => (g === "inter" ? "inter" : g === "pluie" ? "pluie" : "slick");

// Météo : pellicule d'eau sur la piste, par cases de 10 m le long de l'axe. La pluie ajoute de l'eau (sauf dans le tunnel), la pente et les caniveaux
// l'évacuent (débit ∝ h^1,5), le soleil et le vent l'évaporent ; les voitures en chassent un peu à chaque passage (la trajectoire sèche en premier).
// `meteo_vitesse` accélère toute cette dynamique (pour voir la piste sécher en quelques tours).
export class Meteo {
  constructor(piste, P) {
    this.piste = piste; this.P = P; this.dc = 10; this.n = Math.ceil(piste.L / this.dc);
    this.h = new Float64Array(this.n); this.tun = new Uint8Array(this.n);
    const T = piste.tunnel;
    for (let i = 0; i < this.n; i++) { const s = (i + 0.5) * this.dc; this.tun[i] = T && s >= T.debut && s <= T.fin ? 1 : 0; }
    this.reinitialiser();
  }
  reinitialiser() {
    this.tM = 0; this.acc = 0; this.I = 0;
    for (let i = 0; i < this.n; i++) this.h[i] = (this.P.eau_depart || 0) * (this.tun[i] ? 0.3 : 1);
    this.I = this.cible(0);
  }
  cible(tM) {
    const P = this.P, I0 = P.pluie_intensite || 0;
    return I0 > 0 && tM >= (P.pluie_debut || 0) && (!(P.pluie_duree > 0) || tM < (P.pluie_debut || 0) + P.pluie_duree) ? I0 : 0;
  }
  pas(dt) {
    this.acc += dt;
    if (this.acc < 0.1) return;
    const d = this.acc * Math.max(1, this.P.meteo_vitesse || 1); this.acc = 0;
    this.tM += d;
    this.I += (this.cible(this.tM) - this.I) * (1 - Math.exp(-d / 60));          // l'intensité monte et retombe en une minute environ
    const ke = 1.5e-4 * ((this.P.pert_temp_piste ?? 35) / 35), kd = 1.2e-3;      // mm/s
    for (let i = 0; i < this.n; i++) {
      const h = this.h[i];
      const apport = this.tun[i] ? 0 : this.I / 3600;
      this.h[i] = Math.max(0, h + (apport - kd * Math.pow(h, 1.5) - (h > 0 ? ke * (this.tun[i] ? 0.4 : 1) : 0)) * d);
    }
  }
  case(s) { return Math.floor((((s % this.piste.L) + this.piste.L) % this.piste.L) / this.dc) % this.n; }
  eauA(s) { return this.h[this.case(s)]; }
  eauDevant(s, dist) { let m = 0; for (let k = 0; k * this.dc <= dist; k++) m = Math.max(m, this.h[this.case(s + k * this.dc)]); return m; }
  pluieA(s) { return this.tun[this.case(s)] ? 0 : this.I; }
  passage(v) {                                                                    // les pneus chassent une partie de l'eau de la case traversée
    const c = this.case(v.s);
    if (c !== v.caseMeteo) { v.caseMeteo = c; this.h[c] *= 0.96; }
  }
}
export const KMH = 1 / 3.6;

export function parametresParDefaut(schema) {
  const p = {};
  for (const d of schema.parametres) p[d.cle] = d.defaut;
  return p;
}

// ---------------------------------------------------------------------------------------------------------------
// Capteurs
// ---------------------------------------------------------------------------------------------------------------
function uniforme(etat) {             // petit générateur reproductible (Park-Miller), dans ]0, 1[
  etat.graine = (etat.graine * 16807) % 2147483647;
  return etat.graine / 2147483647;
}
export function gauss(etat) {          // loi normale centrée réduite (Box-Muller)
  return Math.sqrt(-2 * Math.log(uniforme(etat) || 1e-9)) * Math.cos(2 * Math.PI * uniforme(etat));
}
// Processus aléatoire lent (Ornstein-Uhlenbeck) : écart-type 1, constante de temps tau. Sert aux rafales, à l'adhérence, aux bosses.
export class Lent {
  constructor(graine, tau) { this.r = { graine }; this.tau = tau; this.x = 0; }
  pas(dt) { const a = Math.exp(-dt / this.tau); this.x = this.x * a + Math.sqrt(1 - a * a) * gauss(this.r); return this.x; }
}

// Positions relatives des bords de piste devant la voiture. Retourne { points: [{ s, gx, gy, dx, dy }] } :
// s = distance le long de la piste devant la voiture ; (gx, gy) bord gauche ; (dx, dy) bord droit, dans le repère de la voiture.
export function mesurerBords(piste, v, P) {
  const n = Math.max(3, Math.floor(P.cap_portee / P.cap_pas));
  const f = [Math.sin(v.cap), Math.cos(v.cap)];
  const r = [Math.cos(v.cap), -Math.sin(v.cap)];
  const points = [];
  for (let k = 0; k <= n; k++) {
    const s = k * P.cap_pas;
    const p = piste.point(v.s + s);
    const nx = Math.cos(p.cap), ny = -Math.sin(p.cap);        // normale vers la droite de la piste
    const gX = p.x - nx * p.larg / 2, gY = p.y - ny * p.larg / 2;
    const dX = p.x + nx * p.larg / 2, dY = p.y + ny * p.larg / 2;
    let a = [gX - v.x, gY - v.y], b = [dX - v.x, dY - v.y];
    let pt = { s, gx: a[0] * f[0] + a[1] * f[1], gy: a[0] * r[0] + a[1] * r[1], dx: b[0] * f[0] + b[1] * f[1], dy: b[0] * r[0] + b[1] * r[1] };
    // perturbations : défaut d'étalonnage (décalage latéral) et bruit de mesure (écart-type en m, indépendant sur chaque coordonnée)
    if (P.pert_biais) { pt.gy += P.pert_biais; pt.dy += P.pert_biais; }
    if (P.pert_bruit > 0) {
      pt.gx += gauss(v.bruit) * P.pert_bruit; pt.gy += gauss(v.bruit) * P.pert_bruit;
      pt.dx += gauss(v.bruit) * P.pert_bruit; pt.dy += gauss(v.bruit) * P.pert_bruit;
    }
    points.push(pt);
  }
  return { points };
}

// Voiture devant et derrière : { ecart (m, le long de la piste), vitesseRel (m/s), decalage (m, + à droite) } ou null.
export function mesurerVoisines(piste, voiture, autres) {
  let devant = null, derriere = null;
  for (const o of autres) {
    if (o === voiture) continue;
    let e = o.s - voiture.s;
    if (e > piste.L / 2) e -= piste.L; else if (e < -piste.L / 2) e += piste.L;
    const m = { ecart: Math.abs(e), vitesseRel: o.v - voiture.v, decalage: o.d - voiture.d };
    if (e > 0 && (!devant || e < devant.ecart)) devant = m;
    if (e < 0 && (!derriere || -e < derriere.ecart)) derriere = m;
  }
  return { devant, derriere };
}

// ---------------------------------------------------------------------------------------------------------------
// Pilote automatique : capteurs -> consignes (angle de volant visé, accélérateur, frein)
// ---------------------------------------------------------------------------------------------------------------
function courbureMenger(a, b, c) {
  const ab = Math.hypot(b[0] - a[0], b[1] - a[1]), bc = Math.hypot(c[0] - b[0], c[1] - b[1]), ca = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const den = ab * bc * ca;
  if (den < 1e-9) return 0;
  return 2 * ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) / den;   // + : virage à droite
}

// Milieu de piste (moyenne des deux bords) et courbure estimée en chaque point (cercle passant par 3 points voisins).
// `lissage` : demi-largeur (en points) de la moyenne glissante appliquée au milieu avant le calcul : réduit l'effet du bruit,
// mais arrondit les virages.
export function milieuEtCourbure(pts, lissage = 0) {
  const N = pts.length;
  const cx = new Float64Array(N), cy = new Float64Array(N), kap = new Float64Array(N);
  for (let i = 0; i < N; i++) { cx[i] = (pts[i].gx + pts[i].dx) / 2; cy[i] = (pts[i].gy + pts[i].dy) / 2; }
  const r = Math.round(lissage || 0);
  if (r > 0) {
    const fx = new Float64Array(N), fy = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      let sx = 0, sy = 0, m = 0;
      for (let j = Math.max(0, i - r); j <= Math.min(N - 1, i + r); j++) { sx += cx[j]; sy += cy[j]; m++; }
      fx[i] = sx / m; fy[i] = sy / m;
    }
    cx.set(fx); cy.set(fy);
  }
  for (let i = 0; i < N; i++) {
    const a = Math.max(0, i - 2), c = Math.min(N - 1, i + 2);
    kap[i] = c - a >= 2 ? courbureMenger([cx[a], cy[a]], [cx[i], cy[i]], [cx[c], cy[c]]) : 0;
  }
  return { cx, cy, kap };
}

// Vitesse limite en virage pour une courbure donnée, selon l'adhérence supposée (avec l'appui qui croît en v²).
export function vitesseVirage(kappa, P, prudence, vmax) {
  const mu = prudence * P.mu_sup;
  const k = Math.abs(kappa);
  if (k <= mu * P.appui_sup * 1.0001) return vmax;
  return Math.min(vmax, Math.sqrt(mu * G / (k - mu * P.appui_sup)));
}

// Décélération disponible à la vitesse v dans une courbure k (cercle d'adhérence), traînée comprise.
export function decelerationDispo(v, k, P, prudence, T) {
  const mu = P.mu_sup * Math.min(1, prudence + 0.1);
  const adh = mu * (G + P.appui_sup * v * v);
  const lat = v * v * Math.abs(k);
  const trainee = 0.5 * CONSTANTES.rho * CONSTANTES.CdA * v * v / CONSTANTES.masse;
  let a = Math.sqrt(Math.max(0, adh * adh - lat * lat));
  a = Math.min(a, P.frein_cap) * P.frein_marge;
  if (T > P.frein_tmenager) a *= 0.85;
  return a + trainee;
}

// Estimation de l'adhérence : composant du pilote qui corrige l'adhérence supposée d'après ce que la voiture subit.
// Capteurs : accéléromètre latéral (accLat, m/s²), angle des roues avant (delta), vitesse. Principe : si les pneus adhèrent, la voiture prend la
// courbure demandée par le volant (accélération latérale ≈ v²·tan(δ)/L). Quand les pneus avant saturent, elle en prend moins (sous-virage) : le
// rapport q = accélération mesurée / accélération demandée tombe sous un seuil. L'accélération mesurée à cet instant est alors la limite
// d'adhérence : on en déduit le coefficient observé, comparé à l'adhérence supposée. Tant qu'aucune saturation n'est vue, la confiance revient
// lentement (on n'a aucune preuve que la limite ait changé). E.adh est un facteur (≤ 1) appliqué à l'adhérence supposée du plan de vitesse.
export function estimerAdherence(P, E, mes) {
  if (E.adh === undefined) E.adh = 1;
  if (P.adh_est_actif !== "oui") { E.adh = 1; return 1; }
  const dt = mes.dt, v = mes.v;
  const demande = v * v * Math.abs(Math.tan(mes.delta ?? 0)) / CONSTANTES.empattement;
  const mesuree = Math.abs(mes.accLat ?? 0);
  const capSupposee = P.mu_sup * (mes.rapportGomme ?? 1) * (G + P.appui_sup * v * v);     // adhérence supposée, gomme connue du pilote comprise
  let sature = false;
  if (v > 12 && demande > 5 && mesuree > P.adh_est_usage * capSupposee) {
    const q = mesuree / demande;
    if (q < P.adh_est_seuil) {
      sature = true;
      const observe = Math.max(P.adh_est_min, Math.min(1, mesuree / capSupposee));
      E.adh += (observe - E.adh) * Math.min(1, dt / P.adh_est_tau_bas);
    }
  }
  if (!sature) E.adh += (1 - E.adh) * Math.min(1, dt / P.adh_est_tau_haut);
  E.adh = Math.max(P.adh_est_min, Math.min(1, E.adh));
  return E.adh;
}

// Mémoire du circuit : carnet de sensations du pilote, rempli pendant la course, relu aux tours suivants.
// Pour ne garder qu'un petit volume de données, seuls les virages prononcés sont retenus (courbure de la trajectoire suivie, déduite de l'angle des
// roues) et la piste est découpée en cases de mem_pas mètres le long de l'abscisse. Pour chaque case : adhérence observée (même principe que
// l'estimation : accélération mesurée à la saturation des pneus), courbure, vitesse, accélération latérale maximale, usure des pneus et des freins.
// Une case n'est relue qu'à partir du tour suivant celui où elle a été écrite : au premier tour, le pilote n'a rien en mémoire.
export function memoriserCircuit(P, E, mes) {
  if (P.mem_actif !== "oui") return;
  const M = E.memoire ??= { cases: new Map(), cour: null };
  const L = mes.L, b = Math.floor((((mes.s % L) + L) % L) / P.mem_pas);
  const fermer = () => {
    const c = M.cour; M.cour = null;
    if (!c || c.n < 3) return;
    const obs = c.sat ? c.adhSat : (c.info ? 1 : null);                     // saturation vue / sollicitation forte sans saturation / aucune information
    const e = M.cases.get(c.b);
    if (!e) M.cases.set(c.b, { adh: obs ?? 1, kap: c.kap, vit: c.vSomme / c.n, acc: c.acc, usureP: c.usureP, usureF: c.usureF, tour: c.tour, passages: 1 });
    else {
      e.adh = obs !== null ? e.adh + P.mem_poids * (obs - e.adh) : e.adh + P.mem_oubli * (1 - e.adh);
      e.kap = c.kap; e.vit = c.vSomme / c.n; e.acc = c.acc; e.usureP = c.usureP; e.usureF = c.usureF; e.tour = c.tour; e.passages++;
    }
  };
  // Sensation de freinage : décélération mesurée / décélération attendue de la pédale (matériel nominal, plafonnée par l'adhérence supposée). Les cases de
  // freinage sont distinctes des cases de virage et ne sont écrites que là où le pilote freine franchement.
  M.freins ??= new Map();
  const fermerFrein = () => {
    const f = M.freinCour; M.freinCour = null;
    if (!f || f.n < 4) return;
    const obs = Math.max(0.3, Math.min(1.1, f.somme / f.n));
    const e = M.freins.get(f.b);
    if (!e) M.freins.set(f.b, { rho: obs, usureF: f.usureF, tour: f.tour, passages: 1 });
    else { e.rho += P.mem_poids * (obs - e.rho); e.usureF = f.usureF; e.tour = f.tour; e.passages++; }
  };
  if (M.freinCour && M.freinCour.b !== b) fermerFrein();
  const pedale = mes.frein ?? 0;
  const stable = Math.abs(pedale - (M.pedalePrec ?? 0)) < 0.03;           // pédale stable : la mesure n'est pas faussée par les transitoires
  M.pedalePrec = pedale;
  if (pedale > 0.08 && mes.v > 15 && stable) {
    const trainee = 0.5 * CONSTANTES.rho * CONSTANTES.CdA * mes.v * mes.v / CONSTANTES.masse + CONSTANTES.roulement * G;
    const adh = P.mu_sup * (mes.rapportGomme ?? 1) * (G + P.appui_sup * mes.v * mes.v), lat = Math.abs(mes.accLat ?? 0);
    const capAdh = 0.9 * Math.sqrt(Math.max(1, adh * adh - lat * lat));            // cercle d'adhérence : l'accélération latérale réduit ce qui reste pour freiner
    const attendue = Math.min(pedale * CONSTANTES.freinMax / CONSTANTES.masse, capAdh);
    const f = M.freinCour ??= { b, n: 0, somme: 0, usureF: 0, tour: mes.tour };
    f.n++; f.somme += (-(mes.accLong ?? 0) - trainee) / Math.max(1, attendue); f.usureF = mes.usureFrein; f.tour = mes.tour;
  }
  if (M.cour && M.cour.b !== b) fermer();
  const kc = Math.abs(Math.tan(mes.delta ?? 0)) / CONSTANTES.empattement;
  if (kc < 1 / P.mem_rayon || mes.v < 4) return;
  const c = M.cour ??= { b, n: 0, kap: 0, vSomme: 0, acc: 0, sat: false, adhSat: 1, info: false, usureP: 0, usureF: 0, tour: mes.tour };
  c.n++; c.kap = Math.max(c.kap, kc); c.vSomme += mes.v; c.acc = Math.max(c.acc, Math.abs(mes.accLat ?? 0));
  c.usureP = mes.usurePneu; c.usureF = mes.usureFrein; c.tour = mes.tour;
  const demande = mes.v * mes.v * kc;
  const mesuree = Math.abs(mes.accLat ?? 0);
  const cap = P.mu_sup * (mes.rapportGomme ?? 1) * (G + P.appui_sup * mes.v * mes.v);
  if (mes.v > 8 && demande > 4 && mesuree > P.adh_est_usage * cap) {
    c.info = true;
    if (mesuree / demande < P.adh_est_seuil) { c.adhSat = c.sat ? Math.min(c.adhSat, mesuree / cap) : mesuree / cap; c.sat = true; c.adhSat = Math.max(P.adh_est_min, Math.min(1, c.adhSat)); }
  }
}

// Facteur d'efficacité du freinage que la mémoire attribue à une abscisse devant la voiture (1 : rien en mémoire), corrigé de l'usure des freins
// depuis l'écriture. La plus mauvaise case voisine compte, comme pour l'adhérence.
function facteurFreinMemoire(P, E, mes, sRel) {
  const M = E.memoire;
  if (!M || !M.freins) return 1;
  const L = mes.L, b0 = Math.floor((((mes.s + sRel) % L + L) % L) / P.mem_pas), R = Math.round(P.mem_voisinage / P.mem_pas), nb = Math.floor(L / P.mem_pas) + 1;
  let f = 1;
  for (let k = -R; k <= R; k++) {
    const e = M.freins.get(((b0 + k) % nb + nb) % nb);
    if (!e || e.tour >= mes.tour) continue;
    f = Math.min(f, e.rho * Voiture.efficaciteFrein(mes.usureFrein) / Voiture.efficaciteFrein(e.usureF));
  }
  return Math.max(0.4, Math.min(1, f));
}

// Facteur d'adhérence que la mémoire attribue à une abscisse devant la voiture (1 : rien en mémoire). Corrigé de l'usure des pneus depuis l'écriture.
function facteurMemoire(P, E, mes, sRel) {
  const M = E.memoire;
  if (!M) return 1;
  const L = mes.L, b0 = Math.floor((((mes.s + sRel) % L + L) % L) / P.mem_pas), R = Math.round(P.mem_voisinage / P.mem_pas), nb = Math.floor(L / P.mem_pas) + 1;
  let f = 1;
  for (let k = -R; k <= R; k++) {                                   // l'adhérence est une propriété du virage : la plus mauvaise case voisine compte
    const e = M.cases.get(((b0 + k) % nb + nb) % nb);
    if (!e || e.tour >= mes.tour) continue;
    f = Math.min(f, e.adh * Voiture.adherenceUsure(mes.usurePneu) / Voiture.adherenceUsure(e.usureP));
  }
  return Math.max(P.adh_est_min, Math.min(1, f));
}

// Régulateur de vitesse PI sur la voie « accélérateur » : écart de vitesse e = consigne − mesure (m/s) -> accélérateur, frein.
// E.integrale est l'état de l'intégrateur (borné à [0, 1] : anti-emballement).
export function commandeVitesse(P, E, e, dt) {
  E.integrale = Math.max(0, Math.min(1, E.integrale + P.gaz_ki * e * dt));
  let gaz = Math.max(0, Math.min(1, P.gaz_kp * e + E.integrale)), frein = 0;
  if (e < -1.5) { gaz = 0; frein = Math.min(0.6, -e * 0.08); }     // trop vite sans freinage prévu : lever le pied, freiner un peu
  return { gaz, frein };
}

// Colonne de direction : asservissement du 2e ordre (raideur Kp, amortissement Kd) avec limite de vitesse de braquage.
// etat = { delta, ddelta } (angle et vitesse des roues avant) ; couple = accélération perturbatrice (rad/s²).
export function colonne(P, etat, consigne, dt, couple = 0) {
  const vmaxB = P.dir_vmax * Math.PI / 180;
  const acc = P.dir_kp * (consigne - etat.delta) - P.dir_kd * etat.ddelta + couple;
  etat.ddelta += acc * dt;
  etat.ddelta = Math.max(-vmaxB, Math.min(vmaxB, etat.ddelta));
  etat.delta += etat.ddelta * dt;
  if (Math.abs(etat.delta) > CONSTANTES.braquageMax) { etat.delta = Math.sign(etat.delta) * CONSTANTES.braquageMax; etat.ddelta = 0; }
}

// ---------------------------------------------------------------------------------------------------------------
// Pilote prédictif (commande prédictive, MPC) pour la direction
// ---------------------------------------------------------------------------------------------------------------
// À chaque décision, on prédit la trajectoire de la voiture sur un horizon de quelques secondes avec un modèle (voiture à deux roues, modèle simplifié de la voiture à quatre roues ; colonne de
// direction du 2e ordre, vitesse prévue par le plan de vitesse) et on cherche la suite de consignes de volant (6 paliers) qui minimise un coût :
// écart à la trajectoire souhaitée, écart de cap, marge avec les murs (contrainte « molle »), accélération latérale trop forte, variation du volant.
// Seule la première consigne est appliquée ; tout est recalculé à la décision suivante (horizon fuyant). Résolution : descente par coordonnée
// avec pas de Newton (3 mesures du coût par variable), en repartant de la solution précédente.
function directionPredictive(P, E, c) {
  const { pts, cx, cy, kap, vperm, v, delta0, ddelta0, volantInit, rangement, prud, tau = 0, hist = [], tNow = 0 } = c;
  const N = pts.length, L = CONSTANTES.empattement, dMax = CONSTANTES.braquageMax;
  const vmaxB = P.dir_vmax * Math.PI / 180;
  // Trajectoire souhaitée : milieu de piste décalé (corde à l'intérieur, ouverture avant le virage, rangement au stand)
  const ld = Math.max(P.dir_ld0, Math.min(60, P.dir_ld0 + P.dir_ldv * v));
  const sat = (x) => Math.min(1, Math.abs(x) / P.kappa_ref);
  const rx = new Float64Array(N), ry = new Float64Array(N), lim = new Float64Array(N);
  let kFar = 0;
  for (let i = N - 1; i >= 0; i--) {                       // plus forte courbure dans la portée d'anticipation, calculée de l'aval vers l'amont
    kFar = 0;
    for (let j = i; j < N && pts[j].s <= pts[i].s + 2.5 * ld + 15; j++) if (Math.abs(kap[j]) > Math.abs(kFar)) kFar = kap[j];
    let ux = pts[i].dx - pts[i].gx, uy = pts[i].dy - pts[i].gy;
    const larg = Math.hypot(ux, uy) || 1; ux /= larg; uy /= larg;
    let f = P.ligne_int * Math.sign(kap[i]) * sat(kap[i]) - P.ligne_ext * Math.sign(kFar) * sat(kFar) * (1 - sat(kap[i]));
    f = Math.max(-1, Math.min(1, f));
    const demi = Math.max(0, larg / 2 - P.marge_bord - CONSTANTES.demiLargeur);
    rx[i] = cx[i] + ux * (f * demi + rangement); ry[i] = cy[i] + uy * (f * demi + rangement);
    lim[i] = demi;                                          // écart admissible au milieu de piste
  }
  const psi = new Float64Array(N);
  for (let i = 0; i < N; i++) { const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1); psi[i] = Math.atan2(ry[b] - ry[a], rx[b] - rx[a]); }
  // Horizon, paliers de commande
  const NP = 24, NB = 6;
  const H = Math.max(P.mpc_horizon, 25 / Math.max(v, 1));
  // Retard de commande : les consignes émises il y a moins de tau secondes ne sont pas encore appliquées. Pendant tau, la voiture reçoit donc les consignes
  // déjà émises (connues) ; les paliers à optimiser ne commencent qu'après (principe du prédicteur de Smith).
  const Hp = Math.max(Math.min(H, 4), tau + 0.8);
  const dtp = Hp / NP;
  const aMax = Math.max(8, (P.mu_sup * prud) * G + P.appui_sup * v * v);
  const vplan = (s) => {
    let i = 0; while (i < N - 1 && pts[i].s < s) i++;
    return Math.max(2, Math.min(v, vperm[i]));
  };
  const kp = P.dir_kp, kd = P.dir_kd;
  const u0 = E.mpcU0 ?? delta0;
  const sortie = { chemin: null };
  const nSous = Math.max(1, Math.ceil(dtp / 0.01)), hs = dtp / nSous;
  const consEnAttente = new Float64Array(NP * nSous).fill(NaN), bloc = new Int8Array(NP * nSous);
  for (let n = 0; n < NP * nSous; n++) {
    const tr = n * hs;
    if (tr < tau) {
      const q = tNow + tr - tau;
      let m = hist.length - 1; while (m > 0 && hist[m].t > q) m--;
      consEnAttente[n] = hist.length ? hist[m].u : delta0;
    } else bloc[n] = Math.min(NB - 1, Math.floor((tr - tau) / Math.max(1e-6, Hp - tau) * NB));
  }
  const cout = (u, garder) => {
    let x = 0, y = 0, th = 0, d = delta0, dd = ddelta0, s = 0, j = 0, J = 0, uPrec = u0;
    if (garder) sortie.chemin = [];
    for (let b = 0; b < NB; b++) { J += P.mpc_r_var * (u[b] - uPrec) ** 2 + 0.5 * u[b] * u[b]; uPrec = u[b]; }
    for (let k = 0; k < NP; k++) {
      const vk = vplan(s);
      for (let q = 0; q < nSous; q++) {
        const n = k * nSous + q, cons = consEnAttente[n] === consEnAttente[n] ? consEnAttente[n] : u[bloc[n]];
        let acc = kp * (cons - d) - kd * dd;
        dd = Math.max(-vmaxB, Math.min(vmaxB, dd + acc * hs));
        d = Math.max(-dMax, Math.min(dMax, d + dd * hs));
        x += vk * Math.cos(th) * hs; y += vk * Math.sin(th) * hs; th += vk * Math.tan(d) / L * hs; s += vk * hs;
      }
      if (garder) sortie.chemin.push([x, y]);
      let dj = (x - rx[j]) ** 2 + (y - ry[j]) ** 2;
      while (j + 1 < N) { const dn = (x - rx[j + 1]) ** 2 + (y - ry[j + 1]) ** 2; if (dn < dj) { dj = dn; j++; } else break; }
      if (j >= N - 1 && dj > 25) break;                      // au-delà de la portée des capteurs : plus d'information
      const sn = Math.sin(psi[j]), cs = Math.cos(psi[j]);
      const e = (x - rx[j]) * -sn + (y - ry[j]) * cs;
      const eC = (x - cx[j]) * -sn + (y - cy[j]) * cs;
      let ep = th - psi[j]; ep = Math.atan2(Math.sin(ep), Math.cos(ep));
      const mur = Math.max(0, Math.abs(eC) - lim[j]);
      const acc = Math.max(0, Math.abs(vk * vk * Math.tan(d) / L) - aMax);
      J += P.mpc_q_lat * e * e + P.mpc_q_cap * ep * ep + P.mpc_mur * mur * mur + 0.02 * acc * acc;
    }
    return J;
  };
  const u = E.mpcU ? E.mpcU.slice() : new Float64Array(NB).fill(volantInit);
  const eps = 0.01;
  let J0 = cout(u);
  for (let it = 0; it < P.mpc_iter; it++) {
    for (let b = 0; b < NB; b++) {
      const ub = u[b];
      u[b] = ub + eps; const Jp = cout(u);
      u[b] = ub - eps; const Jm = cout(u);
      const g = (Jp - Jm) / (2 * eps), cu = (Jp - 2 * J0 + Jm) / (eps * eps);
      let pas = cu > 1e-6 ? -g / cu : -Math.sign(g) * 0.1;
      pas = Math.max(-0.3, Math.min(0.3, pas));
      const nouveau = Math.max(-dMax, Math.min(dMax, ub + pas));
      u[b] = nouveau; const Jn = cout(u);
      if (Jn <= J0) J0 = Jn; else u[b] = ub;
    }
  }
  cout(u, true);
  E.mpcU = u; E.mpcU0 = u[0];
  return { volant: u[0], chemin: sortie.chemin, cout: J0, ref: Array.from({ length: N }, (_, i) => [rx[i], ry[i]]) };
}

// Estimation du retard de commande (identification) : le pilote ne connaît pas le retard de sa chaîne de commande, mais il connaît la colonne de
// direction (raideur, amortissement, limite de vitesse). Toutes les 0,5 s, il rejoue ses dernières consignes de volant dans le modèle de la colonne
// avec chaque retard candidat (0 à 300 ms) et garde celui dont l'angle simulé colle le mieux à l'angle mesuré. L'estimation n'est mise à jour que
// si les consignes ont assez varié (excitation suffisante) : sur un volant constant, le retard est invisible.
function estimerRetard(P, E, mes) {
  const mode = P.dir_retard_comp;
  if (mode === "non") return 0;
  if (mode === "fixée") return (P.dir_retard_val || 0) / 1000;
  E.tauEst ??= 0;
  const Hm = E.histMesure ??= [];
  Hm.push({ t: mes.t, d: mes.delta ?? 0, dd: mes.ddelta ?? 0 });
  while (Hm.length && Hm[0].t < mes.t - 1.6) Hm.shift();
  E.nEst = (E.nEst || 0) + 1;
  const C = E.histCmd;
  if (E.nEst % 12 !== 0 || Hm.length < 30 || !C || C.length < 10) return E.tauEst;
  const vmaxB = P.dir_vmax * Math.PI / 180, dMax = CONSTANTES.braquageMax, h = 0.01;
  const emis = (t) => { let m = C.length - 1; while (m > 0 && C[m].t > t) m--; return C[m].u; };
  const erreurs = [];
  for (let k = 0; k <= 30; k++) {
    const tau = k * 0.01;
    let d = Hm[0].d, dd = Hm[0].dd, err = 0, m = 1;
    for (let t = Hm[0].t; t < mes.t && m < Hm.length; t += h) {
      dd = Math.max(-vmaxB, Math.min(vmaxB, dd + (P.dir_kp * (emis(t - tau) - d) - P.dir_kd * dd) * h));
      d = Math.max(-dMax, Math.min(dMax, d + dd * h));
      if (t + h >= Hm[m].t) { err += (d - Hm[m].d) ** 2; m++; }
    }
    erreurs.push(err);
  }
  const eMin = Math.min(...erreurs), eMax = Math.max(...erreurs);
  // Qualité de l'ajustement : si même le meilleur retard n'explique pas la mesure (couple perturbateur sur la colonne, saturation), on ne s'y fie pas
  let moy = 0; for (const q of Hm) moy += q.d; moy /= Hm.length;
  let energie = 0; for (const q of Hm) energie += (q.d - moy) ** 2;
  if (eMax - eMin > 2e-4 && eMax > 3 * eMin && eMin < P.dir_retard_qualite * energie) E.tauEst += 0.5 * (0.01 * erreurs.indexOf(eMin) - E.tauEst);      // excitation suffisante : mise à jour
  return E.tauEst;
}

// Retard sur les pédales : estimation et prédiction.
// Estimation : le pilote lit la position réelle de ses pédales (capteurs de position) et connaît leur dynamique (1er ordre du frein ; retard et
// 1er ordre du moteur). Il rejoue ses consignes d'accélérateur et de frein avec chaque retard candidat et garde le meilleur ajustement
// (mêmes garde-fous que pour la direction : excitation suffisante, qualité d'ajustement).
function estimerRetardPedales(P, E, mes) {
  const mode = P.ped_retard_comp;
  if (mode === "non") return 0;
  if (mode === "fixée") return (P.ped_retard_val || 0) / 1000;
  E.tauPedEst ??= 0;
  const Hm = E.histMesPed ??= [];
  Hm.push({ t: mes.t, g: mes.gazReel ?? 0, f: mes.frein ?? 0 });
  while (Hm.length && Hm[0].t < mes.t - 1.6) Hm.shift();
  E.nEstPed = (E.nEstPed || 0) + 1;
  const C = E.histPed;
  if (E.nEstPed % 12 !== 6 || Hm.length < 30 || !C || C.length < 10) return E.tauPedEst;
  const h = 0.01, aG = 1 - Math.exp(-h / CONSTANTES.tauMoteur), aF = 1 - Math.exp(-h / CONSTANTES.tauFrein);
  const emis = (t, cle) => { let m = C.length - 1; while (m > 0 && C[m].t > t) m--; return C[m][cle]; };
  const erreurs = [];
  for (let k = 0; k <= 30; k++) {
    const tau = k * 0.01;
    let g = Hm[0].g, f = Hm[0].f, err = 0, m = 1;
    for (let t = Hm[0].t; t < mes.t && m < Hm.length; t += h) {
      g += (emis(t - tau - CONSTANTES.retardMoteur, "gaz") - g) * aG;
      f += (emis(t - tau, "frein") - f) * aF;
      if (t + h >= Hm[m].t) { err += (g - Hm[m].g) ** 2 + (f - Hm[m].f) ** 2; m++; }
    }
    erreurs.push(err);
  }
  const eMin = Math.min(...erreurs), eMax = Math.max(...erreurs);
  let energie = 0, mg = 0, mf = 0;
  for (const q of Hm) { mg += q.g; mf += q.f; }
  mg /= Hm.length; mf /= Hm.length;
  for (const q of Hm) energie += (q.g - mg) ** 2 + (q.f - mf) ** 2;
  if (eMax - eMin > 5e-3 && eMax > 3 * eMin && eMin < P.dir_retard_qualite * energie) E.tauPedEst += 0.5 * (0.01 * erreurs.indexOf(eMin) - E.tauPedEst);
  return E.tauPedEst;
}

// Prédiction de l'état longitudinal à l'instant où la prochaine commande agira (prédicteur de Smith) : pendant le retard, les pédales sont celles
// déjà émises. Accélération prédite = accélération mesurée + variation due au changement de pédales d'après un modèle statique (frein limité par
// le matériel et l'adhérence, moteur limité par la puissance et la force maximale) − variation de la traînée.
function predireLongitudinal(P, E, mes, tau) {
  const H = E.histPed;
  if (tau <= 0.005 || !H || !H.length) return { vp: mes.v, ds: 0 };
  const m = mes.masse ?? CONSTANTES.masse;
  const modele = (c, v) => {
    const adh = 0.9 * P.mu_sup * (mes.rapportGomme ?? 1) * (G + P.appui_sup * v * v);
    return c.gaz * Math.min(CONSTANTES.rendement * CONSTANTES.puissance / Math.max(v, 3), CONSTANTES.forceMoteurMax) / m - c.frein * Math.min(CONSTANTES.freinMax / m, adh);
  };
  const trainee = (v) => 0.5 * CONSTANTES.rho * CONSTANTES.CdA * v * v / m;
  const enVigueur = (t) => { let k = H.length - 1; while (k > 0 && H[k].t > t - tau) k--; return H[k]; };
  const v0 = mes.v, c0 = enVigueur(mes.t), base = mes.accLong ?? 0, dt = 0.02;
  let v = v0, s = 0;
  for (let t = 0; t < tau; t += dt) {
    const a = base + modele(enVigueur(mes.t + t), v) - modele(c0, v0) - (trainee(v) - trainee(v0));
    v = Math.max(0, v + a * dt); s += v * dt;
  }
  return { vp: v, ds: s };
}

export function decider(cap, mes, P, E) {
  if (mes.masse) P = { ...P, appui_sup: P.appui_sup * CONSTANTES.masse / mes.masse };      // le pilote connaît sa masse (carburant) : l'appui par kg change
  const pts = cap.points;
  const N = pts.length;
  const vmaxP = P.vmax * KMH;
  // prudence effective selon les règles de tactique (calculée par la course, lue dans mes)
  estimerAdherence(P, E, mes);
  memoriserCircuit(P, E, mes);
  const tau = estimerRetard(P, E, mes);               // retard de la chaîne de commande (direction), estimé ou supposé
  const tauP = estimerRetardPedales(P, E, mes);        // retard sur les pédales
  const prud = mes.prudence * E.adh;                    // prudence de la course, corrigée par l'adhérence estimée

  // Milieu de piste et courbure estimée en chaque point
  const { cx, cy, kap } = milieuEtCourbure(pts, P.cap_lissage);

  // Plan de vitesse : limite en virage, lissée, puis passe arrière pour le freinage
  const vlim = new Float64Array(N), fm = new Float64Array(N), pm = new Float64Array(N), fb = new Float64Array(N);
  const coupe = 1 - 0.35 * P.ligne_int;
  for (let i = 0; i < N; i++) {
    let kmax = 0;
    for (let j = Math.max(0, i - 1); j <= Math.min(N - 1, i + 1); j++) kmax = Math.max(kmax, Math.abs(kap[j]));
    fm[i] = P.mem_actif === "oui" ? facteurMemoire(P, E, mes, pts[i].s) : 1;
    fb[i] = P.mem_actif === "oui" ? facteurFreinMemoire(P, E, mes, pts[i].s) : 1;
    pm[i] = mes.prudence * Math.min(E.adh, fm[i]);          // prudence du point : adhérence estimée et mémoire du circuit
    vlim[i] = vitesseVirage(kmax * coupe, P, pm[i], vmaxP);
  }
  // Stands : limite de vitesse de la voie des stands et arrêt sur la ligne
  const stands = mes.stands;
  const butee = new Uint8Array(N);                      // points au-delà de la ligne d'arrêt (butée du stand)
  if (stands.actif) {
    for (let i = 0; i < N; i++) {
      const avant = stands.distLigne - pts[i].s;        // distance du point à la ligne (négatif : au-delà)
      if (stands.libere) { if (avant > -stands.apres && avant < stands.entree) vlim[i] = Math.min(vlim[i], stands.vlimite); }
      else {
        if (avant < stands.entree) vlim[i] = Math.min(vlim[i], stands.vlimite);
        if (avant <= 0.5) { vlim[i] = 0; butee[i] = 1; }
      }
    }
  }
  // Voiture devant : ne pas s'en approcher à moins de la distance de suivi
  if (mes.voisines && mes.voisines.devant) {
    const dv = mes.voisines.devant;
    const reste = dv.ecart - P.ecart_devant;
    const vf = Math.max(0, mes.v + dv.vitesseRel);                                   // vitesse de la voiture suivie
    // la plus grande vitesse d'où l'on peut encore se caler sur la sienne avant la distance de suivi (freinage supposé à 6 m/s²)
    const vcible = Math.max(0, Math.min(vf + 0.5 * reste, reste > 0 ? Math.sqrt(vf * vf + 12 * reste) : 1e9));
    for (let i = 0; i < Math.min(N, 12); i++) vlim[i] = Math.min(vlim[i], Math.max(vcible, 5));
  }
  const fAgr = 0.35 + 0.65 * P.agressivite;              // part de la décélération maximale que le pilote ose utiliser : 35 % (très prudent) à 100 % (freinage limite)
  const vperm = new Float64Array(N);
  vperm[N - 1] = vlim[N - 1];
  for (let i = N - 2; i >= 0; i--) {
    const ds = pts[i + 1].s - pts[i].s;
    const k = Math.max(Math.abs(kap[i]), Math.abs(kap[i + 1]));
    const vn = vperm[i + 1];
    // Décélération disponible évaluée à la vitesse moyenne du tronçon (l'appui aérodynamique, donc l'adhérence, croît avec la vitesse : à la
    // vitesse de sortie seule, on sous-estimerait la décélération de près de moitié). Une itération suffit : v = √(vn² + 2·a·ds).
    const ag = fAgr * fb[i];
    const a0 = decelerationDispo(vn + 1, k, P, pm[i], mes.tempFrein) * ag;
    const vm = 0.5 * (vn + Math.sqrt(vn * vn + 2 * a0 * ds));
    const a = decelerationDispo(vm, k, P, pm[i], mes.tempFrein) * ag;
    vperm[i] = Math.min(vlim[i], Math.sqrt(vn * vn + 2 * a * ds));
  }

  // Freinage : décélération nécessaire pour respecter le plan en chaque point devant
  const v = mes.v;
  // Le freinage et l'accélération n'agissent qu'après le retard tauP : on décide pour l'état prévu à ce moment (vitesse vc, distance parcourue dsP)
  const { vp: vc, ds: dsP } = predireLongitudinal(P, E, mes, tauP);
  const arretStand = stands.actif && !stands.libere;
  let besoin = 0;
  const dispoPlan = Math.max(8, decelerationDispo(vc, Math.abs(kap[0]), P, 1.05, mes.tempFrein) / Math.max(P.frein_marge, 0.1));
  for (let i = 1; i < N; i++) {
    if (pts[i].s - dsP < 0.5) continue;                      // déjà dépassé à l'instant où la commande agira
    const s = pts[i].s - dsP - P.frein_anticip;
    if (vc > vperm[i] + 0.05) {
      const b = (vc * vc - vperm[i] * vperm[i]) / (2 * Math.max(s, 1.5));
      if (arretStand && (butee[i] || vperm[i] < vlim[i] - 1e-6) && b < 0.6 * dispoPlan) continue;      // arrêt au stand : on roule jusqu'au dernier moment puis on freine franchement
      besoin = Math.max(besoin, b);
    }
  }
  const trainee = 0.5 * CONSTANTES.rho * CONSTANTES.CdA * vc * vc / CONSTANTES.masse;
  let frein = 0, gaz = 0;
  let i0 = 0; while (i0 < N - 1 && pts[i0].s < dsP) i0++;
  const vref = vperm[Math.min(i0 + 2, N - 1)];
  const dispoMax = Math.max(8, decelerationDispo(vc, Math.abs(kap[0]) , P, 1.05, mes.tempFrein) / Math.max(P.frein_marge, 0.1));
  // Le pilote ne freine pas dès que la décélération nécessaire dépasse la traînée (freinage doux et précoce, 1 à 2 g) : il attend que la décélération
  // nécessaire atteigne celle qu'il s'autorise (agressivité) et freine alors franchement, le plus tard possible. Avant, il garde l'accélérateur.
  const aAutorisee = decelerationDispo(vc, Math.abs(kap[0]), P, pm[0], mes.tempFrein) * fAgr * fb[0];
  // Hystérésis : une fois le freinage commencé, on le poursuit tant que la décélération nécessaire reste au moins la moitié de celle autorisée
  // (sinon la pédale oscillerait entre 0 et 1 autour du seuil).
  if (!E.freine && besoin > Math.max(trainee + 0.3, 0.9 * aAutorisee)) E.freine = true;
  else if (E.freine && besoin < Math.max(trainee + 0.3, 0.5 * aAutorisee)) E.freine = false;
  if (E.freine) {
    const fbLoc = Math.min(fb[0], fb[Math.min(2, N - 1)]);                // efficacité du freinage mémorisée ici et juste devant
    frein = Math.min(1, (besoin - trainee * 0.6) / (dispoMax * fbLoc));
    E.integrale = 0;
  } else {
    ({ gaz, frein } = commandeVitesse(P, E, vref - vc, mes.dt));
  }
  // Économie de carburant : si le carburant restant ne suffit pas pour finir, on lève le pied (accélérateur plafonné) au prorata du déficit
  if (P.carb_eco === "oui" && mes.carburantMarge < 0 && mes.consoTour > 0) {
    const restant = mes.carburantMarge / mes.consoTour;                          // tours de carburant qui manquent (négatif)
    gaz = Math.min(gaz, Math.max(0.5, 1 + 1.5 * restant));
  }
  if (stands.actif && !stands.libere && stands.distLigne < 6 && v < 3) { frein = 1; gaz = 0; }       // arrêté sur la ligne
  if (stands.actif && stands.arrete) { frein = 1; gaz = 0; }

  // Direction : pilote prédictif (commande prédictive). Stand : la voiture se range vers la droite de la baie, au plus près du garage,
  // puis reprend l'axe de la voie après la ligne.
  let rangement = 0;
  if (stands.actif && stands.rangement) {
    const dl = stands.distLigne;
    rangement = stands.rangement * (stands.libere ? Math.max(0, Math.min(1, (dl + 25) / 25)) : Math.max(0, Math.min(1, (60 - dl) / 35)));
  }
  const mpcInfo = directionPredictive(P, E, {
    tau, hist: E.histCmd ?? [], tNow: mes.t,
    pts, cx, cy, kap, vperm, v, delta0: mes.delta ?? 0, ddelta0: mes.ddelta ?? 0, rangement, prud,
    volantInit: Math.atan(CONSTANTES.empattement * kap[Math.min(3, N - 1)]),
  });
  let volant = Math.max(-CONSTANTES.braquageMax, Math.min(CONSTANTES.braquageMax, mpcInfo.volant));
  // Filtre passe-bas sur la consigne de volant (constante de temps dir_filtre) : atténue le bruit, ajoute du retard
  if (P.dir_filtre > 0 && E.volantFiltre !== undefined) volant = E.volantFiltre += (volant - E.volantFiltre) * mes.dt / (P.dir_filtre + mes.dt);
  else E.volantFiltre = volant;
  (E.histCmd ??= []).push({ t: mes.t, u: volant });                    // consigne émise : elle ne sera appliquée qu'après le retard
  while (E.histCmd.length > 150) E.histCmd.shift();
  E.tau = tau;
  const pointVise = mpcInfo.chemin[Math.min(mpcInfo.chemin.length - 1, 7)] || [0, 0];       // point de la trajectoire prédite, pour l'affichage

  // Cercle d'adhérence : ce que le volant demande latéralement n'est plus disponible pour accélérer (pas de pleins gaz tant que la voiture est braquée)
  const demLat = Math.min(1, Math.abs(v * v * Math.tan(volant) / CONSTANTES.empattement) / (P.mu_sup * E.adh * G));
  gaz *= Math.sqrt(1 - demLat * demLat);

  (E.histPed ??= []).push({ t: mes.t, gaz, frein });                  // pédales émises, appliquées après le retard
  while (E.histPed.length > 150) E.histPed.shift();
  E.tauP = tauP;
  return { volant, gaz, frein, vref, besoin, plan: { vperm, vlim, kap }, visee: { x: pointVise[0], y: pointVise[1] }, mpc: mpcInfo };
}

// ---------------------------------------------------------------------------------------------------------------
// Voiture : mécanique
// ---------------------------------------------------------------------------------------------------------------
export class Voiture {
  constructor(piste, params, id = 1) {
    this.piste = piste;
    this.id = id;
    this.P = { ...params };
    this.bruit = { graine: 12345 + id };
    this.E = { integrale: 0 };
    this.milieu = { adh: 1, vent: 0, couple: 0, eau: 0, pluie: 0 };       // conditions imposées par la course (perturbations)
    this.reinitialiser();
  }

  reinitialiser(sDepart = null) {
    const p = this.piste;
    const s0 = sDepart ?? 5;                 // sur la grille, juste après la ligne : le tour 1 est un tour complet, départ arrêté
    const pt = p.point(s0);
    this.x = pt.x; this.y = pt.y; this.cap = pt.cap; this.z = pt.z;
    this.rapportN = 1; this.rpm = 6000; this.tPassage = 0; this.gazReel = 0; this.freinReel = 0; this.fileGaz = [];
    this.v = 0; this.delta = 0; this.ddelta = 0; this.vy = 0; this.r = 0; this.Fyf = 0; this.Fyr = 0; this.Fyw = [0, 0, 0, 0]; this.trLat = 0; this.derive = 0;
    this.i = Math.floor(s0 / p.pas) % p.n;
    this.s = s0; this.d = 0;
    this.pneu = this.P.pneu_depart;
    this.usurePneu = 0; this.usureFrein = (this.P.frein_usure_depart || 0) / 100; this.tempFrein = 200;
    this.tempPneu = this.P.pneu_temp_depart ?? 80; this.tempRoues = [this.tempPneu, this.tempPneu, this.tempPneu, this.tempPneu]; this.gripTemp = Voiture.adherenceTemperature(this.tempPneu, this.pneu);
    this.carburant = this.P.carburant_depart > 0 ? this.P.carburant_depart : Math.max(3, ((this.P.tours || 5) + (this.P.commissaire === "oui" ? 1.0 * (this.P.commissaire_tours || 1) : 0)) * 1.3 * 1.05); this.carburantDepart = this.carburant;
    this.accLat = 0; this.accLong = 0; this.gaz = 0; this.frein = 0;
    this.contact = 0; this.contacts = 0; this.remises = 0; this.immobile = 0;
    this.grip = 1; this.gripTotal = 1;
    this.commande = { volant: 0, gaz: 0, frein: 0 };
    this.mesure = null;
    this.bruit = { graine: 12345 + this.id * 7919 + Math.round(this.P.pert_graine || 1) * 104729 };
    this.E = { integrale: 0, memoire: this.E?.memoire };
  }

  // Adhérence relative des pneus selon l'usure (1 = neufs)
  // Efficacité des freins selon l'usure (garnitures et disques amincis : moins de force de freinage). Connue du pilote comme la loi d'usure des pneus.
  // Adhérence due à l'eau (1 : piste sèche), voir EAU_GOMMES ; v : vitesse (m/s), h : hauteur d'eau (mm), g : gomme.
  static adherenceEau(h, v, g) {
    if (!(h > 0.005)) return 1;
    const e = EAU_GOMMES[typeEau(g)];
    const vaq = e.vref / Math.sqrt(Math.max(h, 0.1));
    return Math.max(0.12, 1 / (1 + Math.pow(h / e.hc, e.n)) / (1 + Math.pow(Math.max(v, 0) / vaq, 4)));
  }
  static efficaciteFrein(w) { return 1 - 0.4 * w; }
  // Adhérence selon la température de la gomme : cloche autour de la température idéale de la gomme (plus large côté froid que côté chaud).
  static adherenceTemperature(T, gomme) {
    const d = T - GOMMES[gomme].tOpt;
    return Math.max(0.65, 1 - 0.3 * Math.pow(d / (d < 0 ? 40 : 30), 2));
  }
  // Surchauffe : au-delà de 20 °C au-dessus de la température idéale, la gomme se dégrade plus vite (cloques).
  static surusure(T, gomme) { return 1 + Math.pow(Math.max(0, T - GOMMES[gomme].tOpt - 20) / 25, 2); }
  static adherenceUsure(w) {
    let g = 1 - 0.28 * Math.pow(w, 1.5);
    if (w > 0.85) g -= 0.45 * (w - 0.85) / 0.15;
    return Math.max(0.45, g);
  }

  // Un pas de simulation de dt secondes avec la commande { volant, gaz, frein }
  pas(dt, cmd, pente) {
    const C = CONSTANTES, P = this.P;
    // Colonne de direction : asservissement 2e ordre (raideur, amortissement, vitesse limite)
    colonne(P, this, cmd.volant, dt, this.milieu.couple);

    const m = (C.masse + this.carburant) * (1 + (P.pert_masse || 0) / 100);         // voiture + pilote à vide, plus le carburant restant
    const v = this.v;
    const appui = 0.5 * C.rho * C.ClA * v * v;
    const vAir = v + this.milieu.vent;                       // vitesse par rapport à l'air (vent de face > 0)
    const trainee = 0.5 * C.rho * C.CdA * vAir * Math.abs(vAir);
    const N = m * G * Math.cos(Math.atan(pente)) + appui;
    this.grip = Voiture.adherenceUsure(this.usurePneu);
    this.gripTotal = this.grip * this.milieu.adh;
    this.facteurEau = Voiture.adherenceEau(this.milieu.eau, v, this.pneu);
    const muB = GOMMES[this.pneu].mu * this.gripTotal * this.facteurEau;

    // Charges verticales par roue (0 avant gauche, 1 avant droite, 2 arrière gauche, 3 arrière droite ; y > 0 à droite) : poids, appui aérodynamique
    // réparti, transfert longitudinal (accélération du pas précédent) puis transfert latéral. Le transfert latéral m·a·h/voie suit l'accélération
    // latérale avec la dynamique du roulis (1er ordre) ; l'essieu avant en porte la part `roulis_avant` (raideur des barres antiroulis).
    const poids = m * G * Math.cos(Math.atan(pente));
    const transfert = m * this.accLong * C.hauteurCG / C.empattement;      // freinage : l'avant se charge, l'arrière se délleste
    const FzAv = Math.max(0.05 * N, poids * C.chargeAvant + appui * C.appuiAvant - transfert);
    const FzAr = Math.max(0.05 * N, poids * (1 - C.chargeAvant) + appui * (1 - C.appuiAvant) + transfert);
    this.chargeAv = FzAv / (FzAv + FzAr);
    this.trLat += (m * this.accLat * C.hauteurCG / C.voie - this.trLat) * (1 - Math.exp(-dt / C.tauRoulis));
    const rho = (P.roulis_avant ?? 50) / 100;
    const dAv = Math.max(-0.9 * FzAv / 2, Math.min(0.9 * FzAv / 2, rho * this.trLat)), dAr = Math.max(-0.9 * FzAr / 2, Math.min(0.9 * FzAr / 2, (1 - rho) * this.trLat));
    const Fz = [FzAv / 2 + dAv, FzAv / 2 - dAv, FzAr / 2 + dAr, FzAr / 2 - dAr];
    // adhérence de chaque roue : gomme, usure, piste, température de la roue, sensibilité à la charge
    this.Fzw = Fz;
    const gT = this.tempRoues.map((T) => Voiture.adherenceTemperature(T, this.pneu));
    this.gripTemp = (gT[0] + gT[1] + gT[2] + gT[3]) / 4;
    this.gripTempLim = Math.min((gT[0] + gT[1]) / 2, (gT[2] + gT[3]) / 2);          // l'essieu le moins adhérent limite la voiture (lu par le pilote sur les capteurs de température)
    const Fadh = Fz.map((f, k) => muB * gT[k] * Math.max(0.5, Math.min(1.4, 1 - C.sensibiliteCharge * (f / C.chargeNominale - 1))) * f);
    const L = C.empattement, lr = C.chargeAvant * L, lf = L - lr;           // distances du centre de gravité aux essieux avant et arrière

    // Efforts longitudinaux par essieu : propulsion à l'arrière, freinage réparti ; chaque essieu est plafonné à son adhérence (antiblocage)
    const fade = Math.max(0.45, Math.min(1, 1 - 0.5 * Math.max(0, this.tempFrein - 900) / 300)) * (this.tempFrein < 300 ? 0.88 + 0.12 * (this.tempFrein / 300) : 1);
    // Réponse de la chaîne de traction : le gaz arrive avec un retard pur puis suit un 1er ordre ; le frein suit un 1er ordre
    const nRetard = Math.round(C.retardMoteur / dt);
    this.fileGaz.push(cmd.gaz);
    const gazRetarde = this.fileGaz.length > nRetard ? this.fileGaz.shift() : 0;
    this.gazReel += (gazRetarde - this.gazReel) * (1 - Math.exp(-dt / C.tauMoteur));
    this.freinReel += (cmd.frein - this.freinReel) * (1 - Math.exp(-dt / C.tauFrein));
    // Boîte de vitesses : le régime découle de la vitesse et du rapport ; passage monte/descend aux régimes limites, couple coupé pendant le passage
    const kmh = v * 3.6, sr = C.seuilsRapports;
    if (this.tPassage > 0) this.tPassage -= dt;
    else {
      const rpmG = C.regimeMax * kmh / sr[this.rapportN - 1];
      if (rpmG > C.regimeMonte && this.rapportN < sr.length) { this.rapportN++; this.tPassage = C.tempsPassage; }
      else if (this.rapportN > 1 && rpmG < C.regimeDescend) { this.rapportN--; this.tPassage = C.tempsPassage; }
    }
    const rpmRoue = C.regimeMax * kmh / sr[this.rapportN - 1];
    this.rpm = Math.max(rpmRoue, 6000 + 1500 * this.gazReel);             // à l'arrêt ou presque : l'embrayage patine
    const puissanceRel = this.rpm < 6000 ? 0.55 : this.rpm < 9500 ? 0.55 + 0.45 * (this.rpm - 6000) / 3500 : this.rpm < 12200 ? 1 : Math.max(0.8, 1 - 0.2 * (this.rpm - 12200) / 1000);
    const Fdemande = this.tPassage > 0 || this.carburant <= 0 ? 0 : this.gazReel * Math.min(C.rendement * C.puissance * puissanceRel / Math.max(v, 2), C.forceMoteurMax);
    const FfreinDem = this.freinReel * C.freinMax * fade * Voiture.efficaciteFrein(this.usureFrein);
    const kb = (this.P.frein_repartition ?? 62) / 100;                    // part du freinage sur l'essieu avant (réglage de la voiture)
    // Freinage : réparti entre les essieux (kb), puis à parts égales entre les deux roues d'un essieu ; chaque roue est plafonnée à son adhérence (antiblocage)
    const Fbr = [Math.min(kb * FfreinDem / 2, 0.9 * Fadh[0]), Math.min(kb * FfreinDem / 2, 0.9 * Fadh[1]),
      Math.min((1 - kb) * FfreinDem / 2, 0.9 * Fadh[2]), Math.min((1 - kb) * FfreinDem / 2, 0.9 * Fadh[3])];
    // Traction (antipatinage) : chaque roue arrière ne peut pousser que de ce qui reste de son adhérence une fois sa force latérale actuelle (majorée) prélevée.
    const reserve = (k) => Math.sqrt(Math.max(0, (0.95 * Fadh[k]) ** 2 - Math.min(1.2 * Math.abs(this.Fyw[k]), 0.95 * Fadh[k]) ** 2));
    const Cg = reserve(2), Cd = reserve(3);
    // Différentiel : ouvert, le couple se répartit à parts égales et la roue la moins chargée (l'intérieure en virage) limite la poussée des deux ;
    // bloqué, chaque roue pousse jusqu'à sa limite. Le taux de blocage interpole. Un différentiel qui bloque reporte du couple sur la roue intérieure
    // (la plus lente) : la différence de poussée entre les roues crée directement un moment de lacet opposé au virage (sous-virage en accélération).
    const lam = (this.P.diff_blocage ?? 100) / 100;
    const Fouvert = 2 * Math.min(Fdemande / 2, Cg, Cd), Fbloque = Math.min(Fdemande, Cg + Cd);
    const Fax = Fouvert + lam * (Fbloque - Fouvert);
    const biais = lam * C.biaisDiffMax * Math.tanh(this.r / 0.03);          // part du couple reportée sur la roue droite (intérieure si r > 0)
    let Fd = Math.min(Cd, Fax / 2 * (1 + biais)); const Fg = Math.min(Cg, Fax - Fd); Fd = Math.min(Cd, Fax - Fg);
    this.kDiff = Fdemande > 1 ? Math.min(1, (Fg + Fd) / Fdemande) : 1;
    const Fdrive = Fg + Fd;
    const Fbrake = Fbr[0] + Fbr[1] + Fbr[2] + Fbr[3];
    const Fx = [-Fbr[0], -Fbr[1], Fg - Fbr[2], Fd - Fbr[3]];
    // Il reste à chaque roue de quoi tenir latéralement ce que la force longitudinale ne consomme pas (ellipse d'adhérence)
    const Dy = Fx.map((fx, k) => (k < 2 ? 1 - C.sousVirage : 1 + C.sousVirage) * Math.sqrt(Math.max(0, Fadh[k] * Fadh[k] - fx * fx)));
    const Fresist = trainee + C.roulement * m * G + m * G * pente;

    // Dynamique du plan (modèle à quatre roues) : vitesses longitudinale vx, latérale vy (vers la droite) et de lacet r (vers la droite).
    // Chaque roue a sa vitesse (celle du centre de gravité plus l'effet de la rotation), donc son angle de dérive ; sa force latérale suit une courbe qui
    // croît, passe par un pic puis décroît doucement, avec une longueur de relaxation. Forces et moments sont sommés sur les quatre roues.
    // Sous-pas pour la raideur des pneus. Pas de géométrie d'Ackermann : les deux roues avant ont le même angle.
    const delta = this.delta, cd = Math.cos(delta), sd = Math.sin(delta);
    const nSous = 4, hs = dt / nSous;
    const yw = [-C.voie / 2, C.voie / 2, -C.voie / 2, C.voie / 2], xw = [lf, lf, -lr, -lr];
    let vx = this.v, vy = this.vy, r = this.r;
    const alw = [0, 0, 0, 0];
    let Fys = 0;
    const vx0 = vx;
    for (let k = 0; k < nSous; k++) {
      const tau = Math.min(1, Math.max(vx, 3) / C.pneuRelax * hs);
      let Fxs = 0, M = 0; Fys = 0;
      for (let w = 0; w < 4; w++) {
        const vxw = Math.max(vx - r * yw[w], 4);
        const al = Math.atan((vy + xw[w] * r) / vxw) - (w < 2 ? delta : 0);
        alw[w] = al;
        const cible = -Dy[w] * Math.sin(C.pneuC * Math.atan(C.pneuB * al));
        this.Fyw[w] += (cible - this.Fyw[w]) * tau;
        const cw = w < 2 ? cd : 1, sw = w < 2 ? sd : 0;
        const fxb = Fx[w] * cw - this.Fyw[w] * sw, fyb = this.Fyw[w] * cw + Fx[w] * sw;       // forces dans le repère de la voiture
        Fxs += fxb; Fys += fyb; M += xw[w] * fyb - yw[w] * fxb;
      }
      const ax = (Fxs - Fresist) / m + vy * r;
      const ay = Fys / m - vx * r;
      const ar = M / C.inertieLacet;
      vx += ax * hs; vy += ay * hs; r += ar * hs;
      if (vx < 0.05 && ax < 0) vx = Math.max(0, vx);
      // À basse vitesse l'angle de dérive n'a pas de sens : on rejoint peu à peu la cinématique de la voiture à direction seule
      const w = Math.max(0, Math.min(1, (vx - 3) / 3));
      const rk = vx * Math.tan(delta) / L;
      vy = w * vy + (1 - w) * lr * rk; r = w * r + (1 - w) * rk;
      this.cap += r * hs;
      this.x += (Math.sin(this.cap) * vx + Math.cos(this.cap) * vy) * hs;
      this.y += (Math.cos(this.cap) * vx - Math.sin(this.cap) * vy) * hs;
    }
    vx = Math.max(0, vx);
    this.v = vx; this.vy = vy; this.r = r;
    this.derive = Math.atan2(vy, Math.max(vx, 1));
    this.accLong = (vx - vx0) / dt;
    this.Fyf = this.Fyw[0] + this.Fyw[1]; this.Fyr = this.Fyw[2] + this.Fyw[3];
    this.accLat = Fys / m;
    const Flat = Math.abs(Fys);
    const FlongMax = Fadh[0] + Fadh[1] + Fadh[2] + Fadh[3];
    this.gaz = cmd.gaz; this.frein = cmd.frein;

    // Usure des pneus (sollicitation par rapport à l'adhérence de gommes neuves)
    const F0 = GOMMES[this.pneu].mu * N;
    const usage = Math.hypot(Flat / F0, Math.min(Math.abs(Fdrive - Fbrake), FlongMax) / F0);
    const sec = GOMMES[this.pneu].humide ? 1 + GOMMES[this.pneu].usureSec * (1 - Math.min(1, this.milieu.eau / 0.5)) : 1;           // une gomme de pluie sur le sec grille
    this.usurePneu = Math.min(1, this.usurePneu + GOMMES[this.pneu].usure * sec * usage * usage * Voiture.surusure(this.tempPneu, this.pneu) * dt);
    // Température des pneus : la puissance dissipée par le glissement (force latérale × vitesse de glissement, force longitudinale × glissement
    // longitudinal estimé à 4 %) et par le roulement chauffe la gomme ; l'air et la piste la refroidissent (d'autant plus que la voiture va vite).
    const mouille = Math.min(1, this.milieu.eau / 0.5);
    const Tpiste = (P.pert_temp_piste ?? 35) - ((P.pert_temp_piste ?? 35) - 15) * mouille;      // l'eau de pluie (15 °C) refroidit la gomme
    const refroid = 1 + 0.8 * Math.min(1, this.milieu.eau);
    for (let w = 0; w < 4; w++) {                           // chaque pneu a sa température (un quart de la capacité et du refroidissement)
      const Pglis = Math.abs(this.Fyw[w]) * v * Math.abs(Math.sin(alw[w])) + C.glissementLong * Math.abs(Fx[w]) * v;
      const Proul = C.roulement * m * G / 4 * v;
      this.tempRoues[w] += ((C.pneuPartGlissement * Pglis + C.pneuPartRoulement * Proul) - refroid * (C.pneuH0 + C.pneuH1 * v) / 4 * (this.tempRoues[w] - Tpiste)) / (C.pneuCth / 4) * dt;
    }
    this.tempPneu = (this.tempRoues[0] + this.tempRoues[1] + this.tempRoues[2] + this.tempRoues[3]) / 4;
    // Carburant : débit proportionnel à la puissance mécanique fournie (rendement thermique), borné par le débit maximal autorisé
    const Pmeca = Math.max(0, Fdrive) * v / C.rendement;
    this.debit = this.carburant > 0 ? Math.min(C.debitMax, Pmeca / (C.rendementThermique * C.pci) + C.debitRalenti) : 0;
    this.carburant = Math.max(0, this.carburant - this.debit * dt);
    // Freins : échauffement, refroidissement, usure
    const Pb = Fbrake * v;
    const h = C.freinH0 + C.freinH1 * v;
    this.tempFrein += (Pb / (C.freinC * (1 - 0.35 * this.usureFrein)) - h * (this.tempFrein - C.tAir) / (C.freinC * (1 - 0.35 * this.usureFrein))) * dt;
    const chaud = 1 + Math.pow(Math.max(0, this.tempFrein - 600) / 300, 2);
    this.usureFrein = Math.min(1, this.usureFrein + Pb * chaud * dt / 8e8);

    // Position sur la piste et murs
    const loc = this.piste.localiser(this.x, this.y, this.i);
    this.i = loc.i; this.s = loc.s; this.d = loc.d; this.z = loc.z;
    const limite = loc.larg / 2 + (loc.vib ?? 1.6) + 0.05 - CONSTANTES.demiLargeur - 0.1;   // glissière après les vibreurs (1,6 m ; aucun dans l'épingle)
    this.contact = Math.max(0, this.contact - dt);
    if (Math.abs(loc.d) > limite) {
      const dir = Math.sign(loc.d);
      const nx = Math.cos(loc.cap), ny = -Math.sin(loc.cap);
      const exces = Math.abs(loc.d) - limite;
      this.x -= nx * dir * exces; this.y -= ny * dir * exces;
      this.d = dir * limite;
      if (this.contact <= 0) { this.contacts++; this.v *= 0.6; this.vy *= 0.6; }
      this.contact = 0.8;
      this.v = Math.max(0, this.v - 6 * dt);
      // le mur redresse la voiture
      const ecart = ((loc.cap - this.cap + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
      if (Math.sign(ecart) === dir) this.cap += ecart * Math.min(1, 6 * dt);
    }
    // Voiture bloquée : remise en piste
    if (this.v < 1.0 && !this.enArret) this.immobile += dt; else this.immobile = 0;
    if (this.immobile > 6) {
      const pt = this.piste.point(this.s);
      this.x = pt.x; this.y = pt.y; this.cap = pt.cap; this.v = 8; this.delta = 0; this.ddelta = 0; this.vy = 0; this.r = 0; this.Fyf = 0; this.Fyr = 0; this.Fyw = [0, 0, 0, 0]; this.trLat = 0;
      this.remises++; this.immobile = 0;
    }
  }

  get rapport() { return this.rapportN; }
  get regime() { return this.rpm; }
}

// ---------------------------------------------------------------------------------------------------------------
// Course : tours, temps, statistiques, règles de tactique et d'arrêt aux stands
// ---------------------------------------------------------------------------------------------------------------
const DT = 0.01;                 // pas de la mécanique (s)
const PERIODE_PILOTE = 0.04;     // le pilote décide à 25 Hz
const PERIODE_TRACE = 0.05;      // la trace (oscilloscope) garde 20 points par seconde

// Signaux enregistrés pour les oscilloscopes (une fenêtre glissante de 150 s)
export const SIGNAUX = ["t", "s", "v", "vref", "gaz", "frein", "volant", "delta", "d", "accLat", "accLong", "tempFrein", "usurePneu", "gripTotal", "adhEst", "adhReel", "retardEst", "retardPedEst", "tAG", "tAD", "tRG", "tRD", "fzAG", "fzAD", "fzRG", "fzRD", "tempPneu", "gripTemp", "carburant", "prudence", "vent", "regime", "eau", "gripEau", "pluie"];
export class Trace {
  constructor(capacite = 3000) {
    this.cap = capacite; this.n = 0;
    this.d = {};
    for (const k of SIGNAUX) this.d[k] = new Float32Array(capacite);
  }
  vider() { this.n = 0; }
  pousser(valeurs) {
    const i = this.n % this.cap;
    for (const k of SIGNAUX) this.d[k][i] = valeurs[k];
    this.n++;
  }
  // Les `duree` dernières secondes d'un signal : { t: [], y: [] } dans l'ordre chronologique
  serie(cle, duree) {
    const nb = Math.min(this.n, this.cap, Math.ceil(duree / PERIODE_TRACE));
    const t = new Array(nb), y = new Array(nb);
    for (let k = 0; k < nb; k++) {
      const i = (this.n - nb + k) % this.cap;
      t[k] = this.d.t[i]; y[k] = this.d[cle][i];
    }
    return { t, y };
  }
}

// Piste rectiligne fictive, pour les essais en laboratoire (réponses indicielles) : x est, y nord, la voiture roule vers le nord.
export function pisteDroite() {
  return {
    n: 1, L: 1e9, pas: 1e9, pente: () => 0, point: (s) => ({ x: 0, y: s, z: 0, larg: 100, courb: 0, cap: 0 }),
    localiser: (x, y) => ({ i: 0, s: y, d: x, cap: 0, z: 0, larg: 100 }),
  };
}

// Réponse indicielle de la colonne de direction : consigne = échelon d'amplitude `amp` (rad) à t = 0.
// `couple` : échelon d'accélération perturbatrice (rad/s²) appliqué à partir de tCouple (essai de rejet de perturbation).
export function reponseColonne(P, amp, duree = 1.5, { couple = 0, tCouple = 0.75, dt = 0.002 } = {}) {
  const et = { delta: 0, ddelta: 0 };
  const t = [], consigne = [], angle = [];
  let vitesseMax = 0;
  for (let k = 0; k * dt <= duree; k++) {
    const tt = k * dt;
    colonne(P, et, amp, dt, tt >= tCouple ? couple : 0);
    vitesseMax = Math.max(vitesseMax, Math.abs(et.ddelta));
    t.push(tt); consigne.push(amp); angle.push(et.delta);
  }
  return { t, consigne, angle, saturee: vitesseMax >= P.dir_vmax * Math.PI / 180 * 0.999 };
}

// Réponse indicielle de la boucle de vitesse : la vraie mécanique (moteur, traînée, adhérence) sur une ligne droite, pilotée par le
// régulateur PI seul. La consigne passe de v0 à v1 (km/h) à t = 1 s ; `vent` : rafale de face (m/s) soufflant à partir de tVent.
export function reponseVitesse(P, v0, v1, duree = 25, { vent = 0, tVent = 12 } = {}) {
  const Pv = { ...P, pert_masse: 0, pert_biais: 0 };
  const voit = new Voiture(pisteDroite(), Pv, 99);
  voit.reinitialiser(0); voit.v = v0 / 3.6;
  const E = { integrale: 0 };
  const t = [], v = [], consigne = [], gaz = [], frein = [];
  let cmd = { gaz: 0, frein: 0 }, reste = 0;
  // 10 s de mise en régime à la vitesse de départ (non tracées), puis l'essai : on part d'un régime établi
  for (let k = -1000; k * DT <= duree; k++) {
    const tt = k * DT;
    voit.milieu.vent = tt >= tVent ? vent : 0;
    const ref = (tt >= 1 ? v1 : v0) / 3.6;
    reste -= DT;
    if (reste <= 0) { reste += PERIODE_PILOTE; cmd = commandeVitesse(Pv, E, ref - voit.v, PERIODE_PILOTE); }
    voit.pas(DT, { volant: 0, gaz: cmd.gaz, frein: cmd.frein }, 0);
    if (k >= 0 && k % 5 === 0) { t.push(tt); v.push(voit.v * 3.6); consigne.push(ref * 3.6); gaz.push(cmd.gaz); frein.push(cmd.frein); }
  }
  return { t, v, consigne, gaz, frein };
}

// Indicateurs d'une réponse indicielle (échelon de y0 à y1) : dépassement (%), temps de montée 10-90 % (s), temps de réponse à 5 % (s), erreur finale.
export function indicateursEchelon(t, y, y0, y1, t0 = 0) {
  const A = y1 - y0;
  if (!Math.abs(A)) return null;
  const u = y.map((v) => (v - y0) / A);
  let pic = -Infinity, tr10 = null, tr90 = null, ts = null;
  for (let k = 0; k < t.length; k++) {
    if (t[k] < t0) continue;
    pic = Math.max(pic, u[k]);
    if (tr10 === null && u[k] >= 0.1) tr10 = t[k] - t0;
    if (tr90 === null && u[k] >= 0.9) tr90 = t[k] - t0;
  }
  for (let k = t.length - 1; k >= 0; k--) { if (t[k] >= t0 && Math.abs(u[k] - 1) > 0.05) { ts = k + 1 < t.length ? t[k + 1] - t0 : null; break; } if (k === 0) ts = 0; }
  const fin = u[u.length - 1];
  return { depassement: Math.max(0, (pic - 1) * 100), montee: tr10 !== null && tr90 !== null ? tr90 - tr10 : null, reponse5: ts, erreurFinale: (1 - fin) * 100 };
}

// Voiture de commissaire (voiture de sécurité) : pas de dynamique détaillée, elle suit un profil de vitesse imposé le long de l'axe de la piste
// (limité en ligne droite, par une accélération latérale en virage, accélération et freinage bornés). Le pilote la perçoit comme n'importe quelle
// voiture devant lui (capteur « voisines ») tant qu'elle est sur la piste et la suit à la distance de suivi. À la fin de son dernier tour elle
// entre dans la voie des stands (60 km/h), la traverse et se gare sur le bord droit juste après la sortie, où elle reste.
// Phases : « piste » → « stands » → « gare » (roulage jusqu'au point d'arrêt) → « garee ».
export class VoitureCommissaire {
  constructor(piste, P, pit = null) {
    this.piste = piste;
    this.pit = pit;                                                   // voie des stands (piste à part, mêmes abscisses) ou null
    this.vmax = (P.commissaire_vitesse || 150) / 3.6;
    this.nTours = Math.max(1, Math.round(P.commissaire_tours || 1));
    this.aLat = 6.0; this.acc = 4.0; this.dec = 4.5;                  // m/s²
    const N = piste.n, pas = piste.pas, L = piste.L;
    const S = piste.stands;
    this.sEntree = S ? S.s_entree : L - 330;
    this.sSortie = S ? S.s_sortie : L + 40;                           // abscisse (déroulée) de la fusion de sortie
    this.vStands = (S ? S.limite : 60) / 3.6;
    this.sGare = this.sSortie + 30;                                   // point d'arrêt, après la sortie des stands
    const passes = (vl) => {
      for (let tour = 0; tour < 2; tour++) {                          // deux passes circulaires : le profil est cohérent à la jonction
        for (let i = N - 1; i >= -N; i--) { const a = ((i % N) + N) % N, b = (a + 1) % N; vl[a] = Math.min(vl[a], Math.sqrt(vl[b] * vl[b] + 2 * this.dec * pas)); }
        for (let i = 0; i < 2 * N; i++) { const a = i % N, b = (a + 1) % N; vl[b] = Math.min(vl[b], Math.sqrt(vl[a] * vl[a] + 2 * this.acc * pas)); }
      }
      return vl;
    };
    const vl = new Float64Array(N);
    for (let i = 0; i < N; i++) vl[i] = Math.min(this.vmax, Math.sqrt(this.aLat / Math.max(Math.abs(piste.courbure[i]), 1e-4)));
    this.profil = passes(Float64Array.from(vl));
    // dernier tour : elle doit être à la vitesse de la voie des stands à l'entrée de celle-ci
    const vf = Float64Array.from(vl);
    for (let i = Math.floor(this.sEntree / pas); i < N; i++) vf[i] = Math.min(vf[i], this.vStands);
    this.profilFin = passes(vf);
    this.reinitialiser();
  }
  reinitialiser() {
    this.s = 5 + 28; this.d = 0; this.v = 0; this.tour = 1; this.phase = "piste";
    this.d0 = 0; this.cap = 0;
    this.majPose();
  }
  get actif() { return true; }                                        // toujours là : garée, elle reste visible
  get suit() { return this.phase === "piste"; }                       // sur la piste devant le pilote
  get opacite() { return 1; }
  get visiblePourCapteurs() { return this.suit; }
  // décalage latéral (m, > 0 à droite) de l'axe de la voie des stands par rapport à celui de la piste à l'abscisse s
  decalagePit(s) {
    const a = this.piste.point(s), b = this.pit.point(s);
    return (b.x - a.x) * Math.cos(a.cap) - (b.y - a.y) * Math.sin(a.cap);
  }
  majPose() {
    const L = this.piste.L;
    let pt, dec = 0;
    if (this.phase === "stands" && this.pit) {                        // la voie des stands s'ouvre à droite : on y glisse depuis l'axe de la piste sur 20 m
      pt = this.pit.point(this.s % L);
      const tr = this.piste.point(this.s % L), f = Math.max(0, Math.min(1, (this.s - this.sEntree) / 20)), u = f * f * (3 - 2 * f);
      this.x = tr.x + (pt.x - tr.x) * u; this.y = tr.y + (pt.y - tr.y) * u; this.z = pt.z; this.cap = tr.cap + (pt.cap - tr.cap) * u;
      return;
    }
    pt = this.piste.point(this.s % L);
    if (this.phase === "gare" || this.phase === "garee") {
      const larg = pt.larg ?? 11, f = Math.max(0, Math.min(1, (this.s - this.sSortie) / (this.sGare - this.sSortie)));
      const u = f * f * (3 - 2 * f);
      dec = this.d0 + (larg / 2 + 0.8 - this.d0) * u;                 // jusqu'au bord droit, sur le vibreur
    }
    this.d = dec;
    this.x = pt.x + Math.cos(pt.cap) * dec; this.y = pt.y - Math.sin(pt.cap) * dec; this.z = pt.z; this.cap = pt.cap;
  }
  pas(dt) {
    const L = this.piste.L;
    if (this.phase === "garee") return;
    const sAvant = this.s;
    if (this.phase === "piste") {
      const i = Math.floor(((this.s % L) + L) % L / this.piste.pas) % this.piste.n;
      const cible = (this.tour >= this.nTours ? this.profilFin : this.profil)[i];
      this.v = this.v < cible ? Math.min(cible, this.v + this.acc * dt) : Math.max(cible, this.v - this.dec * dt);
      this.s += this.v * dt;
      if (this.s >= L) { this.s -= L; this.tour++; }
      if (this.tour >= this.nTours && sAvant < this.sEntree && this.s >= this.sEntree) this.phase = this.pit ? "stands" : "gare";
    } else if (this.phase === "stands") {
      this.v = this.v < this.vStands ? Math.min(this.vStands, this.v + this.acc * dt) : Math.max(this.vStands, this.v - this.dec * dt);
      this.s += this.v * dt;
      if (this.s >= this.sSortie) { this.phase = "gare"; this.d0 = this.pit ? this.decalagePit(this.sSortie % L) : 0; }
    } else {                                                          // « gare » : freine pour s'arrêter au point d'arrêt
      const reste = Math.max(0, this.sGare - this.s);
      const vmaxArret = Math.min(this.vStands, Math.sqrt(2 * 3.0 * reste));
      this.v = this.v < vmaxArret ? Math.min(vmaxArret, this.v + this.acc * dt) : Math.max(vmaxArret, this.v - this.dec * dt);
      this.s += this.v * dt;
      if (reste < 0.2 || this.s >= this.sGare) { this.s = this.sGare; this.v = 0; this.phase = "garee"; }
    }
    this.majPose();
  }
}

export class Course {
  constructor(piste, parametres, schema) {
    this.piste = piste;
    this.schema = schema;
    this.params = { ...parametres };
    this.voitures = [new Voiture(piste, this.params, 1)];
    this.pit = piste.voieStands ? piste.voieStands() : null;     // voie des stands (piste à part, mêmes abscisses), ou null
    this.commissaire = null;
    this.meteo = new Meteo(piste, this.params);
    this.traces = this.voitures.map(() => new Trace());
    this.reinitialiser();
  }

  // Conditions de course : processus lents (rafales, adhérence, bosses) tirés avec la graine d'épreuve : mêmes perturbations à chaque essai
  initialiserMilieu() {
    const g = Math.round(this.params.pert_graine || 1);
    this.lents = { rafales: new Lent(7001 + g * 31, 3), adhesion: new Lent(8009 + g * 37, Math.max(1, this.params.pert_adh_periode || 10)), couple: new Lent(9001 + g * 41, 0.4) };
    this.tTrace = 0;
    this.milieu = { adh: 1, vent: 0, couple: 0, eau: 0, pluie: 0 };
  }
  // Mise à jour des conditions à chaque pas ; la zone glissante dépend de la position de chaque voiture
  majMilieu(v) {
    const P = this.params, m = v.milieu;
    const x = this.lents.adhesion.x;
    m.adh = Math.max(0.2, 1 - (P.pert_adh_perte || 0) / 100 + ((P.pert_adh_var || 0) / 100) * Math.max(-1, Math.min(1, x)));
    const L = this.piste.L;
    if (P.pert_zone_perte > 0) {
      const d = (((v.s - P.pert_zone_s) % L) + L) % L;
      if (d < P.pert_zone_long) m.adh *= 1 - P.pert_zone_perte / 100 * Math.min(1, d / 6, (P.pert_zone_long - d) / 6 + 0.001);
    }
    this.meteo.passage(v);
    m.eau = this.meteo.eauA(v.s); m.pluie = this.meteo.pluieA(v.s);
    m.vent = (P.pert_vent || 0) + (P.pert_rafales || 0) * this.lents.rafales.x;
    // équivalent en rad/s² d'un angle de « pert_couple » degrés avec la raideur par défaut (420)
    m.couple = (P.pert_couple || 0) * Math.PI / 180 * 420 * Math.max(-3, Math.min(3, this.lents.couple.x));
  }

  reinitialiser() {
    this.t = 0;
    this.tours = [];            // tours terminés
    this.acc = 0;
    this.nbTours = this.params.tours;
    this.termine = false;
    // tour de suivi derrière la voiture de commissaire (option) : la course ne commence qu'au passage de la ligne après son effacement
    this.commissaire = this.params.commissaire === "oui" ? new VoitureCommissaire(this.piste, this.params, this.pit) : null;
    this.suivi = !!this.commissaire; this.tCourse = 0;
    this.voitures.forEach((v) => { v.piste = this.piste; v.P = { ...this.params }; v.reinitialiser(); });
    this.etats = this.voitures.map((v) => this.etatInitial(v));
    this.initialiserMilieu();
    this.meteo = new Meteo(this.piste, this.params);
    this.traces.forEach((tr) => tr.vider());
  }

  etatInitial(v) {
    return {
      tourCourant: 1, debutTour: 0, vmaxTour: 0, distTour: 0, usureFreinDebut: 0, usurePneuDebut: 0, tempMax: 0,
      secteurs: [], dernierS: v.s, resteAvantPilote: 0, arretDemande: false, arretMotif: "", arretPhase: "aucune",
      arretChrono: 0, arrets: [], distTotale: 0, vmax: 0, tempsRoule: 0, journal: [], tempsDebutArret: 0,
      commande: { volant: 0, gaz: 0, frein: 0 }, commandeAppliquee: { volant: 0, gaz: 0, frein: 0 }, historique: [], plan: null, vref: 0, profilD: [], profilDDernier: null, capteurs: null, prudence: this.params.prudence,
      meilleur: null, derniereLigne: false, profil: [], profilMeilleur: null, profilEnCours: [],
    };
  }

  parametresVoiture(i = 0) { return this.voitures[i].P; }
  changerParametres(parametres) {
    this.params = { ...parametres };
    this.voitures.forEach((v) => { v.P = { ...this.params }; });
    this.nbTours = this.params.tours;
  }

  // Marge de carburant (kg) : carburant restant moins ce que les tours restants vont consommer, d'après la consommation du dernier tour
  // (0 tant qu'aucun tour n'est terminé : le pilote ne sait pas encore ce qu'il consomme).
  margeCarburant(v, e) {
    if (!e.consoTour) return 0;
    const restants = this.nbTours - e.tourCourant + 1 - v.s / v.piste.L;
    return v.carburant - e.consoTour * restants;
  }

  // --- règles --------------------------------------------------------------------------------------------------
  // Adhérence de la gomme que connaît le pilote, par rapport à la gomme moyenne neuve à sa température idéale : composition, et température
  // des pneus si le pilote la lit (capteurs infrarouges) et connaît la fenêtre de la gomme.
  rapportGomme(v) {
    return GOMMES[v.pneu].mu / GOMMES.moyen.mu * (v.P.pneu_temp_pilote === "non" ? 1 : (v.gripTempLim ?? Voiture.adherenceTemperature(v.tempPneu, v.pneu))) * Voiture.adherenceEau(v.eauVue || 0, v.v, v.pneu);
  }

  prudenceEffective(v, e) {
    const P = v.P;
    let p = P.prudence;
    p *= this.rapportGomme(v);                              // le pilote connaît sa gomme (et lit sa température) : moins d'adhérence, moins d'audace
    if (P.eco_seuil > 0 && v.usurePneu * 100 >= P.eco_seuil) p -= P.eco_reduc;
    const restants = this.nbTours - e.tourCourant + 1;
    if (P.attaque_tours > 0 && restants <= P.attaque_tours) p += P.attaque_bonus;
    return p;
  }

  // Gomme que le pilote voudrait monter d'après l'eau qu'il mesure (moyenne sur ~15 s), avec hystérésis : égale à la gomme actuelle s'il n'y a rien à changer.
  cibleMeteo(v, e) {
    const P = v.P, h = e.eauMoy || 0, cur = v.pneu, humide = !!GOMMES[cur].humide;
    const choix = () => (P.meteo_pneu_pluie === "auto" ? (h > (cur === "pluie" ? 1.2 : 2.5) ? "pluie" : "inter") : P.meteo_pneu_pluie);
    if (!humide) return h > P.meteo_seuil_inter ? choix() : cur;
    if (h < P.meteo_seuil_sec) return P.meteo_pneu_sec;
    return P.meteo_pneu_pluie === "auto" ? choix() : cur;
  }

  evaluerRegles(v, e) {
    const P = v.P;
    if (e.arretDemande || e.arretPhase !== "aucune") return;
    const restants = this.nbTours - e.tourCourant + 1;     // tours à courir, tour courant compris
    if (restants < 2) return;                              // pas d'arrêt dans le dernier tour
    if (P.meteo_arret === "oui" && !this.suivi && this.t - (e.tArretMeteo ?? -1e9) > 120) {      // changement de gommes selon la météo
      const c = this.cibleMeteo(v, e);
      if (c !== v.pneu) { e.tArretMeteo = this.t; this.demanderArret(e, `météo : eau ${(e.eauMoy ?? 0).toFixed(1)} mm, passage aux ${GOMMES[c].humide ? (c === "inter" ? "intermédiaires" : "pneus de pluie") : "slicks"}`); return; }
    }
    if (v.usurePneu * 100 >= P.arret_usure) this.demanderArret(e, `usure des pneus ${Math.round(v.usurePneu * 100)} % ≥ ${P.arret_usure} %`);
    else if (P.arret_tour > 0 && e.tourCourant === P.arret_tour) this.demanderArret(e, `arrêt programmé au tour ${P.arret_tour}`);
  }
  // Bouton « Arrêt au stand » : un appui demande l'arrêt (à la première occasion) ; la voiture reste ensuite à l'arrêt jusqu'à un nouvel appui.
  // Pendant la demande, un appui annule (tant que la voiture n'est pas dans la voie des stands).
  appuiStand(i = 0) {
    const e = this.etats[i], v = this.voitures[i];
    if (e.arretPhase === "arret" && e.arretManuel) { e.liberer = true; return; }
    if (e.arretPhase === "demande") {
      if (!e.arretManuel) { e.arretManuel = true; e.liberer = false; return; }             // demande automatique : le joueur la garde en main
      if (!this.pit || v.piste !== this.pit) {
        e.arretPhase = "aucune"; e.arretDemande = false; e.arretManuel = false;
        e.journal.push({ t: this.t, texte: "Arrêt au stand annulé" });
      }
      return;
    }
    if (e.arretPhase === "aucune" && !this.termine) { e.arretManuel = true; e.liberer = false; this.demanderArret(e, "demande du joueur"); }
  }
  // État du voyant : "" (éteint), "clignote" (demandé, la voiture roule), "fixe" (à l'arrêt au stand)
  voyantStand(i = 0) {
    const e = this.etats[i];
    if (!e.arretManuel) return "";
    return e.arretPhase === "arret" ? "fixe" : e.arretPhase === "demande" ? "clignote" : "";
  }
  demanderArret(e, motif) {
    e.arretDemande = true; e.arretMotif = motif; e.arretPhase = "demande";
    e.journal.push({ t: this.t, texte: `Arrêt demandé : ${motif}` });
  }

  // --- pas de simulation ---------------------------------------------------------------------------------------
  avancer(duree) {
    this.acc += duree;
    while (this.acc >= DT && !this.termine) { this.acc -= DT; this.unPas(); }
  }

  unPas() {
    this.t += DT;
    for (const k of ["rafales", "adhesion", "couple"]) this.lents[k].pas(DT);
    this.commissaire?.pas(DT);
    this.meteo.pas(DT);
    this.voitures.forEach((v, i) => {
      const e = this.etats[i];
      const L = this.piste.L;
      this.majMilieu(v);
      // Pilote : capteurs -> consignes à 25 Hz
      e.resteAvantPilote -= DT;
      if (e.resteAvantPilote <= 0) {
        e.resteAvantPilote += PERIODE_PILOTE;
        // Météo vue par le pilote (réglage « Le pilote voit la pluie ») : pellicule d'eau sous la voiture et jusqu'à 150 m devant (flaques, ruissellement)
        const voit = v.P.pluie_pilote !== "non";
        v.eauVue = voit ? Math.max(v.milieu.eau, this.meteo.eauDevant(v.s, 150)) : 0;
        if (e.eauMoy === undefined) e.eauMoy = voit ? v.milieu.eau : 0;
        if (!this.meteo.tun[this.meteo.case(v.s)]) e.eauMoy = (e.eauMoy ?? 0) + ((voit ? v.milieu.eau : 0) - (e.eauMoy ?? 0)) * (1 - Math.exp(-PERIODE_PILOTE / 15));      // (le tunnel, à l'abri, ne compte pas : le pilote connaît la carte)
        this.evaluerRegles(v, e);
        const prud = this.prudenceEffective(v, e);
        e.prudence = prud;
        const S = this.piste.stands;
        const sEntree = S ? S.s_entree : L - 330;
        // l'arrêt n'est possible qu'à partir d'un endroit d'où l'entrée de la voie est encore devant : sinon on attend le tour suivant
        if (this.pit && e.arretPhase === "demande" && v.piste !== this.pit && v.s > L / 2 && v.s < S.ouverture[0][0] - 60 + 0) v.piste = this.pit;
        const possible = !this.pit || v.piste === this.pit || e.arretPhase === "sortie";
        const stands = {
          actif: possible && (e.arretPhase === "demande" || e.arretPhase === "arret" || e.arretPhase === "sortie"),
          distLigne: (L - v.s) % L || L, libere: e.arretPhase === "sortie", arrete: e.arretPhase === "arret",
          rangement: this.pit ? 3.9 : 0, entree: L - sEntree, apres: S ? S.s_sortie - L : 40, vlimite: S ? S.limite / 3.6 : 22.2,
        };
        if (e.arretPhase === "sortie" && v.s < L / 2) stands.distLigne = -v.s;
        const mes = {
          v: v.v, delta: v.delta, ddelta: v.ddelta, accLat: v.accLat, accLong: v.accLong, frein: v.freinReel, t: this.t, gazReel: v.gazReel, rapportGomme: this.rapportGomme(v), masse: CONSTANTES.masse + v.carburant, carburantMarge: this.margeCarburant(v, e), consoTour: e.consoTour, tempPneu: v.tempPneu, s: v.s, L: v.piste.L, tour: e.tourCourant, dt: PERIODE_PILOTE, prudence: prud, tempFrein: v.tempFrein, usurePneu: v.usurePneu, usureFrein: v.usureFrein,
          stands, voisines: mesurerVoisines(v.piste, v, this.commissaire && this.commissaire.visiblePourCapteurs ? [...this.voitures, this.commissaire] : this.voitures),
        };
        // perte de données : le capteur ne répond pas, le pilote garde sa dernière commande
        const perdu = v.P.pert_perte > 0 && e.capteurs && (uniforme(v.bruit) * 100 < v.P.pert_perte);
        if (!perdu) {
          const capt = mesurerBords(v.piste, v, v.P);
          const cmd = decider(capt, mes, v.P, v.E);
          e.commande = cmd; e.capteurs = capt; e.plan = cmd.plan; e.vref = cmd.vref; v.mesure = mes;
        }
        e.perdu = !!perdu;
        v.enArret = stands.actif && (e.arretPhase === "arret");
        e.historique.push({ t: this.t, cmd: e.commande });
      }
      // Retard de transmission : la commande appliquée est celle décidée il y a pert_retard ms
      const retard = (v.P.pert_retard || 0) / 1000;
      if (retard > 0) {
        const h = e.historique;
        while (h.length > 2 && h[1].t <= this.t - retard) h.shift();
        e.commandeAppliquee = h[0].t <= this.t - retard ? h[0].cmd : { volant: 0, gaz: 0, frein: 0 };
        // retard limité à la direction ou aux pédales : l'autre voie reçoit la commande décidée aussitôt
        const cible = v.P.pert_retard_cible;
        if (cible === "direction") e.commandeAppliquee = { ...e.commande, volant: e.commandeAppliquee.volant };
        else if (cible === "pédales") e.commandeAppliquee = { ...e.commandeAppliquee, volant: e.commande.volant };
      } else { e.commandeAppliquee = e.commande; if (e.historique.length > 2) e.historique.splice(0, e.historique.length - 1); }
      const pente = v.piste.pente(v.s);
      const sAvant = v.s;
      v.pas(DT, e.commandeAppliquee, pente);
      this.suivre(v, e, sAvant, DT);
      if (v.carburant <= 0 && !e.panneSeche) { e.panneSeche = true; e.journal.push({ t: this.t, texte: "Panne sèche : plus de carburant, le moteur ne fournit plus de puissance" }); }
      if (e.panneSeche && v.v < 0.5 && !this.termine) { this.termine = true; e.abandon = true; e.journal.push({ t: this.t, texte: `Abandon : voiture arrêtée faute de carburant au tour ${e.tourCourant}` }); }
    });
    this.tTrace += DT;
    if (this.tTrace >= PERIODE_TRACE) {
      this.tTrace -= PERIODE_TRACE;
      this.voitures.forEach((v, i) => {
        const e = this.etats[i];
        this.traces[i].pousser({
          t: this.t, s: v.s, v: v.v, vref: e.vref, gaz: v.gaz, frein: v.frein, volant: e.commande.volant, delta: v.delta, d: v.d,
          accLat: v.accLat, accLong: v.accLong, tempFrein: v.tempFrein, usurePneu: v.usurePneu, gripTotal: v.gripTotal, adhEst: v.E.adh ?? 1, adhReel: GOMMES.moyen.mu * v.gripTotal * v.gripTemp / v.P.mu_sup, retardEst: (v.E.tau ?? 0) * 1000, retardPedEst: (v.E.tauP ?? 0) * 1000,
          tAG: v.tempRoues[0], tAD: v.tempRoues[1], tRG: v.tempRoues[2], tRD: v.tempRoues[3], fzAG: (v.Fzw?.[0] ?? 0) / 1000, fzAD: (v.Fzw?.[1] ?? 0) / 1000, fzRG: (v.Fzw?.[2] ?? 0) / 1000, fzRD: (v.Fzw?.[3] ?? 0) / 1000, tempPneu: v.tempPneu, gripTemp: v.gripTemp, carburant: v.carburant,
          prudence: e.prudence, vent: v.milieu.vent, regime: v.regime, eau: v.milieu.eau, gripEau: v.facteurEau ?? 1, pluie: v.milieu.pluie,
        });
      });
    }
  }

  suivre(v, e, sAvant, dt) {
    const L = this.piste.L;
    let ds = v.s - sAvant;
    if (ds < -L / 2) ds += L; else if (ds > L / 2) ds -= L;
    e.distTour += Math.max(0, ds);
    e.distTotale += Math.max(0, ds);
    e.vmaxTour = Math.max(e.vmaxTour, v.v);
    e.vmax = Math.max(e.vmax, v.v);
    e.tempMax = Math.max(e.tempMax, v.tempFrein);
    // profil de vitesse du tour (un point tous les 10 m)
    const bin = Math.floor(((v.s % L) + L) % L / 10);
    e.profilEnCours[bin] = v.v;
    e.profilD[bin] = v.d;
    // secteurs : tiers de tour
    const tierPrecedent = Math.floor((sAvant % L) / (L / 3)), tier = Math.floor((v.s % L) / (L / 3));
    if (tier !== tierPrecedent && tier > 0 && e.secteurs.length < 2) e.secteurs.push(this.t - e.debutTour);
    // stands : arrêt sur la ligne
    if (e.arretPhase === "demande" && v.v < 0.4 && (L - v.s) % L < 12 && (!this.pit || v.piste === this.pit)) {
      e.arretPhase = "arret"; e.arretChrono = 0; e.tempsDebutArret = this.t;
    }
    if (e.arretPhase === "arret") {
      e.arretChrono += dt;
      if (e.arretChrono >= v.P.arret_duree && (!e.arretManuel || e.liberer)) {
        e.arretManuel = false; e.liberer = false;
        const avant = v.pneu, usure = v.usurePneu;
        const cible = v.P.meteo_arret === "oui" ? this.cibleMeteo(v, e) : v.pneu;
        v.pneu = v.P.meteo_arret !== "oui" ? v.P.pneu_arret : cible !== v.pneu ? cible : GOMMES[v.pneu].humide ? v.pneu : v.P.pneu_arret; v.usurePneu = 0; v.tempPneu = v.P.pneu_temp_depart ?? 80; v.tempRoues = [v.tempPneu, v.tempPneu, v.tempPneu, v.tempPneu];          // pneus neufs sortis des couvertures chauffantes
        e.arrets.push({ tour: e.tourCourant, t: this.t, avant, usure, apres: v.pneu, motif: e.arretMotif });
        e.journal.push({ t: this.t, texte: `Pneus changés : ${avant} (${Math.round(usure * 100)} %) → ${v.pneu}` });
        e.arretPhase = "sortie"; e.arretDemande = false; e.sortieDepuis = this.t;
      }
    }
    if (this.pit) {
      const S = this.piste.stands;
      // temps de transit entre les deux lignes de limitation de vitesse
      if (v.piste === this.pit && e.arretPhase !== "sortie" && sAvant < S.s_entree && v.s >= S.s_entree) e.tEntreeStands = this.t;
      if (e.arretPhase === "sortie" && sAvant < S.s_sortie - L && v.s >= S.s_sortie - L && e.tEntreeStands !== undefined) {
        e.journal.push({ t: this.t, texte: `Voie des stands : ${(this.t - e.tEntreeStands).toFixed(1)} s entre les lignes (limite ${S.limite} km/h, ${Math.round(S.s_sortie - S.s_entree)} m)` });
        e.tEntreeStands = undefined;
      }
      if (e.arretPhase === "sortie" && this.t - e.sortieDepuis > 5 && v.s > S.ouverture[1][1] - L && v.s < L / 2) { e.arretPhase = "aucune"; v.piste = this.piste; }
    } else if (e.arretPhase === "sortie" && this.t - e.sortieDepuis > 20 && v.s > 120 && v.s < L / 2) e.arretPhase = "aucune";
    // passage de la ligne
    if (sAvant > L * 0.9 && v.s < L * 0.1 && ds > 0) this.ligne(v, e);
  }

  ligne(v, e) {
    if (this.suivi) {                                      // tour de suivi : pas de tour chronométré ; la course commence quand la voiture de commissaire s'est effacée
      if (this.commissaire && this.commissaire.suit) return;
      this.suivi = false; this.tCourse = this.t;
      e.debutTour = this.t; e.vmaxTour = 0; e.vmax = 0; e.distTour = 0; e.distTotale = 0; e.tempMax = v.tempFrein; e.secteurs = [];
      e.profilEnCours = []; e.profilD = []; e.carburantDebutTour = v.carburant; e.depart = this.t;
      e.journal.push({ t: this.t, texte: "Départ de la course (voiture de commissaire rentrée aux stands)" });
      return;
    }
    const temps = this.t - e.debutTour;
    const tour = {
      numero: e.tourCourant, temps, vmax: e.vmaxTour, vmoy: e.distTour / temps, pneu: v.pneu, usurePneu: v.usurePneu,
      usureFrein: v.usureFrein, tempFreinMax: e.tempMax, carburant: v.carburant, tempPneu: v.tempPneu, secteurs: [...e.secteurs, temps - e.secteurs.reduce((a, b) => a + b, 0)],
      arret: e.arretPhase !== "aucune", contacts: v.contacts, depart: e.tourCourant === 1, prudence: e.prudence, remises: v.remises,
    };
    this.tours.push(tour);
    if (!e.meilleur || (temps < e.meilleur.temps && !tour.arret)) { e.meilleur = tour; e.profilMeilleur = e.profilEnCours.slice(); }
    e.profil = e.profilEnCours;
    e.profilDDernier = e.profilD; e.profilD = [];
    e.profilEnCours = [];
    e.tourCourant++;
    e.consoTour = (e.carburantDebutTour ?? v.carburantDepart) - v.carburant; e.carburantDebutTour = v.carburant;
    e.debutTour = this.t; e.vmaxTour = 0; e.distTour = 0; e.tempMax = v.tempFrein; e.secteurs = [];
    if (tour.numero >= this.nbTours) { this.termine = true; e.arrivee = this.t; }
  }

  // Résumé pour l'affichage
  resume(i = 0) {
    const v = this.voitures[i], e = this.etats[i];
    const T = this.tours;
    const fini = T.filter((x) => !x.depart || true);
    const meilleur = e.meilleur;
    return {
      meteo: { intensite: this.meteo.I, eau: v.milieu.eau, facteur: v.facteurEau ?? 1 },
      t: this.t, suivi: this.suivi, tCourse: this.tCourse, termine: this.termine, tourCourant: Math.min(e.tourCourant, this.nbTours), nbTours: this.nbTours,
      tempsTour: this.t - e.debutTour, vmax: e.vmax, vmoy: this.t > this.tCourse ? e.distTotale / (this.t - this.tCourse) : 0, distTotale: e.distTotale,
      usurePneu: v.usurePneu, usureFrein: v.usureFrein, tempFrein: v.tempFrein, tempPneu: v.tempPneu, carburant: v.carburant, pneu: v.pneu, contacts: v.contacts, remises: v.remises,
      tours: fini, meilleur, arrets: e.arrets, journal: e.journal, arretPhase: e.arretPhase, prudence: e.prudence,
    };
  }
}
