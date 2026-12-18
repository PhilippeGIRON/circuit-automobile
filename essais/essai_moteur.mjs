// Essai du moteur sans écran : la voiture fait des tours de Monaco avec les réglages par défaut.
// Usage : node essais/essai_moteur.mjs [tours] [cle=valeur ...]
import { readFileSync } from "node:fs";
import { Piste } from "../static/js/piste.js";
import { Course, parametresParDefaut } from "../static/js/moteur.js";

const lire = (f) => JSON.parse(readFileSync(new URL("../static/" + f, import.meta.url), "utf-8"));
const piste = new Piste(lire("circuit.json"));
const schema = lire("parametres.json");
const P = parametresParDefaut(schema);
const args = process.argv.slice(2);
P.tours = Number(args.find((a) => !a.includes("=")) ?? 3);
for (const a of args.filter((a) => a.includes("="))) { const [k, v] = a.split("="); P[k] = isNaN(v) ? v : Number(v); }

const c = new Course(piste, P, schema);
const t0 = Date.now();
let derniere = 0;
while (!c.termine && c.t < 600 * P.tours) {
  c.avancer(1);
  if (c.tours.length > derniere) {
    const t = c.tours[c.tours.length - 1];
    console.log(`tour ${t.numero} : ${t.temps.toFixed(2)} s  vmax ${(t.vmax * 3.6).toFixed(0)} km/h  vmoy ${(t.vmoy * 3.6).toFixed(0)} km/h  pneus ${(t.usurePneu * 100).toFixed(0)} %  freins ${(t.usureFrein * 100).toFixed(2)} %  Tfrein max ${t.tempFreinMax.toFixed(0)} °C  contacts ${t.contacts}  secteurs ${t.secteurs.map((x) => x.toFixed(1)).join("/")}${t.arret ? "  (arrêt)" : ""}`);
    derniere = c.tours.length;
  }
}
const r = c.resume();
console.log(`fin : t=${c.t.toFixed(1)} s, termine=${c.termine}, contacts ${r.contacts}, remises en piste ${r.remises}, calcul ${(Date.now() - t0)} ms pour ${c.t.toFixed(0)} s simulées`);
for (const j of r.journal) console.log(`  ${j.t.toFixed(1)} s : ${j.texte}`);
