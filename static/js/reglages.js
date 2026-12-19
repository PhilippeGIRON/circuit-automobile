// Réglages de la voiture et de l'épreuve : champs (curseur + saisie) répartis sur les pages, saisies non enregistrées (règle commune),
// enregistrement sur le serveur. Tous les champs forment un seul formulaire (#form-reglages), même s'ils sont sur des pages différentes.
import { parametresParDefaut } from "./moteur.js";

const $ = (id) => document.getElementById(id);
const NOM_GOMME = { tendre: "Tendre", moyen: "Moyen", dur: "Dur" };

let schema, enregistres, appliquer;
let voitureCourante = "1";            // voiture dont les pages montrent les réglages : "1" (voiture principale) ou "2" (fantôme)
const sections = new Map();           // id de section -> <fieldset>
const registre = {};                  // clé -> { div, num, range } (les champs ne sont pas tous dans le document : pages masquées ou pas encore montées)
const ecouteurs = [];

export const form = $("form-reglages");
const decimales = (p) => { const s = String(p.pas); return s.includes(".") ? s.split(".")[1].length : 0; };

export function initialiser(sch, enr, cbAppliquer) {
  schema = sch; enregistres = enr; appliquer = cbAppliquer;
  for (const sec of schema.sections) {
    const fs = document.createElement("fieldset");
    fs.dataset.section = sec.id;
    fs.innerHTML = `<legend>${sec.titre}</legend><p class="aide-section">${sec.aide}</p>`;
    for (const p of schema.parametres.filter((x) => x.section === sec.id)) fs.appendChild(creerChamp(p));
    sections.set(sec.id, fs);
  }
  remplir(valeursEnregistrees());
}

function creerChamp(p) {
  const d = document.createElement("div");
  d.className = "champ"; d.dataset.cle = p.cle;
  const id = `c-${p.cle}`;
  let saisie;
  if (p.type === "choix") {
    saisie = `<select id="${id}" name="${p.cle}" form="form-reglages">${p.choix.map((c) => `<option value="${c}">${NOM_GOMME[c] ?? c}</option>`).join("")}</select>`;
  } else {
    saisie = `<input type="range" data-pour="${p.cle}" min="${p.min}" max="${p.max}" step="${p.pas}" aria-label="${p.libelle} (curseur)" tabindex="-1">` +
      `<input id="${id}" name="${p.cle}" form="form-reglages" type="number" min="${p.min}" max="${p.max}" step="${p.pas}" inputmode="decimal">`;
  }
  d.innerHTML = `<label for="${id}">${p.libelle}${p.unite ? `<span class="unite">(${p.unite})</span>` : ""}${p.portee === "course" ? '<span class="commun">commun aux deux voitures</span>' : ""}</label><div class="saisie">${saisie}</div><span class="aide">${p.aide}</span>`;
  registre[p.cle] = { div: d, num: d.querySelector("[name]"), range: d.querySelector("input[type=range]") };
  return d;
}

// Réglages enregistrés : par le serveur local (fichier donnees/parametres.json) ou, sans serveur (version hébergée en ligne), par ce navigateur
let modeLocal = false;
const CLE_REGLAGES = "circuitauto.reglages";
export async function chargerEnregistres(sch) {
  try {
    const r = await fetch("api/parametres");
    if (r.ok && (r.headers.get("content-type") || "").includes("json")) return await r.json();
  } catch { /* pas de serveur */ }
  modeLocal = true;
  let brut = {};
  try { brut = JSON.parse(localStorage.getItem(CLE_REGLAGES)) || {}; } catch { /* rien d'enregistré */ }
  const res = { course: {}, voitures: { "1": {} } };
  if (brut.voitures?.["2"]) res.voitures["2"] = {};
  for (const p of sch.parametres) {
    for (const num of Object.keys(res.voitures).concat(p.portee === "course" ? ["course"] : [])) {
      const v = (num === "course" ? brut.course : brut.voitures?.[num])?.[p.cle];
      const bon = p.type === "choix" ? p.choix.includes(v) : (typeof v === "number" && v >= p.min && v <= p.max);
      if (num === "course") res.course[p.cle] = bon ? v : p.defaut;
      else if (p.portee !== "course") res.voitures[num][p.cle] = bon ? v : p.defaut;
    }
  }
  return res;
}

