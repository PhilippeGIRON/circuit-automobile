// Tracé de courbes sur un <canvas> (réponses indicielles, diagrammes de Bode, oscilloscopes) : axes gradués, grille, légende.
// Couleurs et polices reprises de la page (clair ou sombre).

const css = (nom) => getComputedStyle(document.body).getPropertyValue(nom).trim() || "#888";

export const COULEURS = { bleu: "#2f6fdf", orange: "#e8a30c", vert: "#2b9a4a", rouge: "#d8232a", violet: "#8a4fd6", gris: "#8a93a3" };

// Graduations « rondes » entre min et max
function graduations(min, max, n = 5) {
  const etendue = max - min || 1;
  const brut = etendue / n;
  const p = Math.pow(10, Math.floor(Math.log10(brut)));
  const f = brut / p;
  const pas = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
  const liste = [];
  for (let v = Math.ceil(min / pas - 1e-9) * pas; v <= max + pas * 1e-9; v += pas) liste.push(Math.abs(v) < pas * 1e-9 ? 0 : v);
  return { liste, pas };
}
const formater = (v, pas) => {
  const d = pas >= 1 ? 0 : Math.min(3, Math.ceil(-Math.log10(pas) - 1e-9));
  return v.toFixed(d).replace(".", ",");
};

// Ajuste la résolution du canvas à son affichage (écrans à haute densité)
export function preparer(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(200, Math.round(canvas.clientWidth)), h = Math.max(120, Math.round(canvas.clientHeight));
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const g = canvas.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w, h };
}

