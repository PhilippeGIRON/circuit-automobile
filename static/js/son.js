// Ambiance sonore de la voiture, fabriquée en direct avec Web Audio (aucun fichier son) :
//   - moteur V6 turbo hybride : fondamentale = régime × 3 allumages par tour, harmoniques, sifflement du turbo, claquements en lâchant les gaz ;
//   - vent aérodynamique et roulement selon la vitesse ; crissement des pneus en virage ; sifflement des freins ; choc contre un mur ;
//   - passage des rapports (coupure d'un instant) ;
//   - tunnel : réverbération et son plus plein ; rumeur lointaine du port et de la foule à l'extérieur.
// Le contexte audio ne peut démarrer qu'après un geste de l'utilisateur : appeler demarrer() depuis un clic.

const BRUIT = (ctx, secondes = 2) => {
  const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * secondes), ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
};

function reponseImpulsionnelle(ctx, duree = 1.8, decroissance = 2.6) {
  const n = Math.floor(ctx.sampleRate * duree);
  const b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decroissance);
  }
  return b;
}

export class Son {
  constructor(ctx = null) {
    this.ctx = ctx;
    this.actif = false;
    this.rapport = 1;
    this.contacts = 0;
    this.tCoupure = 0;
    this.tClaquement = 0;
    this.gazPrec = 0;
  }

  // À appeler tout de suite dans le gestionnaire d'un clic : crée le contexte audio pendant que le geste est encore valide
  amorcer() {
    if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (this.ctx.state === "suspended" && this.ctx.resume) this.ctx.resume();
  }

  // Crée le graphe audio
  async demarrer() {
    if (this.actif) return;
    this.amorcer();
    const ctx = this.ctx;
    if (ctx.state === "suspended" && ctx.resume) await ctx.resume();
    const t = ctx.currentTime;

    // sortie : volume général, compresseur, puis réverbération du tunnel en parallèle
    this.sortie = ctx.createGain(); this.sortie.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 6; comp.attack.value = 0.005; comp.release.value = 0.2;
    this.bus = ctx.createGain();
    this.bus.connect(comp);
    this.reverb = ctx.createConvolver(); this.reverb.buffer = reponseImpulsionnelle(ctx);
    this.envoiReverb = ctx.createGain(); this.envoiReverb.gain.value = 0.05;
    this.bus.connect(this.envoiReverb); this.envoiReverb.connect(this.reverb); this.reverb.connect(comp);
    comp.connect(this.sortie); this.sortie.connect(ctx.destination);

    // moteur : oscillateurs sur les harmoniques de la fréquence d'allumage
    this.moteur = ctx.createGain(); this.moteur.gain.value = 0;
    this.filtreMoteur = ctx.createBiquadFilter(); this.filtreMoteur.type = "lowpass"; this.filtreMoteur.Q.value = 1.2;
    const grain = ctx.createWaveShaper();
    const courbe = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = i / 128 - 1; courbe[i] = Math.tanh(2.2 * x); }
    grain.curve = courbe;
    this.harmoniques = [[1, 0.5, "sawtooth"], [2, 0.42, "sawtooth"], [3, 0.3, "square"], [4, 0.24, "sawtooth"], [6, 0.17, "sawtooth"], [8, 0.1, "triangle"], [0.5, 0.18, "square"]].map(([k, g, type]) => {
      const o = ctx.createOscillator(); o.type = type;
      const gain = ctx.createGain(); gain.gain.value = g;
      o.connect(gain); gain.connect(grain);
      o.start(t);
      return { o, k, g, gain };
    });
    grain.connect(this.filtreMoteur); this.filtreMoteur.connect(this.moteur); this.moteur.connect(this.bus);
    // sifflement du turbo / MGU-K, au-dessus du moteur
    this.sifflet = ctx.createOscillator(); this.sifflet.type = "sine";
    this.gainSifflet = ctx.createGain(); this.gainSifflet.gain.value = 0;
    this.sifflet.connect(this.gainSifflet); this.gainSifflet.connect(this.bus); this.sifflet.start(t);
    // vibrato lent : le moteur n'est jamais parfaitement stable
    this.vibrato = ctx.createOscillator(); this.vibrato.frequency.value = 9;
    this.profVibrato = ctx.createGain(); this.profVibrato.gain.value = 3;
    this.vibrato.connect(this.profVibrato);
    this.harmoniques.forEach((h) => this.profVibrato.connect(h.o.detune));
    this.vibrato.start(t);

    // bruits : vent, roulement, crissement, freins, claquements, rumeur
    const tampon = BRUIT(ctx, 3);
    const bruit = (type, freq, q) => {
      const s = ctx.createBufferSource(); s.buffer = tampon; s.loop = true;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      s.connect(f); f.connect(g); g.connect(this.bus);
      s.start(t, Math.random() * 2);
      return { s, f, g };
    };
    this.vent = bruit("bandpass", 700, 0.5);
    this.roulement = bruit("lowpass", 180, 0.7);
    this.crissement = bruit("bandpass", 1500, 8);
    this.freins = bruit("highpass", 4500, 0.7);
    this.rumeur = bruit("bandpass", 420, 0.4);
    this.tampon = tampon;

