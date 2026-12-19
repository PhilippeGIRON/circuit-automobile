// Étalonnage : compare le modèle à quelques repères de la F1 réelle et mesure ce que le pilote fait de la voiture.
// Usage : node essais/etalonnage.mjs [cle=valeur ...]     (les clés modifient les réglages du pilote et de la course)
//
// 1. « Tour théorique » : le meilleur tour que la voiture permet physiquement (adhérence, appui, puissance, freins), sans pilote :
//    trajectoire de courbure minimale à l'intérieur de la piste, puis vitesse limite en chaque point (virage), passes avant (accélération)
//    et arrière (freinage) sur le cercle d'adhérence. C'est une borne : un pilote réel s'en approche à 1 ou 2 % près.
// 2. Tour du pilote automatique avec les réglages par défaut (3e tour de 3 : pneus et carburant établis).
// 3. Comparaison avec les repères réels (voir la section « Étalonnage » du README pour leur origine et leur fiabilité).
import { readFileSync } from "node:fs";
import { Piste } from "../static/js/piste.js";
import { Course, parametresParDefaut, CONSTANTES as C, GOMMES } from "../static/js/moteur.js";

const lire = (f) => JSON.parse(readFileSync(new URL("../static/" + f, import.meta.url), "utf-8"));
const piste = new Piste(lire("circuit.json"));
const schema = lire("parametres.json");
const P = parametresParDefaut(schema);
for (const a of process.argv.slice(2)) { const [k, v] = a.split("="); P[k] = isNaN(v) ? v : Number(v); }
const G = 9.81;

// ---------------------------------------------------------------------------------------------------- tour théorique
function trajectoireMinimale(ds, marge = 1.6) {
  const N = Math.floor(piste.L / ds);
  const cx = [], cy = [], nx = [], ny = [], lim = [], d = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const p = piste.point(i * ds);
    cx.push(p.x); cy.push(p.y); nx.push(Math.cos(p.cap)); ny.push(-Math.sin(p.cap));
    lim.push(Math.max(0, p.larg / 2 - marge));
  }
  const px = (i, k) => cx[(i + k + N) % N] + d[(i + k + N) % N] * nx[(i + k + N) % N];
  const py = (i, k) => cy[(i + k + N) % N] + d[(i + k + N) % N] * ny[(i + k + N) % N];
  const lap = (j) => [px(j, -1) - 2 * px(j, 0) + px(j, 1), py(j, -1) - 2 * py(j, 0) + py(j, 1)];
  // minimise la somme des carrés de la dérivée seconde du tracé (≈ courbure²), écart borné : Gauss-Seidel projeté
  for (let it = 0; it < 4000; it++) for (let i = 0; i < N; i++) {
    const A = lap((i - 1 + N) % N), B = lap(i), Cc = lap((i + 1) % N);
    const g = nx[i] * (A[0] - 2 * B[0] + Cc[0]) + ny[i] * (A[1] - 2 * B[1] + Cc[1]);
    d[i] = Math.max(-lim[i], Math.min(lim[i], d[i] - 0.1 * g));
  }
  const X = [], Y = [];
  for (let i = 0; i < N; i++) { X.push(cx[i] + d[i] * nx[i]); Y.push(cy[i] + d[i] * ny[i]); }
  const kap = [], dsr = [];
  for (let i = 0; i < N; i++) {
    const a = (i - 1 + N) % N, b = (i + 1) % N;
    const ax = X[i] - X[a], ay = Y[i] - Y[a], bx = X[b] - X[i], by = Y[b] - Y[i];
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by), lc = Math.hypot(X[b] - X[a], Y[b] - Y[a]);
    kap.push(2 * Math.abs(ax * by - ay * bx) / (la * lb * lc));
    dsr.push(lb);
  }
  return { N, kap, dsr };
}

function tourTheorique(ligne, mu, masse) {
  const { N, kap, dsr } = ligne;
  const kA = 0.5 * C.rho * C.ClA / masse, kD = 0.5 * C.rho * C.CdA / masse, roul = C.roulement * G, Pw = C.puissance * C.rendement;
  const aLat = (v) => mu * (G + kA * v * v);
  const v = new Float64Array(N);
  for (let i = 0; i < N; i++) { let x = 90; for (let k = 0; k < 20; k++) x = Math.sqrt(aLat(x) / Math.max(kap[i], 1e-6)); v[i] = Math.min(x, 100); }
  for (let it = 0; it < 3; it++) {
    for (let i = 0; i < N; i++) {                                    // accélération (traction : 85 % du cercle d'adhérence restant)
      const j = (i + 1) % N, vi = v[i], al = vi * vi * kap[i], cap = aLat(vi);
      const ax = 0.85 * Math.sqrt(Math.max(0, cap * cap - al * al));
      const a = Math.min(Math.min(Pw / Math.max(vi, 5), C.forceMoteurMax) / masse, ax) - kD * vi * vi - roul;
      v[j] = Math.min(v[j], Math.sqrt(Math.max(0, vi * vi + 2 * a * dsr[i])));
    }
    for (let i = N - 1; i >= 0; i--) {                               // freinage (limité par le matériel et le cercle d'adhérence)
      const j = (i + 1) % N, vj = v[j], al = vj * vj * kap[j], cap = aLat(vj);
      const ax = Math.sqrt(Math.max(0, cap * cap - al * al));
      const a = Math.min(C.freinMax / masse, ax) + kD * vj * vj + roul;
      v[i] = Math.min(v[i], Math.sqrt(vj * vj + 2 * a * dsr[i]));
    }
  }
  let t = 0, L = 0, vmax = 0, freinMax = 0;
  for (let i = 0; i < N; i++) {
    t += dsr[i] / v[i]; L += dsr[i]; vmax = Math.max(vmax, v[i]);
    const j = (i + 1) % N; freinMax = Math.max(freinMax, (v[i] * v[i] - v[j] * v[j]) / (2 * dsr[i]) / G);
  }
  return { t, vmoy: L / t * 3.6, vmax: vmax * 3.6, L, freinMax };
}

