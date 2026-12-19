// Page de l'application : réglages de la voiture, boucle de simulation, affichage des résultats.
import { chargerPiste } from "./piste.js";
import { chargerEnvironnement } from "./environnement.js";
import { Son } from "./son.js";
import { Course, GOMMES } from "./moteur.js";
import { Vue3D } from "./vue3d.js";
import * as reglages from "./reglages.js";
import * as pages from "./pages.js";

const $ = (id) => document.getElementById(id);
const fmtTemps = (t) => {
  if (t === null || t === undefined || !isFinite(t)) return "—";
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
};
const fmtTour = (t) => (t === null || t === undefined ? "—" : `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, "0")}`);
const kmh = (v) => Math.round(v * 3.6);
const NOM_GOMME = { tendre: "Tendre", moyen: "Moyen", dur: "Dur", inter: "Intermédiaire", pluie: "Pluie" };

let piste, schema, course, fantome = null, vue, enregistres = null;     // enregistres : { course: {...}, voitures: { "1": {...} } }
const valeursEnregistrees = () => reglages.valeursDe("1");
const confirmerSaisies = () => reglages.confirmerSaisies();
let pageActive = "course";
let enPause = false, modeVue = "cockpit";

// ----------------------------------------------------------------------------------------------------------------
// Onglets et flèches « haut de page » du panneau
// ----------------------------------------------------------------------------------------------------------------
for (const b of document.querySelectorAll(".onglets button")) {
  b.addEventListener("click", () => {
    for (const x of document.querySelectorAll(".onglets button")) x.setAttribute("aria-selected", String(x === b));
    for (const s of document.querySelectorAll(".onglet")) s.hidden = s.id !== `onglet-${b.dataset.onglet}`;
    $("panneau").scrollTop = 0;
    majFleches();
  });
}
// Navigation entre les pages (Course + pages d'étude) : l'adresse (#direction…) garde la page, le bouton « précédent » fonctionne
const zonePages = $("defile-pages");
function afficherPage(id) {
  if (!pages.PAGES.some((p) => p.id === id)) id = "course";
  pageActive = id;
  const course_ = id === "course";
  document.querySelector("main.plan").hidden = !course_;
  $("cadre-pages").hidden = course_;
  for (const s of document.querySelectorAll(".page-etude")) s.hidden = s.id !== `page-${id}`;
  for (const b of document.querySelectorAll("#pages-nav button")) b.setAttribute("aria-selected", String(b.dataset.page === id));
  document.title = `Circuit automobile — ${pages.PAGES.find((p) => p.id === id).titre}`;
  if (typeof majBarreVoiture === "function" && course) majBarreVoiture();
  if (course_) { vue?.redimensionner(); majFleches(); }
  else { zonePages.scrollTop = 0; pages.activer(id); majFlechesPages(); }
}
window.addEventListener("hashchange", () => afficherPage(location.hash.slice(1)));

// Voiture dont les pages montrent les réglages (et les oscilloscopes) : la voiture 1, ou le fantôme s'il existe
const coursePage = () => (reglages.voitureActive() === "2" && fantome ? fantome : course);
function majBarreVoiture() {
  for (const b of document.querySelectorAll("#barre-voiture [data-voiture]")) b.setAttribute("aria-pressed", String(b.dataset.voiture === reglages.voitureActive()));
  const actif = reglages.valeursDe("1").fantome === "oui";
  const deux = reglages.voitureActive() === "2";
  $("note-fantome").hidden = !(deux && !actif);
  $("b-copier").textContent = deux ? "Copier les réglages de la voiture 1" : "Copier les réglages du fantôme";
  $("barre-voiture").hidden = pageActive === "course";
}
for (const b of document.querySelectorAll("#barre-voiture [data-voiture]")) {
  b.addEventListener("click", async () => {
    if (b.dataset.voiture === reglages.voitureActive()) return;
    if (!(await confirmerSaisies())) return;
    reglages.choisirVoiture(b.dataset.voiture);
    majBarreVoiture();
    pages.actualiser();
  });
}
$("b-copier").addEventListener("click", () => reglages.copierDeLAutre());
reglages.surChangementVoiture(majBarreVoiture);

