import { readFileSync } from "node:fs";
import { Piste } from "../static/js/piste.js";
import { Course, parametresParDefaut } from "../static/js/moteur.js";
const lire = (f) => JSON.parse(readFileSync(new URL("../static/" + f, import.meta.url), "utf-8"));
const piste = new Piste(lire("circuit.json")); const schema = lire("parametres.json");
const P = parametresParDefaut(schema); P.tours = 2;
for (const a of process.argv.slice(2)) { const [k, v] = a.split("="); P[k] = isNaN(v) ? v : Number(v); }
const c = new Course(piste, P, schema);
const v = c.voitures[0], e = c.etats[0];
let prochain = 0;
while (!c.termine && c.t < 200) {
  c.avancer(0.5);
  console.log(`${c.t.toFixed(1).padStart(5)} s s=${v.s.toFixed(0).padStart(4)} d=${v.d.toFixed(1).padStart(5)} v=${(v.v*3.6).toFixed(0).padStart(3)} gaz=${e.commande.gaz.toFixed(2)} frein=${e.commande.frein.toFixed(2)} volant=${(v.delta*57.3).toFixed(1).padStart(5)} aLat=${(v.accLat/9.81).toFixed(1).padStart(5)}g aLon=${(v.accLong/9.81).toFixed(1).padStart(5)}g Tfr=${v.tempFrein.toFixed(0)}`);
}