const ligne = trajectoireMinimale(2);
const masse = C.masse + 30;                                          // à vide + un peu de carburant
const th = {};
for (const g of ["tendre", "moyen", "dur"]) th[g] = tourTheorique(ligne, GOMMES[g].mu, masse);

// ---------------------------------------------------------------------------------------------------- tour du pilote
P.tours = 3;
const c = new Course(piste, P, schema);
let vmax = 0, aLat = 0, aFr = 0, vmin = 1e9, t3 = 0;
while (!c.termine && c.t < 400) {
  c.avancer(0.01 * 1.0000001);
  const v = c.voitures[0];
  if (c.tours.length === 2) {
    vmax = Math.max(vmax, v.v * 3.6); aLat = Math.max(aLat, Math.abs(v.accLat) / G); aFr = Math.max(aFr, -v.accLong / G);
    if (v.s > 100 && v.s < 3000) vmin = Math.min(vmin, v.v * 3.6);
  }
}
const tp = c.tours[2];
const resume = c.resume();

// ---------------------------------------------------------------------------------------------------- rapport
const f = (x, n = 0) => x.toFixed(n);
console.log(`Circuit : ${f(piste.L)} m (réel : 3 337 m) ; trajectoire de courbure minimale : ${f(th.moyen.L)} m\n`);
console.log("Tour théorique de la voiture (limite physique, sans pilote)");
for (const g of ["tendre", "moyen", "dur"]) console.log(`  pneu ${g.padEnd(6)} (μ ${GOMMES[g].mu}) : ${f(th[g].t, 1)} s   moyenne ${f(th[g].vmoy)} km/h   pointe ${f(th[g].vmax)} km/h   freinage max ${f(th[g].freinMax, 1)} g`);
console.log(`  écart entre gommes voisines : ${f(th.moyen.t - th.tendre.t, 1)} s et ${f(th.dur.t - th.moyen.t, 1)} s par tour\n`);
console.log("Pilote automatique (réglages actuels, pneu " + P.pneu_depart + ", 3e tour)");
console.log(`  temps ${f(tp.temps, 1)} s   moyenne ${f(piste.L / tp.temps * 3.6)} km/h   pointe ${f(vmax)} km/h   vitesse mini ${f(vmin)} km/h   g latéral max ${f(aLat, 1)}   freinage max ${f(aFr, 1)} g   contacts ${resume.contacts}`);
console.log(`  le pilote fait ${f(tp.temps / th[P.pneu_depart].t * 100)} % du tour théorique de sa gomme\n`);

const vPole = 3337 / 69.954 * 3.6;
const lignes = [
  ["Moyenne d'un tour lancé (voiture, tendre)", `${f(th.tendre.vmoy)} km/h`, `${f(vPole)} km/h (pole 2025 : 1 min 09,954 s sur 3 337 m)`, "sourcée", th.tendre.vmoy / vPole - 1],
  ["Vitesse de pointe (voiture)", `${f(th.tendre.vmax)} km/h`, "≈ 290 km/h", "ordre de grandeur", th.tendre.vmax / 290 - 1],
  ["Masse à vide", `${C.masse} kg`, "800 kg (minimum réglementaire 2025)", "réglementaire", C.masse / 800 - 1],
  ["Écart entre gommes voisines", `${f(th.moyen.t - th.tendre.t, 1)} s/tour`, "≈ 0,5 à 0,8 s/tour", "ordre de grandeur", null],
  ["Freinage maximal (voiture)", `${f(th.tendre.freinMax, 1)} g`, "5 à 6 g", "ordre de grandeur", null],
];
console.log("Comparaison avec la réalité");
for (const [n, m, r, s, e] of lignes) console.log(`  ${n.padEnd(44)} modèle ${m.padEnd(14)} réel ${r}   [${s}${e === null ? "" : ", écart " + (e >= 0 ? "+" : "") + f(e * 100, 1) + " %"}]`);