// Applique les réglages enregistrés aux deux voitures ; crée ou supprime le fantôme selon le réglage « Voiture fantôme »
function appliquerReglages() {
  if (!course) return;
  course.changerParametres(reglages.valeursDe("1"));
  const veut = reglages.valeursDe("1").fantome === "oui";
  if (veut && !fantome) fantome = new Course(piste, reglages.valeursDe("2"), schema);          // rattrape le temps de la course en cours dans la boucle
  else if (!veut && fantome) { fantome = null; vue?.fixerFantome(null); }
  if (fantome) fantome.changerParametres(reglages.valeursDe("2"));
  document.body.classList.toggle("avec-fantome", !!fantome);
  majBarreVoiture();
}

// Flèches « haut de page » des pages d'étude (zone qui défile)
const flechesPages = document.querySelectorAll("#cadre-pages .haut-de-page");
function majFlechesPages() {
  const titre = zonePages.querySelector(".page-etude:not([hidden]) .entete");
  const sorti = titre ? zonePages.scrollTop > titre.offsetHeight : false;
  flechesPages.forEach((f) => { f.hidden = !sorti; });
}
zonePages.addEventListener("scroll", majFlechesPages, { passive: true });
window.addEventListener("resize", majFlechesPages);
flechesPages.forEach((f) => f.addEventListener("click", (e) => { e.preventDefault(); zonePages.scrollTo({ top: 0, behavior: "smooth" }); }));

const panneau = $("panneau");
const fleches = document.querySelectorAll(".haut-de-page");
function majFleches() {
  // le haut de la page (la barre d'onglets, son premier élément) est « sorti » dès que le panneau a défilé de plus de sa hauteur
  const haut = panneau.querySelector(".onglets");
  const sorti = panneau.scrollTop > haut.offsetHeight;
  fleches.forEach((f) => { f.hidden = !sorti; });
}
panneau.addEventListener("scroll", majFleches, { passive: true });
window.addEventListener("resize", majFleches);
fleches.forEach((f) => f.addEventListener("click", (e) => { e.preventDefault(); panneau.scrollTo({ top: 0, behavior: "smooth" }); }));

// ----------------------------------------------------------------------------------------------------------------
// Affichage : HUD, résultats, graphiques
// ----------------------------------------------------------------------------------------------------------------
const tuilesDef = [
  ["tour", "Tour"], ["temps", "Temps du tour"], ["meilleur", "Meilleur tour"], ["dernier", "Dernier tour"],
  ["vmax", "Vitesse maximale"], ["vmoy", "Vitesse moyenne"], ["pneus", "Usure des pneus"], ["freins", "Usure des freins"],
  ["tfrein", "Température des freins"], ["incidents", "Contacts avec les murs"],
];
function construireTuiles() {
  $("tuiles").innerHTML = tuilesDef.map(([k, t]) => `<div class="tuile" id="t-${k}"><span>${t}</span><b>—</b><small></small></div>`).join("");
}
function tuile(k, valeur, detail = "", usure = null) {
  const el = $(`t-${k}`);
  el.querySelector("b").textContent = valeur;
  el.querySelector("small").textContent = detail;
  let barre = el.querySelector(".barre-usure");
  if (usure !== null) {
    if (!barre) { barre = document.createElement("div"); barre.className = "barre-usure"; barre.innerHTML = "<i></i>"; el.appendChild(barre); }
    const i = barre.firstElementChild;
    i.style.width = `${Math.min(100, usure * 100)}%`;
    i.style.background = usure > 0.8 ? "var(--danger)" : usure > 0.55 ? "var(--attention)" : "var(--ok)";
  }
}