// spec : {
//   series: [{ x: [], y: [], couleur, libelle, tirets: bool, epaisseur, marques: bool, escalier: bool }],
//   xmin, xmax, ymin, ymax (automatiques si absents), xlabel, ylabel, logx: bool,
//   bandes: [{ x0, x1, couleur, libelle }], lignesY: [{ y, libelle, couleur, tirets }], lignesX: [{ x, libelle, couleur, tirets }],
//   points: [{ x, y, libelle, couleur }], vide: "message si aucune donnée"
// }
export function tracer(canvas, spec) {
  const { g, w, h } = preparer(canvas);
  g.clearRect(0, 0, w, h);
  const fond = css("--surface"), texte = css("--texte-2"), grille = css("--bord");
  g.fillStyle = fond; g.fillRect(0, 0, w, h);
  g.font = "11px system-ui, sans-serif";

  const series = (spec.series || []).filter((s) => s.x && s.x.length);
  const toutX = series.flatMap((s) => s.x).concat((spec.lignesX || []).map((l) => l.x));
  const toutY = series.flatMap((s) => s.y).concat((spec.lignesY || []).map((l) => l.y)).filter((v) => isFinite(v));
  if (!toutX.length || !toutY.length) {
    g.fillStyle = texte; g.textAlign = "center"; g.fillText(spec.vide || "En attente de données…", w / 2, h / 2); g.textAlign = "left";
    return;
  }
  const logx = !!spec.logx;
  const fx = logx ? Math.log10 : (v) => v;
  let xmin = spec.xmin ?? Math.min(...toutX), xmax = spec.xmax ?? Math.max(...toutX);
  let ymin = spec.ymin ?? Math.min(...toutY), ymax = spec.ymax ?? Math.max(...toutY);
  if (spec.ymin === undefined && spec.ymax === undefined) { const m = (ymax - ymin) * 0.08 || 1; ymin -= m; ymax += m; }
  if (ymax === ymin) { ymax += 1; ymin -= 1; }
  if (xmax === xmin) xmax = xmin + 1;

  const marge = { g: 46, d: 10, h: 10, b: spec.xlabel ? 30 : 20 };
  const X = (v) => marge.g + ((fx(v) - fx(xmin)) / (fx(xmax) - fx(xmin))) * (w - marge.g - marge.d);
  const Y = (v) => h - marge.b - ((v - ymin) / (ymax - ymin)) * (h - marge.b - marge.h);

  // bandes (virages, zones)
  for (const b of spec.bandes || []) {
    g.fillStyle = b.couleur || "rgba(128,128,128,.14)";
    const x0 = Math.max(marge.g, X(b.x0)), x1 = Math.min(w - marge.d, X(b.x1));
    if (x1 > x0) g.fillRect(x0, marge.h, Math.max(1, x1 - x0), h - marge.b - marge.h);
  }
  // grille et graduations
  g.strokeStyle = grille; g.fillStyle = texte; g.lineWidth = 1;
  const gy = graduations(ymin, ymax, Math.max(3, Math.floor((h - 40) / 38)));
  g.textAlign = "right";
  for (const v of gy.liste) {
    const y = Math.round(Y(v)) + 0.5;
    g.beginPath(); g.moveTo(marge.g, y); g.lineTo(w - marge.d, y); g.stroke();
    g.fillText(formater(v, gy.pas), marge.g - 5, y + 4);
  }
  g.textAlign = "center";
  if (logx) {
    for (let e = Math.ceil(Math.log10(xmin)); e <= Math.floor(Math.log10(xmax)); e++) {
      const x = Math.round(X(Math.pow(10, e))) + 0.5;
      g.beginPath(); g.moveTo(x, marge.h); g.lineTo(x, h - marge.b); g.stroke();
      g.fillText(String(Math.pow(10, e)).replace(".", ","), x, h - marge.b + 14);
    }
  } else {
    const gx = graduations(xmin, xmax, Math.max(3, Math.floor((w - 60) / 70)));
    for (const v of gx.liste) {
      const x = Math.round(X(v)) + 0.5;
      g.beginPath(); g.moveTo(x, marge.h); g.lineTo(x, h - marge.b); g.stroke();
      g.fillText(formater(v, gx.pas), x, h - marge.b + 14);
    }
  }
  g.strokeStyle = texte;
  g.beginPath(); g.moveTo(marge.g + 0.5, marge.h); g.lineTo(marge.g + 0.5, h - marge.b + 0.5); g.lineTo(w - marge.d, h - marge.b + 0.5); g.stroke();
  if (spec.xlabel) { g.fillStyle = texte; g.textAlign = "right"; g.fillText(spec.xlabel, w - marge.d, h - 4); }
  if (spec.ylabel) { g.fillStyle = texte; g.textAlign = "left"; g.fillText(spec.ylabel, 4, 12); }

  g.save();
  g.beginPath(); g.rect(marge.g, marge.h - 2, w - marge.g - marge.d, h - marge.b - marge.h + 4); g.clip();
  // lignes de référence
  for (const l of spec.lignesY || []) {
    g.strokeStyle = l.couleur || texte; g.setLineDash(l.tirets === false ? [] : [5, 4]); g.lineWidth = 1;
    const y = Y(l.y); g.beginPath(); g.moveTo(marge.g, y); g.lineTo(w - marge.d, y); g.stroke();
    if (l.libelle) { g.fillStyle = l.couleur || texte; g.textAlign = "right"; g.fillText(l.libelle, w - marge.d - 4, y - 4); }
  }
  for (const l of spec.lignesX || []) {
    g.strokeStyle = l.couleur || texte; g.setLineDash(l.tirets === false ? [] : [5, 4]); g.lineWidth = 1;
    const x = X(l.x); g.beginPath(); g.moveTo(x, marge.h); g.lineTo(x, h - marge.b); g.stroke();
    if (l.libelle) { g.fillStyle = l.couleur || texte; g.textAlign = "left"; g.fillText(l.libelle, x + 4, marge.h + 24); }
  }
  g.setLineDash([]);
  // courbes
  for (const s of series) {
    g.strokeStyle = s.couleur || COULEURS.bleu; g.lineWidth = s.epaisseur || 2; g.lineJoin = "round";
    g.setLineDash(s.tirets ? [6, 4] : []);
    g.beginPath();
    let debut = true, yPrec = 0;
    for (let i = 0; i < s.x.length; i++) {
      if (!isFinite(s.y[i]) || (logx && s.x[i] <= 0)) { debut = true; continue; }
      const x = X(s.x[i]), y = Y(s.y[i]);
      if (debut) g.moveTo(x, y);
      else { if (s.escalier) g.lineTo(x, yPrec); g.lineTo(x, y); }
      yPrec = y; debut = false;
    }
    g.stroke();
    if (s.marques) {
      g.fillStyle = s.couleur || COULEURS.bleu;
      for (let i = 0; i < s.x.length; i++) if (isFinite(s.y[i])) { g.beginPath(); g.arc(X(s.x[i]), Y(s.y[i]), 3.5, 0, 7); g.fill(); }
    }
  }
  g.setLineDash([]);
  for (const p of spec.points || []) {
    g.fillStyle = p.couleur || COULEURS.rouge; g.beginPath(); g.arc(X(p.x), Y(p.y), 4.5, 0, 7); g.fill();
    if (p.libelle) { g.textAlign = "left"; g.fillText(p.libelle, X(p.x) + 8, Y(p.y) - 6); }
  }
  g.restore();

  // légende (en haut à gauche, dans le cadre)
  let lx = marge.g + 8, ly = marge.h + 12;
  g.textAlign = "left";
  for (const s of series) {
    if (!s.libelle) continue;
    const largeur = g.measureText(s.libelle).width + 30;
    if (lx + largeur > w - marge.d) { lx = marge.g + 8; ly += 15; }
    g.strokeStyle = s.couleur || COULEURS.bleu; g.lineWidth = 2.5; g.setLineDash(s.tirets ? [4, 3] : []);
    g.beginPath(); g.moveTo(lx, ly - 4); g.lineTo(lx + 18, ly - 4); g.stroke(); g.setLineDash([]);
    g.fillStyle = css("--texte"); g.fillText(s.libelle, lx + 23, ly);
    lx += largeur + 8;
  }
}

// Oscilloscope : les `duree` dernières secondes de signaux enregistrés (course.traces[i]).
// courbes : [{ cle, libelle, couleur, k (facteur d'échelle), tirets }]
export function oscillo(canvas, trace, { duree = 20, courbes, ymin, ymax, ylabel, lignesY, bandes }) {
  const series = courbes.map((c) => {
    const { t, y } = trace.serie(c.cle, duree);
    const t1 = t.length ? t[t.length - 1] : 0;
    return { x: t.map((v) => v - t1), y: y.map((v) => v * (c.k ?? 1)), couleur: c.couleur, libelle: c.libelle, tirets: c.tirets, epaisseur: c.epaisseur };
  });
  tracer(canvas, { series, xmin: -duree, xmax: 0, ymin, ymax, ylabel, xlabel: "temps (s)", lignesY, bandes, vide: "La simulation vient de démarrer…" });
}