export const section = (id) => sections.get(id);
// Réglages enregistrés d'une voiture : ceux de l'épreuve (communs) et les siens ; le fantôme reprend ceux de la voiture 1 tant qu'il n'a pas les siens
export const valeursDe = (num) => ({ ...enregistres.course, ...(enregistres.voitures[num] ?? enregistres.voitures["1"]) });
export const valeursEnregistrees = () => valeursDe(voitureCourante);
export const voitureActive = () => voitureCourante;
const ecouteursVoiture = [];
export const surChangementVoiture = (f) => ecouteursVoiture.push(f);
// Change la voiture dont on règle les pages (l'appelant a déjà traité les saisies non enregistrées)
export function choisirVoiture(num) {
  voitureCourante = String(num);
  document.body.dataset.voiture = voitureCourante;
  remplir(valeursEnregistrees());
  for (const f of ecouteursVoiture) f(voitureCourante);
}
// Charge dans les champs de la voiture réglée les réglages enregistrés de l'autre voiture (sans enregistrer) ; ceux de l'épreuve ne bougent pas
export function copierDeLAutre() {
  const autre = voitureCourante === "1" ? "2" : "1";
  const src = enregistres.voitures[autre] ?? enregistres.voitures["1"];
  const base = lire();
  remplir({ ...base, ...src });
}

export function remplir(valeurs) {
  for (const p of schema.parametres) {
    registre[p.cle].num.value = valeurs[p.cle];
    if (registre[p.cle].range) registre[p.cle].range.value = valeurs[p.cle];
  }
  majEtat();
}

export function lire() {
  const v = {};
  for (const p of schema.parametres) {
    const el = registre[p.cle].num;
    v[p.cle] = p.type === "choix" ? el.value : (el.value === "" ? NaN : Number(el.value));
  }
  return v;
}
// Valeurs en cours de saisie, mais une valeur illisible ou hors bornes est remplacée par la valeur enregistrée (essais en laboratoire)
export function lireEffectives() {
  const v = lire(), a = valeursEnregistrees();
  for (const p of schema.parametres) if (p.type !== "choix" && (Number.isNaN(v[p.cle]) || v[p.cle] < p.min || v[p.cle] > p.max)) v[p.cle] = a[p.cle];
  return v;
}

export function estModifie() {
  const a = valeursEnregistrees(), b = lire();
  return schema.parametres.some((p) => a[p.cle] !== b[p.cle] && !(Number.isNaN(a[p.cle]) && Number.isNaN(b[p.cle])));
}
// Pages dont au moins un champ est modifié
export function pagesModifiees() {
  const a = valeursEnregistrees(), b = lire(), res = new Set();
  const page = Object.fromEntries(schema.sections.map((s) => [s.id, s.page]));
  for (const p of schema.parametres) if (a[p.cle] !== b[p.cle] && !(Number.isNaN(a[p.cle]) && Number.isNaN(b[p.cle]))) res.add(page[p.section]);
  return res;
}

export function majEtat() {
  const a = valeursEnregistrees(), b = lire();
  for (const p of schema.parametres) {
    const champ = registre[p.cle].div;
    champ.classList.toggle("change", a[p.cle] !== b[p.cle]);
    const hors = p.type !== "choix" && (Number.isNaN(b[p.cle]) || b[p.cle] < p.min || b[p.cle] > p.max);
    champ.classList.toggle("invalide", hors);
  }
  const m = estModifie();
  document.body.classList.toggle("modifie", m);
  $("b-enregistrer").disabled = !m;
  $("b-annuler").disabled = !m;
  $("msg-modif").hidden = !m;
  for (const f of ecouteurs) f(m);
}
export const surChangement = (f) => ecouteurs.push(f);

function afficherErreur(texte) {
  const e = $("erreur-reglages");
  e.textContent = texte || "";
  e.hidden = !texte;
}