let dernierNbTours = -1, dernierNbJournal = -1, dernierAffichageLourd = 0;
// Distance (m, le long de la piste) à la voiture de commissaire quand elle est devant
function ecartCommissaire(v) {
  const sc = course.commissaire, L = piste.L;
  if (!sc) return 0;
  let d = sc.s - v.s;
  if (d < -L / 2) d += L; else if (d > L / 2) d -= L;
  return Math.max(0, d);
}
function afficher(r, v, e) {
  $("h-vitesse").textContent = kmh(v.v);
  $("h-rapport").textContent = v.rapport;
  $("h-regime").style.width = `${Math.max(0, Math.min(100, (v.regime - 6000) / 65))}%`;
  $("p-gaz").style.height = `${v.gaz * 62}px`;
  $("p-frein").style.height = `${v.frein * 62}px`;
  $("h-volant").setAttribute("transform", `rotate(${(v.delta * 10 * 180 / Math.PI).toFixed(1)})`);
  const mt = $("h-meteo"), plu = r.meteo.intensite > 0.05 || r.meteo.eau > 0.02;
  mt.hidden = !plu;
  if (plu) mt.textContent = `${r.meteo.intensite > 0.05 ? `Pluie ${r.meteo.intensite.toFixed(0)} mm/h · ` : "Piste humide · "}eau ${r.meteo.eau.toFixed(1).replace(".", ",")} mm · adhérence ×${r.meteo.facteur.toFixed(2).replace(".", ",")}`;
  $("h-tour").textContent = r.suivi ? "Tour de suivi" : `Tour ${r.tourCourant} / ${r.nbTours}`;
  $("h-temps").textContent = fmtTemps(r.tempsTour);
  const dernier = r.tours[r.tours.length - 1];
  $("h-meilleur").textContent = fmtTour(r.meilleur?.temps);
  $("h-dernier").textContent = dernier ? fmtTour(dernier.temps) : "—";
  $("h-pneus").innerHTML =
    `<span><i class="pastille" style="background:${GOMMES[v.pneu].couleur}"></i>${NOM_GOMME[v.pneu]} · usure ${Math.round(v.usurePneu * 100)} %</span>` +
    `<span>Freins ${Math.round(v.tempFrein)} °C · usure ${(v.usureFrein * 100).toFixed(1)} %</span>`;
  const a = $("annonce");
  let msg = "";
  if (r.suivi) msg = course.commissaire?.suit ? `Tour de suivi : la voiture de commissaire ouvre la route<br><small>${Math.round(ecartCommissaire(v))} m devant</small>` : "Voiture de commissaire aux stands : la course démarre à la ligne";
  else if (r.termine) msg = `Course terminée<br><small>${r.tours.length} tours en ${fmtTemps(r.t)}</small>`;
  else if (e.arretPhase === "arret" && e.arretManuel) msg = e.arretChrono < v.P.arret_duree ? `Changement de pneus… ${(v.P.arret_duree - e.arretChrono).toFixed(1)} s` : "Au stand : appuyez sur « Arrêt au stand » pour repartir";
  else if (e.arretPhase === "arret") msg = `Changement de pneus… ${(v.P.arret_duree - e.arretChrono).toFixed(1)} s`;
  a.hidden = !msg; if (msg) a.innerHTML = msg;
}

function afficherResultats(r, v, e) {
  tuile("tour", r.suivi ? "suivi" : `${r.tourCourant} / ${r.nbTours}`, r.termine ? "terminée" : r.suivi ? "derrière la voiture de commissaire" : fmtTemps(r.tempsTour));
  tuile("temps", fmtTemps(r.tempsTour), `${fmtTemps(r.t)} depuis le départ`);
  tuile("meilleur", fmtTour(r.meilleur?.temps), r.meilleur ? `tour ${r.meilleur.numero}` : "");
  const dernier = r.tours[r.tours.length - 1];
  tuile("dernier", dernier ? fmtTour(dernier.temps) : "—", dernier ? `tour ${dernier.numero}` : "");
  tuile("vmax", `${kmh(r.vmax)} km/h`, "depuis le départ");
  tuile("vmoy", `${kmh(r.vmoy)} km/h`, `${(r.distTotale / 1000).toFixed(1)} km parcourus`);
  tuile("pneus", `${Math.round(r.usurePneu * 100)} %`, NOM_GOMME[r.pneu], r.usurePneu);
  tuile("freins", `${(r.usureFrein * 100).toFixed(1)} %`, "usure des disques", r.usureFrein);
  tuile("tfrein", `${Math.round(r.tempFrein)} °C`, "");
  tuile("incidents", String(r.contacts), r.remises ? `${r.remises} remise(s) en piste` : "");
  if (r.tours.length !== dernierNbTours) {
    dernierNbTours = r.tours.length;
    const meilleur = r.meilleur?.numero;
    $("tours").tBodies[0].innerHTML = r.tours.slice().reverse().map((t) => {
      const cl = [t.numero === meilleur ? "meilleur" : "", t.arret ? "arret" : ""].join(" ");
      return `<tr class="${cl}"><td>${t.numero}${t.arret ? " (arrêt)" : t.depart ? " (départ)" : ""}</td><td>${fmtTour(t.temps)}</td>` +
        t.secteurs.map((s) => `<td>${s.toFixed(1)}</td>`).join("") +
        `<td>${kmh(t.vmax)}</td><td>${kmh(t.vmoy)}</td><td>${NOM_GOMME[t.pneu]}</td><td>${Math.round(t.usurePneu * 100)} %</td><td>${(t.usureFrein * 100).toFixed(1)} %</td></tr>`;
    }).join("");
  }
  if (r.journal.length !== dernierNbJournal) {
    dernierNbJournal = r.journal.length;
    $("journal").innerHTML = r.journal.length
      ? r.journal.slice().reverse().map((j) => `<li><time>${fmtTemps(j.t)}</time>${j.texte}</li>`).join("")
      : '<li class="vide">Rien pour l\'instant.</li>';
  }
}