    this.sortie.gain.setTargetAtTime(0.6, t, 0.4);
    this.actif = true;
  }

  // Un bruit bref (claquement, choc) : fragment de bruit filtré avec enveloppe
  impulsion(freq, duree, volume, type = "bandpass") {
    const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this.tampon;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(volume, t); g.gain.exponentialRampToValueAtTime(0.001, t + duree);
    s.connect(f); f.connect(g); g.connect(this.bus);
    s.start(t, Math.random() * 2, duree + 0.05);
  }

  // À chaque image : v = voiture (v, regime, gaz, frein, accLat, rapport, s, contacts), dansTunnel : 0..1, enPause
  mettre(v, { tunnel = 0, enPause = false } = {}) {
    if (!this.actif) return;
    const ctx = this.ctx, t = ctx.currentTime, tc = 0.04;
    const regime = v.regime || 6000;
    const kmh = v.v * 3.6;
    const gaz = v.gaz ?? 0, frein = v.frein ?? 0;
    const f0 = (regime / 60) * 3;                          // V6 : trois allumages par tour de vilebrequin
    // passage de rapport : coupure d'environ 60 ms
    const r = v.rapport;
    if (r !== this.rapport) { this.rapport = r; this.tCoupure = t + 0.07; if (gaz > 0.3) this.impulsion(300, 0.08, 0.25, "lowpass"); }
    const coupure = t < this.tCoupure ? 0.25 : 1;
    // charge : les gaz ouvrent le son (filtre et volume)
    const charge = 0.3 + 0.7 * gaz;
    for (const h of this.harmoniques) h.o.frequency.setTargetAtTime(Math.min(f0 * h.k, 9000), t, tc);
    this.filtreMoteur.frequency.setTargetAtTime(500 + regime * 0.35 + gaz * 2500, t, tc);
    this.moteur.gain.setTargetAtTime((enPause ? 0 : 0.34 * charge * coupure) * (1 + 0.35 * tunnel), t, 0.03);
    this.sifflet.frequency.setTargetAtTime(Math.min(f0 * 5.2, 8500), t, tc);
    this.gainSifflet.gain.setTargetAtTime(enPause ? 0 : 0.012 * gaz * Math.min(1, kmh / 120), t, 0.08);
    // claquements : on lâche brutalement les gaz à haut régime
    if (this.gazPrec > 0.6 && gaz < 0.1 && regime > 9000 && t > this.tClaquement) {
      this.tClaquement = t + 0.3;
      const n = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) setTimeout(() => this.impulsion(180 + Math.random() * 200, 0.07, 0.35 * (1 - i / (n + 1))), i * 70 + Math.random() * 40);
    }
    this.gazPrec = gaz;
    // vent, roulement
    const vit = Math.min(1.3, kmh / 250);
    this.vent.g.gain.setTargetAtTime(enPause ? 0 : 0.5 * vit * vit, t, 0.1);
    this.vent.f.frequency.setTargetAtTime(500 + 1400 * vit, t, 0.1);
    this.roulement.g.gain.setTargetAtTime(enPause ? 0 : 0.35 * Math.min(1, kmh / 120), t, 0.1);
    // crissement : accélération latérale élevée ou freinage fort en virage
    const lat = Math.abs(v.accLat || 0);
    const cri = Math.max(0, Math.min(1, (lat - 22) / 22)) * Math.min(1, kmh / 50);
    this.crissement.g.gain.setTargetAtTime(enPause ? 0 : 0.22 * cri * cri, t, 0.06);
    this.crissement.f.frequency.setTargetAtTime(1100 + 700 * cri + kmh * 2, t, 0.1);
    // freins : souffle aigu proportionnel au freinage
    this.freins.g.gain.setTargetAtTime(enPause ? 0 : 0.18 * frein * Math.min(1, kmh / 100), t, 0.05);
    // rumeur du port et de la foule à l'extérieur : s'éteint dans le tunnel, quand l'écho prend le relais
    this.rumeur.g.gain.setTargetAtTime(enPause ? 0.03 : 0.07 * (1 - tunnel), t, 0.4);
    this.rumeur.f.frequency.setTargetAtTime(380 + 140 * Math.sin(t * 0.17), t, 1.0);
    // tunnel : réverbération
    this.envoiReverb.gain.setTargetAtTime(0.05 + 0.55 * tunnel, t, 0.3);
    // choc contre un mur
    if ((v.contacts ?? 0) > this.contacts) { this.impulsion(140, 0.35, 0.9, "lowpass"); this.impulsion(900, 0.12, 0.4); }
    this.contacts = v.contacts ?? 0;
  }

  // Coupe doucement le son (sortie de la VR ou bouton « Son ») ; le contexte est gardé pour un redémarrage
  arreter() {
    if (!this.actif) return;
    const t = this.ctx.currentTime;
    this.sortie.gain.setTargetAtTime(0, t, 0.15);
    const osc = [...this.harmoniques.map((h) => h.o), this.sifflet, this.vibrato];
    const sources = [this.vent, this.roulement, this.crissement, this.freins, this.rumeur].map((b) => b.s);
    setTimeout(() => { for (const n of [...osc, ...sources]) { try { n.stop(); } catch { /* déjà arrêté */ } } }, 800);
    this.actif = false;
  }
}