export async function enregistrer() {
  afficherErreur("");
  const v = lire();
  for (const p of schema.parametres) {
    if (p.type !== "choix" && (Number.isNaN(v[p.cle]) || v[p.cle] < p.min || v[p.cle] > p.max)) {
      const msg = `« ${p.libelle} » doit être compris entre ${p.min} et ${p.max}${p.unite ? " " + p.unite : ""}.`;
      afficherErreur(msg);
      throw new Error(msg);
    }
  }
  const corps = { course: {}, voitures: {} };
  for (const num of Object.keys(enregistres.voitures)) corps.voitures[num] = { ...enregistres.voitures[num] };
  corps.voitures[voitureCourante] ??= {};
  for (const p of schema.parametres) (p.portee === "course" ? corps.course : corps.voitures[voitureCourante])[p.cle] = v[p.cle];
  if (v.fantome === "oui" && !corps.voitures["2"]) corps.voitures["2"] = { ...corps.voitures["1"] };     // premier fantôme : mêmes réglages que la voiture 1
  if (modeLocal) {                        // version en ligne : réglages gardés dans ce navigateur
    try { localStorage.setItem(CLE_REGLAGES, JSON.stringify(corps)); } catch { afficherErreur("Ce navigateur refuse de garder les réglages."); throw new Error("stockage"); }
    enregistres = corps;
    appliquer();
    majEtat();
    return;
  }
  let r;
  try {
    r = await fetch("api/parametres", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
  } catch {
    afficherErreur("L'application ne répond pas : réglages non enregistrés.");
    throw new Error("réseau");
  }
  const rep = await r.json();
  if (!r.ok) { afficherErreur(rep.erreur || "Enregistrement impossible."); throw new Error(rep.erreur); }
  enregistres = rep;
  appliquer();       // appliqué tout de suite à la course en cours
  majEtat();
}

export function annuler() { afficherErreur(""); remplir(valeursEnregistrees()); }

// Remet aux valeurs par défaut les champs des sections données (sans enregistrer)
export function defauts(idsSections) {
  const d = parametresParDefaut(schema);
  for (const p of schema.parametres) {
    if (!idsSections.includes(p.section)) continue;
    registre[p.cle].num.value = d[p.cle];
    if (registre[p.cle].range) registre[p.cle].range.value = d[p.cle];
  }
  majEtat();
}

// Charge des valeurs (par exemple celles d'un essai passé) dans les champs, sans enregistrer
export function charger(valeurs) {
  const base = lire();
  remplir({ ...base, ...valeurs });
}

// --- événements -------------------------------------------------------------------------------------------------
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.matches?.('input[type="range"][data-pour]')) {
    const n = registre[t.dataset.pour].num;
    n.value = t.value;
    n.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  if (t.form === form || t.getAttribute?.("form") === "form-reglages") {
    const c = registre[t.name]?.range;
    if (c && t.value !== "") c.value = t.value;
    majEtat();
  }
});
document.addEventListener("change", (e) => { if (e.target.getAttribute?.("form") === "form-reglages") majEtat(); });
form.addEventListener("submit", (e) => { e.preventDefault(); enregistrer().catch(() => {}); });
$("b-enregistrer").addEventListener("click", () => enregistrer().catch(() => {}));
$("b-annuler").addEventListener("click", annuler);
// Échap dans un champ : retour à la valeur enregistrée de ce champ
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && e.target.getAttribute?.("form") === "form-reglages" && e.target.name) {
    const v = valeursEnregistrees()[e.target.name];
    e.target.value = v;
    const c = registre[e.target.name]?.range;
    if (c) c.value = v;
    majEtat();
  }
});

// Dialogue « Enregistrer / Annuler les modifications / Rester » : résout true si l'action demandée peut continuer
const dialogue = $("dialogue-saisie");
export function confirmerSaisies() {
  if (!estModifie()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const err = dialogue.querySelector(".message");
    err.hidden = true;
    const fin = (ok) => { dialogue.removeEventListener("click", clic); dialogue.removeEventListener("cancel", rester); dialogue.close(); resolve(ok); };
    const rester = (e) => { e?.preventDefault(); fin(false); };
    const clic = async (e) => {
      const choix = e.target.dataset?.choix;
      if (!choix) return;
      if (choix === "rester") return fin(false);
      if (choix === "annuler") { annuler(); return fin(true); }
      try { await enregistrer(); fin(true); } catch (x) { err.textContent = x.message || "Enregistrement impossible."; err.hidden = false; }
    };
    dialogue.addEventListener("click", clic);
    dialogue.addEventListener("cancel", rester);
    dialogue.showModal();
  });
}
// Fermeture ou rechargement de la page : avertissement du navigateur
window.addEventListener("beforeunload", (e) => { if (estModifie()) { e.preventDefault(); e.returnValue = ""; } });