// --- Voiture fantôme : écart en direct et comparaison des tours ---
function afficherFantome(r, v) {
  const bloc = $("bloc-fantome"), chip = $("h-fantome");
  bloc.hidden = !fantome; chip.hidden = !fantome;
  $("leg-fantome").hidden = !fantome; $("leg-fantome-t").hidden = !fantome;
  if (!fantome) return;
  const L = piste.L, vf = fantome.voitures[0], rf = fantome.resume();
  // distance parcourue depuis le départ : tours entiers + abscisse (le départ est à 5 m après la ligne)
  const dist = (c, w) => (c.etats[0].tourCourant - 1) * L + w.s;
  const ecart = dist(fantome, vf) - dist(course, v);                      // > 0 : le fantôme est devant
  const sec = Math.abs(ecart) / Math.max(v.v, 10);
  chip.innerHTML = `<i class="pastille bleue"></i>Fantôme : ${Math.abs(ecart) < 1 ? "à hauteur" : `${Math.round(Math.abs(ecart))} m ${ecart > 0 ? "devant" : "derrière"} · ${sec.toFixed(1)} s`}`;
  const n = Math.max(r.tours.length, rf.tours.length);
  const cles = `${r.tours.length}/${rf.tours.length}/${rf.termine}`;
  if (cles !== dernierFantome) {
    dernierFantome = cles;
    let lignes = "";
    for (let k = n - 1; k >= 0; k--) {
      const a = r.tours[k], b = rf.tours[k];
      const d = a && b ? b.temps - a.temps : null;
      lignes += `<tr><td>${k + 1}</td><td>${a ? fmtTour(a.temps) : "—"}</td><td>${b ? fmtTour(b.temps) : "—"}</td><td class="${d === null ? "" : d < 0 ? "gain" : "perte"}">${d === null ? "—" : (d > 0 ? "+" : "−") + Math.abs(d).toFixed(2) + " s"}</td></tr>`;
    }
    $("tours-fantome").tBodies[0].innerHTML = lignes || '<tr><td colspan="4" class="vide">Aucun tour terminé.</td></tr>';
    const m1 = r.meilleur?.temps, m2 = rf.meilleur?.temps;
    $("resume-fantome").textContent = m1 && m2 ? `Meilleur tour : voiture 1 ${fmtTour(m1)}, fantôme ${fmtTour(m2)} (${m2 < m1 ? "fantôme plus rapide de " + (m1 - m2).toFixed(2) : "voiture 1 plus rapide de " + (m2 - m1).toFixed(2)} s).` : "Les écarts s'affichent à la fin de chaque tour.";
  }
}
let dernierFantome = "";

// --- Graphique de vitesse sur le tour ---
function dessinerCourbe(v, e, eF = null) {
  const c = $("courbe"), g = c.getContext("2d");
  const W = c.width, H = c.height, L = piste.L;
  const css = getComputedStyle(document.body);
  g.clearRect(0, 0, W, H);
  g.strokeStyle = css.getPropertyValue("--bord"); g.fillStyle = css.getPropertyValue("--texte-2"); g.font = "11px system-ui";
  const vmax = 340;
  for (let k = 0; k <= 340; k += 100) {
    const y = H - 18 - (k / vmax) * (H - 28);
    g.beginPath(); g.moveTo(34, y); g.lineTo(W - 6, y); g.stroke(); g.fillText(String(k), 4, y + 4);
  }
  const X = (s) => 34 + (s / L) * (W - 40), Y = (vv) => H - 18 - (vv * 3.6 / vmax) * (H - 28);
  // virages
  g.fillStyle = "rgba(128,128,128,.12)";
  for (const vi of piste.virages) g.fillRect(X(vi.debut), 4, Math.max(2, X(vi.fin) - X(vi.debut)), H - 22);
  const trace = (profil, couleur, jusqu) => {
    g.strokeStyle = couleur; g.lineWidth = 2; g.beginPath();
    let debut = true;
    for (let i = 0; i < profil.length; i++) {
      if (profil[i] === undefined) continue;
      if (jusqu !== undefined && i * 10 > jusqu) break;
      const x = X(i * 10 + 5), y = Y(profil[i]);
      if (debut) { g.moveTo(x, y); debut = false; } else g.lineTo(x, y);
    }
    g.stroke();
  };
  if (e.profilMeilleur) trace(e.profilMeilleur, "#e8a30c");
  if (eF) { g.setLineDash([5, 4]); trace(eF.profilEnCours, "#2f7df0"); g.setLineDash([]); }
  trace(e.profilEnCours, "#d8232a");
  g.fillStyle = css.getPropertyValue("--texte-2");
  g.fillText("0", X(0), H - 4); g.fillText(`${Math.round(L)} m`, W - 44, H - 4); g.fillText("km/h", 4, 11);
}

// --- Plan du circuit ---
let boite;
function dessinerPlan(v, vf = null) {
  const c = $("plan"), g = c.getContext("2d"), W = c.width;
  g.clearRect(0, 0, W, W);
  if (!boite) {
    boite = { x0: Math.min(...piste.x), x1: Math.max(...piste.x), y0: Math.min(...piste.y), y1: Math.max(...piste.y) };
    boite.e = (W - 24) / Math.max(boite.x1 - boite.x0, boite.y1 - boite.y0);
  }
  const P = (x, y) => [12 + (x - boite.x0) * boite.e, W - 12 - (y - boite.y0) * boite.e];
  const css = getComputedStyle(document.body);
  g.strokeStyle = css.getPropertyValue("--texte-3"); g.lineWidth = 5; g.lineJoin = "round"; g.beginPath();
  for (let i = 0; i <= piste.n; i += 2) { const [x, y] = P(piste.x[i % piste.n], piste.y[i % piste.n]); i ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke();
  const [lx, ly] = P(piste.x[0], piste.y[0]);
  g.fillStyle = "#222"; g.fillRect(lx - 4, ly - 4, 8, 8);
  if (vf) { const [fx, fy] = P(vf.x, vf.y); g.fillStyle = "#2f7df0"; g.beginPath(); g.arc(fx, fy, 6, 0, 7); g.fill(); }
  const sc = course.commissaire;
  if (sc && sc.actif) { const [cx, cy] = P(sc.x, sc.y); g.fillStyle = "#f2a000"; g.beginPath(); g.arc(cx, cy, 6, 0, 7); g.fill(); }
  const [vx, vy] = P(v.x, v.y);
  g.fillStyle = "#d8232a"; g.beginPath(); g.arc(vx, vy, 6, 0, 7); g.fill();
}

// --- Capteurs : bords de piste mesurés, vus du dessus ---
function dessinerRadar(e, v) {
  const c = $("radar"), g = c.getContext("2d"), W = c.width, H = c.height;
  g.clearRect(0, 0, W, H);
  const cap = e.capteurs;
  if (!cap) return;
  const portee = Math.min(cap.points[cap.points.length - 1].s, 120);
  const e0 = (H - 30) / portee;
  const P = (fx, fy) => [W / 2 + fy * e0, H - 14 - fx * e0];
  const css = getComputedStyle(document.body);
  g.lineWidth = 2;
  for (const [cle, couleur] of [["g", "#2f6fdf"], ["d", "#e8a30c"]]) {
    g.strokeStyle = couleur; g.beginPath();
    let premier = true;
    for (const p of cap.points) {
      if (p.s > portee) break;
      const [x, y] = P(p[cle + "x"], p[cle + "y"]);
      premier ? g.moveTo(x, y) : g.lineTo(x, y); premier = false;
    }
    g.stroke();
  }
  if (e.commande?.visee) { const [x, y] = P(e.commande.visee.x, e.commande.visee.y); g.fillStyle = "#4ade80"; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
  g.fillStyle = "#d8232a"; g.fillRect(W / 2 - 4, H - 24, 8, 18);
  g.fillStyle = css.getPropertyValue("--texte-2"); g.font = "11px system-ui";
  g.fillText(`portée ${Math.round(portee)} m`, 6, 14);
  const mes = v.mesure;
  if (mes && mes.voisines && mes.voisines.devant) g.fillText(`devant : ${mes.voisines.devant.ecart.toFixed(0)} m`, 6, 28);
}

// ----------------------------------------------------------------------------------------------------------------
// Boucle de simulation
// ----------------------------------------------------------------------------------------------------------------
let derniereImage = performance.now(), dernierTableau = 0, dernierPage = 0, essaiEnregistre = false;
function boucle(maintenant) {
  const dt = Math.min(0.1, (maintenant - derniereImage) / 1000);
  derniereImage = maintenant;
  if (course) {
    if (!enPause) course.avancer(dt);
    if (fantome) {                                           // le fantôme suit le temps de la voiture 1 (même pas de calcul, même départ)
      const retard = course.t - fantome.t;
      if (retard > 0.005) fantome.avancer(Math.min(retard, 5) + 1e-6);
      const vf = fantome.voitures[0];
      vf.couleurGomme = GOMMES[vf.pneu].couleur;
    }
    const v = course.voitures[0], e = course.etats[0];
    v.couleurGomme = GOMMES[v.pneu].couleur;
    const r = course.resume();
    const etatStand = course.voyantStand(0);
    if ($("b-stand").dataset.etat !== etatStand) $("b-stand").dataset.etat = etatStand;
    $("b-stand").disabled = r.termine;
    if (r.termine && !essaiEnregistre) { essaiEnregistre = true; pages.enregistrerEssai(course); }
    if (pageActive === "course" || vue.enVR) {
      afficher(r, v, e);
      vue.fixerMeteo(r.meteo, v, course.t);
      vue.fixerCommissaire(course.commissaire, course.commissaire ? piste.pente(course.commissaire.s) : 0, course.t);
      vue.fixerFantome(fantome ? fantome.voitures[0] : null, fantome ? piste.pente(fantome.voitures[0].s) : 0);
      vue.mettreAJour(v, modeVue, piste.pente(v.s));
    } else if (maintenant - dernierPage > 200) { dernierPage = maintenant; pages.actualiser(); }
    if (son.actif) {
      const tn = piste.tunnel;
      const prof = tn ? Math.min(v.s - tn.debut, tn.fin - v.s) : -1;
      son.mettre(v, { tunnel: prof <= 0 ? 0 : Math.min(1, prof / 15), enPause });
    }
    if (vue.enVR) {
      if (maintenant - dernierTableau > 100) {
        dernierTableau = maintenant;
        const dm = r.meilleur?.temps;
        vue.majTableau({
          vitesse: kmh(v.v), rapport: v.rapport, tour: r.suivi ? "SUIVI" : `T${r.tourCourant}/${r.nbTours}`, temps: fmtTemps(r.tempsTour),
          meilleur: fmtTour(dm), usurePneu: Math.round(v.usurePneu * 100), couleurPneu: GOMMES[v.pneu].couleur,
          tfrein: Math.round(v.tempFrein), usureFrein: (v.usureFrein * 100).toFixed(1),
          annonce2: r.suivi && course.commissaire?.suit ? `${Math.round(ecartCommissaire(v))} m devant` : "",
          annonce: r.suivi ? (course.commissaire?.suit ? "SUIVEZ LE COMMISSAIRE" : "DÉPART À LA LIGNE") : r.termine ? "COURSE TERMINÉE" : e.arretPhase === "arret" ? (e.arretManuel && e.arretChrono >= v.P.arret_duree ? "AU STAND" : `ARRÊT ${Math.max(0, v.P.arret_duree - e.arretChrono).toFixed(1)} s`) : "",
          stand: e.arretPhase === "arret" ? "fixe" : e.arretPhase === "demande" ? "clignote" : "",
        });
      }
    } else if (maintenant - dernierAffichageLourd > 150) {
      dernierAffichageLourd = maintenant;
      afficherResultats(r, v, e);
      dessinerCourbe(v, e, fantome ? fantome.etats[0] : null); dessinerPlan(v, fantome ? fantome.voitures[0] : null); dessinerRadar(e, v); afficherFantome(r, v);
    }
  }
}

function nouvelleCourse() {
  appliquerReglages();
  course.reinitialiser();
  fantome?.reinitialiser();
  essaiEnregistre = false;
  dernierNbTours = -1; dernierNbJournal = -1;
  enPause = false; $("b-pause").textContent = "Pause";
}

$("b-course").addEventListener("click", async () => { if (await confirmerSaisies()) nouvelleCourse(); });
$("b-pause").addEventListener("click", () => { enPause = !enPause; $("b-pause").textContent = enPause ? "Reprendre" : "Pause"; });
$("b-stand").addEventListener("click", () => { if (course) course.appuiStand(0); });
$("vue").addEventListener("change", (e) => { modeVue = e.target.value; });
window.addEventListener("keydown", (e) => {
  if (e.target.closest?.("input, select, textarea, dialog")) return;
  if (e.key === " ") { e.preventDefault(); $("b-pause").click(); }
  if (e.key === "c" || e.key === "C") { $("vue").value = modeVue = modeVue === "cockpit" ? "poursuite" : "cockpit"; }
});

// ----------------------------------------------------------------------------------------------------------------
// Réalité virtuelle (casque Meta Quest ou autre casque WebXR)
// ----------------------------------------------------------------------------------------------------------------
const son = new Son();
let sonManuel = false;

async function initialiserVR() {
  const bouton = $("b-vr");
  const infos = await fetch("api/vr").then((r) => r.json()).catch(() => null);
  const compatible = await vue.verifierVR();
  if (!infos) { $("vr-local").hidden = true; $("vr-ligne").hidden = false; }
  if (infos) {
    const liste = infos.adresses.length ? infos.adresses.map((a) => `https://${a}:${infos.port}/`).join("   ") : "(adresse du PC introuvable)";
    $("vr-adresses").textContent = infos.actif ? liste : "La liaison sécurisée du casque n'a pas pu démarrer (openssl introuvable : installez Git for Windows).";
  }
  const bSon = $("b-son");
  bSon.addEventListener("click", async () => {
    sonManuel = !sonManuel;
    bSon.textContent = sonManuel ? "Son : marche" : "Son : arrêt";
    bSon.setAttribute("aria-pressed", String(sonManuel));
    if (sonManuel) { son.amorcer(); await son.demarrer(); } else if (!vue.enVR) son.arreter();
  });
  bouton.textContent = compatible ? "Entrer en VR" : "Casque VR…";
  bouton.addEventListener("click", async () => {
    if (!compatible) {
      document.querySelector('.onglets button[data-onglet="apropos"]').click();
      $("vr-aide").scrollIntoView({ behavior: "smooth" });
      return;
    }
    if (vue.enVR) return vue.sortirVR();
    son.amorcer();                      // le contexte audio doit naître dans le geste de l'utilisateur
    if (!(await confirmerSaisies())) return;
    try {
      const session = await vue.entrerVR();
      await son.demarrer();
      bouton.textContent = "Quitter la VR";
      // gâchette d'une manette : pause / reprise
      session.addEventListener("selectstart", () => $("b-pause").click());
      session.addEventListener("end", () => {
        if (!sonManuel) son.arreter();
        bouton.textContent = "Entrer en VR"; vue.redimensionner();
      });
    } catch (err) {
      const a = $("annonce"); a.hidden = false; a.textContent = "Casque : " + err.message;
      setTimeout(() => { a.hidden = true; }, 5000);
    }
  });
}

// ----------------------------------------------------------------------------------------------------------------
async function demarrer() {
  [piste, schema] = await Promise.all([chargerPiste(), fetch("static/parametres.json").then((r) => r.json())]);
  enregistres = await reglages.chargerEnregistres(schema);       // serveur local, ou navigateur seul (version en ligne)
  const circuit = await fetch("static/circuit.json").then((r) => r.json());
  if (circuit.tunnel) piste.tunnel = circuit.tunnel;
  reglages.initialiser(schema, enregistres, appliquerReglages);
  construireTuiles();
  course = new Course(piste, valeursEnregistrees(), schema);
  appliquerReglages();
  pages.construire({ piste, schema, course: coursePage, voiture: () => coursePage().voitures[0], etat: () => coursePage().etats[0], trace: () => coursePage().traces[0] },
    { conteneur: zonePages, nav: $("pages-nav") });
  vue = new Vue3D($("vue3d"), piste, await chargerEnvironnement());
  afficherPage(location.hash.slice(1));
  initialiserVR();
  window.__course = course;            // pour les essais depuis la console
  window.__vue = vue;
  window.__fantome = () => fantome;
  majFleches();
  vue.r.setAnimationLoop(boucle);      // boucle du navigateur, ou du casque pendant une séance VR
}
demarrer().catch((err) => {
  console.error(err);
  const a = $("annonce"); a.hidden = false; a.textContent = "Erreur au démarrage : " + err.message;
});
