// Pages d'étude : une par aspect de la programmation de la voiture « robot ». Chaque page réunit le principe (automatique), les réglages
// de cet aspect, et des figures : essais en laboratoire (réponses indicielles, courbes théoriques, recalculés à chaque modification)
// et oscilloscopes en direct sur la course qui tourne.
import * as reglages from "./reglages.js";
import { tracer, oscillo, preparer, COULEURS } from "./trace.js";
import {
  CONSTANTES, GOMMES, G, KMH, Voiture, mesurerBords, milieuEtCourbure, vitesseVirage, decelerationDispo,
  reponseColonne, reponseVitesse, indicateursEchelon,
} from "./moteur.js";

const css = (n) => getComputedStyle(document.body).getPropertyValue(n).trim();
const fr = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d).replace(".", ",") : "—");
const DEG = 180 / Math.PI;
const NOM_GOMME = { tendre: "Tendre", moyen: "Moyen", dur: "Dur", inter: "Intermédiaire", pluie: "Pluie" };
const P = () => reglages.lireEffectives();

// Appui aérodynamique réel (m/s² par (m/s)²) : le pilote en suppose une valeur (réglage), la voiture a celle-ci
const appuiReel = (masseRel = 1) => 0.5 * CONSTANTES.rho * CONSTANTES.ClA / (CONSTANTES.masse * masseRel);

// Adhérence réelle disponible (g) pour une gomme, une usure et les perturbations du moment
const muReel = (p, gomme = p.pneu_depart, usure = 0) => GOMMES[gomme].mu * Voiture.adherenceUsure(usure) * (1 - p.pert_adh_perte / 100);

// ----------------------------------------------------------------------------------------------------------------------------------
// Définition des pages
// ----------------------------------------------------------------------------------------------------------------------------------
function virageBandes(X) {
  return X.piste.virages.map((v) => ({ x0: v.debut, x1: v.fin }));
}

export const PAGES = [
  { id: "course", titre: "Course", court: "Course" },

  // ---------------------------------------------------------------------------------------------------------- plan du circuit
  {
    id: "plan", titre: "Plan du circuit", court: "Plan circuit", sections: [],
    resume: "Le Grand Prix de Monaco : les 19 virages, les trois secteurs, le tunnel, la voie des stands. Le point rouge est la voiture.",
    html: () => "",
    figures: [{ id: "plan", titre: "Plan (le nord est en haut)", live: true, html: true, dessiner: ([el], { X }) => dessinerPlan(el, X) }],
  },

  // ---------------------------------------------------------------------------------------------------------- architecture générale
  {
    id: "systeme", titre: "Architecture générale", court: "Système", sections: [],
    resume: "",
    html: () => SYSTEME,
  },

  // ---------------------------------------------------------------------------------------------------------- architecture
  {
    id: "architecture", titre: "Architecture du pilote", court: "Architecture", sections: [],
    resume: "Une voiture « robot » est une chaîne de traitement bouclée : elle mesure, décide, commande, et la voiture réagit. Cliquez sur un bloc pour accéder à son réglage.",
    html: () => ARCHITECTURE,
  },

  // ---------------------------------------------------------------------------------------------------------- capteurs
  {
    id: "capteurs", titre: "Capteurs et traitement du signal", court: "Capteurs", sections: ["cap_mesure", "cap_filtre"],
    resume: "Le pilote ne connaît pas le circuit : il ne dispose que de mesures. La qualité de la mesure (portée, résolution, bruit) fixe la qualité de tout le reste.",
    notions: [
      "<b>Mesure</b> : à 25 Hz, le pilote reçoit la position, dans le repère de la voiture, de points des bords gauche et droit de la piste, tous les <i>écart entre deux mesures</i> mètres, jusqu'à la <i>portée</i>.",
      "<b>Courbure estimée</b> : on la déduit en faisant passer un cercle par trois points voisins du milieu de piste. Cette opération <b>amplifie le bruit</b> : une erreur de 30 cm sur des points distants de 4 m donne une courbure fausse de plusieurs fois la courbure d'un virage.",
      "<b>Filtrage</b> : une moyenne glissante sur plusieurs points réduit le bruit, mais arrondit les virages (biais) et retarde leur détection. C'est le compromis fondamental <i>bruit / fidélité</i>.",
    ],
    experiences: [
      "Sur la page « Perturbations », mettez un bruit de 0,3 m. Revenez ici : la courbure estimée devient hachée et la voiture freine à tort. Augmentez le lissage à 3 : comparez.",
      "Raccourcissez la portée à 80 m : la voiture voit les virages trop tard pour freiner. Quelle vitesse maximale devient raisonnable ?",
      "Éloignez les mesures (10 m d'écart) : que perd-on dans les virages serrés ?",
    ],
    figures: [
      {
        id: "radar", titre: "Ce que voient les capteurs", live: true, hauteur: 360,
        aide: "Vue du dessus, la voiture en bas. Gris : les vrais bords de piste. Couleur : les bords mesurés (avec bruit et décalage). Point vert : un point de la trajectoire prédite par le pilote.",
        dessiner: ([c], { X, p }) => dessinerRadar(c, X),
      },
      {
        id: "courbure", titre: "Courbure du milieu de piste devant la voiture", live: true,
        aide: "Courbure vraie (gris) et courbure que le pilote estime (bleu), le long de la portée. Positif : virage à droite.",
        dessiner: ([c], { X }) => dessinerCourbure(c, X),
      },
    ],
  },

  // ---------------------------------------------------------------------------------------------------------- direction
  {
    id: "direction", titre: "Direction : asservissement de la colonne", court: "Direction", sections: ["col"],
    resume: "Deux étages : le pilote prédictif décide un angle de roues (page « Prédictif »), puis un asservissement de position de la colonne de direction l'exécute. Ici, la colonne.",
    notions: [
      "<b>Asservissement du 2e ordre</b> : la colonne reçoit une consigne d'angle θc et applique une accélération <i>Kp·(θc − θ) − Kd·θ̇</i>. C'est un ressort (raideur Kp) et un amortisseur (Kd).",
      "<b>Pulsation propre</b> ωn = √Kp (rad/s) et <b>coefficient d'amortissement</b> ζ = Kd / (2√Kp). Si ζ &lt; 1 la réponse dépasse la consigne et oscille ; si ζ &gt; 1 elle est lente sans dépassement ; ζ ≈ 0,7 est un bon compromis rapidité / dépassement.",
      "<b>Saturation</b> : le moteur de direction a une vitesse maximale de braquage. Quand elle est atteinte, le système n'est plus linéaire et la réponse est plus lente que la théorie.",
      "<b>Place dans la chaîne</b> : le pilote prédictif tient compte de la colonne dans ses prédictions. Une colonne lente oblige à anticiper davantage ; une colonne nerveuse laisse un volant plus précis.",
    ],
    experiences: [
      "Amenez Kd à 5 : le dépassement est énorme, le volant oscille dans les virages. Remettez 34, puis montez à 100 : la réponse devient lente.",
      "Doublez Kp sans changer Kd : que devient ζ ? Corrigez Kd pour retrouver ζ ≈ 0,7.",
      "Dans le diagramme de Bode, la bande passante de la colonne dépasse-t-elle la fréquence de décision du pilote (25 Hz, soit 12,5 Hz de Nyquist) ? Que cela implique-t-il ?",
      "Ajoutez un retard de 150 ms (page « Perturbations ») avec Kp élevé : l'asservissement devient instable.",
    ],
    figures: [
      {
        id: "echelon", titre: "Réponse à un échelon de volant (essai en laboratoire)", labo: true, hauteur: 260,
        aide: "La consigne passe de 0 à l'angle choisi à t = 0 (la colonne simulée est celle de la voiture, avec sa vitesse de braquage limitée).",
        controles: [
          { id: "amp", type: "range", libelle: "Angle demandé", unite: "°", min: 1, max: 28, pas: 1, defaut: 5 },
          { id: "pert", type: "check", libelle: "Ajouter une perturbation (bosse) à 0,75 s", defaut: false },
        ],
        dessiner: ([c], { p, etat }) => {
          const amp = etat.amp / DEG;
          const r = reponseColonne(p, amp, 1.5, { couple: etat.pert ? 3 / DEG * 420 : 0 });
          tracer(c, {
            series: [
              { x: r.t, y: r.consigne.map((v) => v * DEG), couleur: COULEURS.gris, libelle: "angle demandé", tirets: true },
              { x: r.t, y: r.angle.map((v) => v * DEG), couleur: COULEURS.bleu, libelle: "angle des roues" },
            ],
            xlabel: "temps (s)", ylabel: "angle (°)", lignesX: etat.pert ? [{ x: 0.75, libelle: "perturbation" }] : [],
          });
          const wn = Math.sqrt(p.dir_kp), z = p.dir_kd / (2 * wn);
          const regime = z < 0.95 ? "sous-amorti (oscillant)" : z < 1.05 ? "amortissement critique" : "sur-amorti (lent)";
          const dTh = z < 1 ? Math.exp(-Math.PI * z / Math.sqrt(1 - z * z)) * 100 : 0;
          let txt = `ωn = ${fr(wn)} rad/s (${fr(wn / 2 / Math.PI)} Hz) · ζ = ${fr(z, 2)} : ${regime} · dépassement théorique ${fr(dTh, 0)} %`;
          if (!etat.pert) {
            const m = indicateursEchelon(r.t, r.angle.map((v) => v * DEG), 0, etat.amp);
            if (m) txt += `<br>Mesuré : dépassement ${fr(m.depassement, 0)} % · montée 10-90 % ${m.montee != null ? fr(m.montee * 1000, 0) + " ms" : "—"} · réponse à 5 % ${m.reponse5 != null ? fr(m.reponse5 * 1000, 0) + " ms" : "—"}`;
          }
          if (r.saturee) txt += `<br><b class="alerte">Vitesse de braquage saturée (${fr(p.dir_vmax, 0)} °/s) : la réponse est plus lente que ne le dit la théorie.</b>`;
          return txt;
        },
      },
      {
        id: "bode", titre: "Réponse en fréquence (diagramme de Bode)", labo: true, canvases: 2, hauteur: 190,
        aide: "Gain et phase de la colonne (partie linéaire) en fonction de la pulsation. Plus le gain reste à 0 dB loin, plus la colonne suit des consignes rapides.",
        dessiner: ([c1, c2], { p }) => {
          const w = [], gain = [], ph = [];
          for (let i = 0; i <= 160; i++) {
            const om = 0.5 * Math.pow(10, i / 160 * 3);
            const re = p.dir_kp - om * om, im = om * p.dir_kd;
            w.push(om); gain.push(20 * Math.log10(p.dir_kp / Math.hypot(re, im))); ph.push(-Math.atan2(im, re) * DEG);
          }
          const wn = Math.sqrt(p.dir_kp), z = p.dir_kd / (2 * wn);
          const nyq = Math.PI * 25;       // pulsation de Nyquist du pilote (25 Hz d'échantillonnage)
          const lignes = [{ x: wn, libelle: "ωn", couleur: COULEURS.orange }, { x: nyq, libelle: "Nyquist du pilote", couleur: COULEURS.rouge }];
          tracer(c1, { series: [{ x: w, y: gain, couleur: COULEURS.bleu }], logx: true, ymin: -60, ymax: 20, ylabel: "gain (dB)", lignesY: [{ y: -3, libelle: "−3 dB", couleur: COULEURS.gris }], lignesX: lignes });
          tracer(c2, { series: [{ x: w, y: ph, couleur: COULEURS.violet }], logx: true, ymin: -180, ymax: 0, ylabel: "phase (°)", xlabel: "pulsation (rad/s)", lignesX: lignes });
          let bp = null;
          for (let i = 1; i < w.length; i++) if (gain[i] < -3 && gain[i - 1] >= -3) { bp = w[i]; break; }
          const pic = z < 0.707 ? 20 * Math.log10(1 / (2 * z * Math.sqrt(1 - z * z))) : 0;
          return `Bande passante à −3 dB : ${bp ? `${fr(bp / 2 / Math.PI)} Hz (${fr(bp, 0)} rad/s)` : "—"}${pic > 0.1 ? ` · pic de résonance ${fr(pic)} dB` : ""}.` +
            (bp && bp > nyq ? ' <b class="alerte">La bande passante dépasse la fréquence de Nyquist du pilote : la colonne est plus rapide que ce que le pilote peut commander.</b>' : "");
        },
      },
      {
        id: "volant", titre: "En course : angle demandé et angle des roues", live: true,
        aide: "10 dernières secondes de la course en cours.",
        dessiner: ([c], { X }) => oscillo(c, X.trace(), { duree: 10, ylabel: "angle des roues (°)", courbes: [
          { cle: "volant", libelle: "demandé par le pilote", couleur: COULEURS.gris, k: DEG, tirets: true },
          { cle: "delta", libelle: "réel", couleur: COULEURS.bleu, k: DEG },
        ] }),
      },
    ],
  },

  // ---------------------------------------------------------------------------------------------------------- pilote prédictif
  {
    id: "predictif", titre: "Pilote prédictif (MPC)", court: "Prédictif", sections: ["mpc"],
    resume: "Le pilote ne réagit pas après coup : il prédit ce que fera la voiture pour chaque suite de volants possible, et applique le début de la meilleure. C'est le seul pilote de la direction.",
    notions: [
      "<b>Modèle</b> : le pilote connaît (une version simplifiée de) la voiture : un modèle simplifié à deux roues (la voiture réelle en a quatre), la colonne de direction du 2e ordre et la vitesse prévue par le plan de vitesse. Il s'en sert pour <i>prédire</i> la trajectoire.",
      "<b>Coût</b> : on additionne l'écart à la trajectoire souhaitée, l'écart de cap, la variation du volant et les dépassements des limites. La meilleure suite de volants est celle dont le coût est le plus faible.",
      "<b>Contraintes molles</b> : la marge avec les murs et l'accélération latérale maximale ne sont pas interdites mais pénalisées très fort. Ainsi un problème sans solution parfaite (virage trop serré) donne quand même une réponse.",
      "<b>Horizon fuyant</b> : seule la première consigne est appliquée ; 40 ms plus tard, on mesure à nouveau et on recalcule tout. Les erreurs du modèle sont corrigées par ce retour à chaque pas.",
      "<b>Retard de commande</b> : entre la décision du pilote et l'action sur la colonne, il peut s'écouler un délai (transmission, calcul). Pendant ce délai, la voiture reçoit les consignes <i>déjà émises</i> : le pilote les connaît, il les rejoue donc dans sa prédiction (principe du prédicteur de Smith) et n'optimise que les consignes qui agiront après. Sans cela il corrige un état déjà dépassé, et la direction oscille.",
      "<b>Estimer le retard</b> : le pilote ne connaît pas ce délai. Il l'identifie : toutes les 0,5 s, il rejoue ses dernières consignes dans le modèle de la colonne avec chaque retard candidat (0 à 300 ms) et retient celui dont l'angle simulé colle le mieux à l'angle mesuré. L'estimation ne se met à jour que si les consignes ont assez varié : à volant constant, le retard est invisible (condition d'excitation).",
      "<b>Anticipation</b> : le pilote prévoit le retard de la colonne et prépare le virage avant d'y être. En contrepartie, il demande du calcul à chaque décision.",
    ],
    experiences: [
      "Observez la trajectoire prédite (orange) par rapport à la trajectoire souhaitée (verte) dans une épingle puis en ligne droite : où l'écart est-il le plus grand ?",
      "Raccourcissez l'horizon à 0,6 s : le pilote ne voit plus les virages venir. Allongez-le à 3 s : que se passe-t-il dans la chicane et dans l'épingle ?",
      "Montez le poids de la variation de volant à 150 : le volant devient doux mais la voiture coupe les virages. Descendez-le à 2 : le volant devient nerveux.",
      "Page « Perturbations » : retard de 200 ms sur la « direction » seulement (« Voie touchée par le retard »), avec « Compensation du retard » sur « non » puis sur « estimée » : comparez les temps au tour et les contacts. Refaites l'essai avec « tout » : le retard touche aussi le frein et l'accélérateur, compensés par la page « Vitesse ». Désactivez cette dernière compensation : que devient la conduite ? Observez sur la figure du retard estimé le temps que met l'estimation à converger.",
      "Mettez « fixée » avec un retard supposé de 40 ms alors que le vrai retard est de 100 ms : que se passe-t-il ? Et avec 100 ms ? Que dit cette expérience de la robustesse d'un modèle faux ?",
      "Réduisez les balayages de l'optimiseur à 1 : la solution est moins précise ; à partir de combien de balayages ne voit-on plus de différence ?",
    ],
    figures: [
      {
        id: "chemin", titre: "Trajectoire prédite", live: true, hauteur: 380,
        aide: "Vue du dessus, la voiture en bas. Gris : bords mesurés. Vert : trajectoire souhaitée. Orange : trajectoire prédite par le pilote avec la suite de volants optimale.",
        dessiner: ([c], { X }) => dessinerMPC(c, X),
      },
      {
        id: "retard-est", titre: "En course : retard de commande estimé par le pilote", live: true, hauteur: 160,
        aide: "60 dernières secondes. Le retard estimé doit rejoindre le retard réel imposé (page « Perturbations »). Il reste constant tant que le volant ne bouge pas assez.",
        dessiner: ([c], { X }) => oscillo(c, X.trace(), { duree: 60, ymin: 0, ymax: 300, ylabel: "ms", courbes: [{ cle: "retardEst", libelle: "retard estimé", couleur: COULEURS.bleu }],
          lignesY: [{ y: X.voiture().P.pert_retard || 0, libelle: "retard réel", couleur: COULEURS.rouge }] }),
      },
    ],
  },

  // ---------------------------------------------------------------------------------------------------------- trajectoire
  {
    id: "trajectoire", titre: "Trajectoire", court: "Trajectoire", sections: ["trajectoire"],
    resume: "Le pilote ne suit pas le milieu de la piste : il décale la trajectoire souhaitée pour prendre la corde à l'intérieur des virages et s'ouvrir à l'extérieur avant eux.",
    notions: [
      "<b>Consigne de position latérale</b> : fraction f ∈ [−1, 1] de la largeur disponible. Dans un virage, f est dirigé vers l'intérieur (corde) ; avant un virage, vers l'extérieur (ouverture).",
      "<b>Compromis</b> : une trajectoire plus tendue permet de rouler plus vite (rayon plus grand), mais réduit la marge vis-à-vis des murs, donc la tolérance aux perturbations et aux erreurs de mesure.",
    ],
    experiences: [
      "Mettez la coupe des virages à 0 : la voiture reste au milieu. Comment change le temps au tour ?",
      "Mettez la marge avec les murs à 0,5 m et ajoutez du bruit de mesure : comptez les contacts.",
    ],
    figures: [
      {
        id: "f", titre: "Décalage demandé selon la courbure (courbe de réglage)", labo: true,
        aide: "Fraction f de la demi-largeur utilisable : + vers la droite de la piste. En ligne droite, f = 0.",
        dessiner: ([c], { p }) => {
          const xs = [], dans = [], avant = [];
          const sat = (k) => Math.min(1, Math.abs(k) / p.kappa_ref);
          for (let i = -80; i <= 80; i++) {
            const k = i * 0.0005;
            xs.push(k * 1000);
            dans.push(p.ligne_int * Math.sign(k) * sat(k) - p.ligne_ext * Math.sign(k) * sat(k) * (1 - sat(k)));
            avant.push(-p.ligne_ext * Math.sign(k) * sat(k));
          }
          tracer(c, {
            series: [
              { x: xs, y: dans, couleur: COULEURS.bleu, libelle: "dans le virage" },
              { x: xs, y: avant, couleur: COULEURS.orange, libelle: "avant le virage (trajectoire encore droite)" },
            ],
            ymin: -1, ymax: 1, xlabel: "courbure du virage (10⁻³ m⁻¹) · positif : à droite", ylabel: "f",
            lignesX: [{ x: -p.kappa_ref * 1000, couleur: COULEURS.gris }, { x: p.kappa_ref * 1000, couleur: COULEURS.gris }],
          });
          return `Au-delà d'une courbure de ${fr(p.kappa_ref * 1000, 0)} ·10⁻³ m⁻¹ (rayon ${fr(1 / p.kappa_ref, 0)} m), le décalage est maximal. Position maximale à l'intérieur : ${fr(p.ligne_int * 100, 0)} % de la demi-largeur utile.`;
        },
      },
      {
        id: "lateral", titre: "En course : position latérale sur le tour", live: true, hauteur: 260,
        aide: "Écart à l'axe de la piste (m, positif à droite) en fonction de la distance parcourue. Les murs sont en pointillés rouges ; les bandes grises sont les virages.",
        dessiner: ([c], { X }) => {
          const e = X.etat();
          const mk = (prof) => ({ x: prof.map((_, i) => i * 10 + 5), y: prof.map((v) => v) });
          const s = [];
          if (e.profilDDernier && e.profilDDernier.length) s.push({ ...mk(Array.from(e.profilDDernier, (v) => v ?? NaN)), couleur: COULEURS.orange, libelle: "tour précédent" });
          const cur = Array.from(e.profilD, (v) => v ?? NaN);
          if (cur.length) s.push({ ...mk(cur), couleur: COULEURS.bleu, libelle: "tour en cours" });
          const demi = X.piste.largeur[0] / 2 - 0.3;
          tracer(c, { series: s, xmin: 0, xmax: X.piste.L, ymin: -demi - 1, ymax: demi + 1, bandes: virageBandes(X), xlabel: "distance (m)", ylabel: "écart (m)",
            lignesY: [{ y: demi, couleur: COULEURS.rouge, libelle: "mur droit" }, { y: -demi, couleur: COULEURS.rouge, libelle: "mur gauche" }] });
        },
      },
    ],
  },

  // ---------------------------------------------------------------------------------------------------------- vitesse
  {
    id: "vitesse", titre: "Vitesse : planification et régulation", court: "Vitesse", sections: ["plan_vitesse", "estim_adh", "regul_vitesse"],
    resume: "Deux niveaux : la planification calcule la vitesse à ne pas dépasser en chaque point devant la voiture ; le régulateur PI amène la vitesse sur ce plan.",
    notions: [
      "<b>Plan de vitesse</b> : en virage, v² / R ≤ μ·(g + a·v²) donne la vitesse limite pour un rayon R, d'après l'adhérence <b>supposée</b> μ. Une passe arrière impose ensuite de pouvoir freiner à temps avant chaque limite.",
      "<b>Modèle et réalité</b> : si l'adhérence supposée dépasse l'adhérence réelle (pneus usés, piste froide, voiture plus lourde), la voiture entre trop vite dans les virages et sort de la piste. La courbe rouge doit rester au-dessus de la bleue.",
      "<b>Estimation de l'adhérence (observateur)</b> : le pilote n'a pas de capteur d'adhérence. Il compare l'accélération latérale mesurée à celle que demande le volant (v²·tan δ / L). Tant que les pneus adhèrent, le rapport vaut environ 1. Quand ils saturent, la voiture prend moins de virage que demandé (sous-virage) : le rapport baisse, et l'accélération mesurée à cet instant <i>est</i> la limite d'adhérence. Le pilote en déduit un facteur appliqué au plan de vitesse. C'est une estimation par événement : sans saturation, rien n'est appris, et la confiance revient lentement.",
      "<b>Régulateur PI</b> : accélérateur = Kp·e + ∫Ki·e dt, avec e = vitesse prévue − vitesse mesurée. Le terme proportionnel donne la rapidité ; le terme intégral annule l'<b>erreur statique</b> (résistance de l'air, pente, vent).",
      "<b>Retard sur les pédales</b> : entre la décision et l'action du frein ou du moteur, il peut s'écouler un délai. Un pilote qui l'ignore freine trop tard, puis corrige en sens inverse : la décision oscille entre freiner et accélérer (cycle limite, comme un thermostat à hystérésis avec un capteur lent). Le pilote compensé décide d'après l'état <i>prévu</i> au moment où sa commande agira : vitesse et distance obtenues en rejouant les pédales déjà émises (prédicteur de Smith). Il estime lui-même le retard en comparant la position réelle des pédales à ses consignes.",
      "<b>Saturation et anti-emballement</b> : l'accélérateur est limité à [0, 1] ; l'intégrateur est borné pour ne pas « s'emballer » pendant une accélération maximale.",
    ],
    experiences: [
      "Mettez Ki à 0 : la vitesse se stabilise sous la consigne (erreur statique). Remettez 0,5.",
      "Ajoutez la rafale de face dans l'essai : combien de temps le régulateur met-il à la compenser avec Ki = 0,5 ? et avec 2 ?",
      "Page « Perturbations » : ajoutez 15 % de perte d'adhérence, avec puis sans estimation (« Non » dans la section « Estimation de l'adhérence »). Comparez les contacts, et observez sur la figure la courbe estimée qui rejoint la courbe réelle.",
      "Mettez « Rapidité de la baisse » à 0,05 s : l'estimation réagit plus vite mais devient bruitée. Mettez « Retour de la confiance » à 5 s : après une saturation, le pilote reprend vite ses risques. Quel compromis observez-vous ?",
      "Page « Perturbations » : retard de 150 ms sur toutes les voies, avec puis sans compensation du retard sur les pédales (ci-dessous) et sur la direction (page « Prédictif ») : comparez le temps au tour et les contacts. Laquelle des deux compensations compte le plus ?",
      "Mettez la compensation des pédales sur « fixée » avec un retard supposé de 0 puis de 100 ms pour un vrai retard de 100 ms : que montre la comparaison sur l'importance du modèle ?",
      "Dans quelles portions de la piste le pilote apprend-il l'adhérence ? Pourquoi pas en ligne droite ?",
      "Montez « Adhérence utilisée » à 1,05 : la voiture est plus rapide… tant que la piste est sèche. Ajoutez 15 % de perte d'adhérence (page « Perturbations »).",
    ],
    figures: [
      {
        id: "vlim", titre: "Vitesse limite en virage : ce que croit le pilote, ce que peut la voiture", labo: true, hauteur: 260,
        aide: "Rayon du virage en abscisse (échelle logarithmique). La voiture réelle est celle de la page « Perturbations » (adhérence de la piste, masse).",
        dessiner: ([c], { p, X }) => {
          const rs = [];
          for (let i = 0; i <= 80; i++) rs.push(10 * Math.pow(10, i / 80 * 1.7));
          const vmax = p.vmax * KMH;
          const crois = rs.map((R) => vitesseVirage(1 / R, p, p.prudence, vmax) * 3.6);
          const reel = (usure) => rs.map((R) => {
            const mu = muReel(p, p.pneu_depart, usure), a = appuiReel(1 + p.pert_masse / 100) * mu;
            const k = 1 / R;
            const v = k <= a * 1.0001 ? vmax : Math.min(vmax, Math.sqrt(mu * G / (k - a)));
            return v * 3.6;
          });
          tracer(c, {
            series: [
              { x: rs, y: crois, couleur: COULEURS.bleu, libelle: "supposée par le pilote" },
              { x: rs, y: reel(0), couleur: COULEURS.rouge, libelle: "réelle, pneus neufs" },
              { x: rs, y: reel(0.6), couleur: COULEURS.orange, libelle: "réelle, pneus usés à 60 %", tirets: true },
            ],
            logx: true, xmin: 10, xmax: 500, ymin: 0, ymax: Math.max(100, p.vmax + 20), xlabel: "rayon du virage (m)", ylabel: "vitesse (km/h)",
            lignesX: [{ x: 12, libelle: "épingle", couleur: COULEURS.gris }],
          });
          const R = 60, i = rs.reduce((b, r, k) => (Math.abs(r - R) < Math.abs(rs[b] - R) ? k : b), 0);
          const r1 = reel(0)[i], r2 = reel(0.6)[i];
          return `Pour un virage de ${fr(rs[i], 0)} m de rayon : le pilote vise ${fr(crois[i], 0)} km/h ; la voiture peut tenir ${fr(r1, 0)} km/h (pneus neufs), ${fr(r2, 0)} km/h (usés à 60 %).` +
            (crois[i] > r1 ? ' <b class="alerte">Le pilote surestime l\'adhérence : risque de sortie de piste.</b>' : crois[i] > r2 ? " Marge insuffisante quand les pneus s'usent." : "");
        },
      },
      {
        id: "adh-est", titre: "En course : adhérence réelle et adhérence estimée par le pilote", live: true, hauteur: 190,
        aide: "60 dernières secondes. Rapport à l'adhérence supposée au départ (1 = ce que croit le plan). Vert : adhérence réelle (pneus, usure, perturbations). Bleu : estimation du pilote, plafonnée à 1 ; elle ne descend que lorsque les pneus saturent en virage.",
        dessiner: ([c], { X }) => {
          oscillo(c, X.trace(), { duree: 60, ymin: 0.5, ymax: 1.2, ylabel: "facteur d'adhérence", courbes: [
            { cle: "adhReel", libelle: "adhérence réelle", couleur: COULEURS.vert },
            { cle: "adhEst", libelle: "estimée par le pilote", couleur: COULEURS.bleu },
          ] });
        },
      },
      {
        id: "retard-ped", titre: "En course : retard sur les pédales estimé par le pilote", live: true, hauteur: 160,
        aide: "60 dernières secondes. Le retard estimé doit rejoindre le retard réel imposé (page « Perturbations »). Il ne se met à jour que si les pédales ont assez bougé.",
        dessiner: ([c], { X }) => oscillo(c, X.trace(), { duree: 60, ymin: 0, ymax: 300, ylabel: "ms", courbes: [{ cle: "retardPedEst", libelle: "retard estimé", couleur: COULEURS.bleu }],
          lignesY: [{ y: X.voiture().P.pert_retard_cible === "direction" ? 0 : (X.voiture().P.pert_retard || 0), libelle: "retard réel", couleur: COULEURS.rouge }] }),
      },
      {
        id: "echelon-v", titre: "Réponse à un échelon de vitesse (essai en laboratoire)", labo: true, canvases: 2, hauteur: 200,
        aide: "La vraie mécanique de la voiture (moteur, traînée, adhérence) sur une ligne droite, pilotée par le seul régulateur PI. La consigne change à t = 1 s.",
        controles: [
          { id: "v0", type: "range", libelle: "Vitesse initiale", unite: "km/h", min: 40, max: 280, pas: 10, defaut: 100 },
          { id: "v1", type: "range", libelle: "Vitesse demandée", unite: "km/h", min: 40, max: 300, pas: 10, defaut: 250 },
          { id: "vent", type: "check", libelle: "Ajouter une rafale de face de 15 m/s à 12 s", defaut: false },
        ],
        dessiner: ([c1, c2], { p, etat }) => {
          const r = reponseVitesse(p, etat.v0, etat.v1, 25, { vent: etat.vent ? 15 : 0, tVent: 12 });
          tracer(c1, { series: [
            { x: r.t, y: r.consigne, couleur: COULEURS.gris, libelle: "vitesse demandée", tirets: true },
            { x: r.t, y: r.v, couleur: COULEURS.bleu, libelle: "vitesse de la voiture" },
          ], ylabel: "vitesse (km/h)", lignesX: etat.vent ? [{ x: 12, libelle: "rafale" }] : [] });
          tracer(c2, { series: [
            { x: r.t, y: r.gaz, couleur: COULEURS.vert, libelle: "accélérateur" },
            { x: r.t, y: r.frein, couleur: COULEURS.rouge, libelle: "frein" },
          ], ymin: 0, ymax: 1.05, ylabel: "commande (0 à 1)", xlabel: "temps (s)" });
          const m = indicateursEchelon(r.t, r.v, etat.v0, etat.v1, 1);
          const fin = r.v[r.v.length - 1];
          let txt = "";
          if (m && etat.v1 !== etat.v0) txt = `Dépassement ${fr(m.depassement, 1)} % · temps de montée ${m.montee != null ? fr(m.montee) + " s" : "—"} · réponse à 5 % ${m.reponse5 != null ? fr(m.reponse5) + " s" : "—"}`;
          if (etat.vent) { const avant = r.v[Math.floor(11.5 / 0.05)], apres = Math.min(...r.v.slice(Math.floor(12 / 0.05))); txt += `<br>Rafale : creux de ${fr(avant - apres, 1)} km/h`; }
          else txt += ` · erreur finale ${fr(fin - etat.v1, 1)} km/h`;
          return txt;
        },
      },
      {
        id: "plan", titre: "En course : plan de vitesse calculé par le pilote", live: true, hauteur: 260,
        aide: "Devant la voiture, jusqu'à la portée des capteurs : limite imposée par les virages (rouge) et plan de vitesse qui tient compte du freinage (bleu). La ligne grise est la vitesse actuelle.",
        dessiner: ([c], { X }) => {
          const e = X.etat(), v = X.voiture();
          if (!e.plan || !e.capteurs) return tracer(c, { series: [] });
          const s = e.capteurs.points.map((q) => q.s);
          tracer(c, { series: [
            { x: s, y: Array.from(e.plan.vlim, (u) => u * 3.6), couleur: COULEURS.rouge, libelle: "limite des virages", tirets: true },
            { x: s, y: Array.from(e.plan.vperm, (u) => u * 3.6), couleur: COULEURS.bleu, libelle: "plan avec freinage" },
          ], lignesY: [{ y: v.v * 3.6, libelle: "vitesse actuelle", couleur: COULEURS.gris }], ymin: 0, xlabel: "distance devant la voiture (m)", ylabel: "km/h" });
        },
      },
      {
        id: "v-live", titre: "En course : vitesse et commandes", live: true, canvases: 2, hauteur: 190,
        aide: "20 dernières secondes.",
        dessiner: ([c1, c2], { X }) => {
          oscillo(c1, X.trace(), { duree: 20, ylabel: "km/h", courbes: [
            { cle: "vref", libelle: "vitesse prévue", couleur: COULEURS.gris, k: 3.6, tirets: true }, { cle: "v", libelle: "vitesse", couleur: COULEURS.bleu, k: 3.6 }] });
          oscillo(c2, X.trace(), { duree: 20, ymin: 0, ymax: 1.05, ylabel: "commande", courbes: [
            { cle: "gaz", libelle: "accélérateur", couleur: COULEURS.vert }, { cle: "frein", libelle: "frein", couleur: COULEURS.rouge }] });
        },
      },
    ],
  },

  // ---------------------------------------------------------------------------------------------------------- freinage
  {
    id: "memoire", titre: "Mémoire du circuit", court: "Mémoire", sections: ["memoire"],
    resume: "Le pilote tient un carnet de piste : dans chaque virage prononcé, case par case le long de la piste, il note ce qu'il a ressenti. Aux tours suivants, il relit ce carnet pour anticiper.",
    notions: [
      "<b>Mémoire et abscisse</b> : la piste est découpée en cases de quelques mètres, repérées par l'abscisse (distance parcourue depuis la ligne). Le pilote connaît son abscisse comme une voiture connaît son odomètre.",
      "<b>Sensations notées</b> : adhérence observée (accélération latérale quand les pneus saturent), courbure suivie, vitesse, accélération latérale maximale, usure des pneus et des freins au moment du passage.",
      "<b>Économie de données</b> : seuls les virages prononcés sont retenus. Une ligne droite n'apprend rien sur l'adhérence ; la mémoire reste petite (quelques centaines de cases au plus).",
      "<b>Premier tour</b> : une case n'est relue qu'à partir du tour suivant son écriture. Le pilote découvre la piste en la parcourant : au premier tour, il n'a rien en mémoire.",
      "<b>Anticipation</b> : avant un virage où il a déjà saturé, le pilote applique à son plan de vitesse l'adhérence mémorisée (corrigée de l'usure des pneus depuis). Il freine plus tôt, sans attendre de saturer à nouveau. L'estimation en direct (page « Vitesse ») ne réagit qu'<i>après</i> la saturation, la mémoire agit <i>avant</i>.",
      "<b>Freinage et usure des freins</b> : en freinant, le pilote compare la décélération mesurée à celle que la pédale devrait donner. Le rapport (efficacité du freinage) est noté case par case, dans les zones de freinage. Des garnitures et des disques usés freinent moins : la mémoire corrige l'efficacité notée de l'usure survenue depuis (la loi d'usure est connue du pilote), et le pilote en tient compte de deux façons : il commence à freiner plus tôt (plan de vitesse) et appuie davantage sur la pédale (anticipation) au lieu d'attendre l'écart de vitesse.",
      "<b>Oubli</b> : si le pilote passe prudemment, il n'observe plus de saturation et n'apprend plus rien. Sa méfiance s'estompe alors peu à peu : il retente la limite. C'est le compromis entre prudence et exploration.",
    ],
    experiences: [
      "Ajoutez 15 % de perte d'adhérence (page « Perturbations »), avec puis sans mémoire. Regardez les contacts, tour par tour : où ont-ils lieu ? Pourquoi le premier tour ne change-t-il pas ?",
      "Montez « Oubli » à 0,3 : la mémoire s'efface vite et le pilote retente la limite. Que devient le nombre de contacts sur 5 tours ?",
      "Mettez « Zone d'influence » à 0 : le contact revient-il à l'épingle ? Pourquoi une case voisine d'un virage informe-t-elle sur la suivante ?",
      "Page « Freinage » : mettez « Usure des freins au départ » à 100 %, avec puis sans mémoire. Comparez les temps au tour et la carte d'efficacité du freinage. Pourquoi le pilote sans mémoire va-t-il plus vite… et pourquoi est-ce moins sûr ? (indice : il arrive plus vite que prévu au début des virages.)",
      "Passez « Virage prononcé : rayon maximal » à 400 m : combien de cases la mémoire retient-elle maintenant ? Qu'y gagne-t-on, qu'y perd-on ?",
    ],
    figures: [
      {
        id: "carte-mem", titre: "Le carnet de piste : adhérence retenue case par case", live: true, hauteur: 220,
        aide: "Abscisse de la piste en abscisse, facteur d'adhérence mémorisé en ordonnée (1 : rien à signaler). Chaque barre est une case en mémoire ; les zones vides ne sont pas mémorisées.",
        dessiner: ([c], { X }) => dessinerMemoire(c, X),
      },
      {
        id: "carte-frein", titre: "Le carnet de piste : efficacité du freinage case par case", live: true, hauteur: 200,
        aide: "Même abscisse. 1 : les freins font ce qu'attend la pédale. Plus bas : freins usés, chauds, ou adhérence réduite en virage.",
        dessiner: ([c], { X }) => dessinerMemoire(c, X, true),
      },
      { id: "liste-mem", titre: "Virages mémorisés", live: true, html: true, dessiner: ([el], { X }) => { el.innerHTML = listeMemoire(X); } },
    ],
  },
  {
    id: "freinage", titre: "Freinage", court: "Freinage", sections: ["freinage"],
    resume: "Freiner coûte de la chaleur : l'ingénieur doit planifier le freinage assez tôt pour tenir compte de l'adhérence, sans surchauffer ni user les disques.",
    notions: [
      "<b>Distance de freinage</b> : d = ∫ v dv / a. L'appui aérodynamique rend la décélération possible plus forte à grande vitesse.",
      "<b>Agressivité</b> : le pilote choisit la part de la décélération maximale qu'il ose utiliser. À 1, il freine le plus tard possible, à la limite des pneus et des freins : 4 à 5 g à grande vitesse, jusqu'à 800 °C aux disques. À 0, il freine tôt et doucement (environ 1,5 g). Entre les deux, le temps au tour diminue mais la marge d'erreur aussi.",
      "<b>Freinage tardif</b> : il ne s'agit pas de freiner plus fort partout, mais de rouler plus longtemps à pleine vitesse puis de freiner franchement. La pédale est d'abord enfoncée à fond, puis relâchée peu à peu : l'appui aérodynamique diminue avec la vitesse, donc la décélération possible aussi.",
      "<b>Anticipation</b> : freiner plus tôt donne une marge de sécurité, mais rallonge la durée de freinage (temps perdu).",
      "<b>Échauffement</b> : toute l'énergie cinétique perdue chauffe les disques. Au-delà de la température de ménagement, le pilote freine plus tôt et moins fort : une règle de prévention.",
    ],
    experiences: [
      "Faites varier l'« Agressivité du pilote » de 0 à 1 par pas de 0,25 : relevez le temps au tour, la décélération maximale (figure en direct) et la température des freins. À partir de quelle valeur les contacts apparaissent-ils ?",
      "Avec une agressivité de 0,7, ajoutez 50 ms de retard de commande (page « Perturbations »). Puis baissez l'agressivité à 0,3 : le même retard devient-il supportable ? Pourquoi ?",
      "Mettez le freinage planifié à 1,05 : à quels virages la marge devient-elle négative (courbe rouge au-dessus de la verte) ?",
      "Observez la température des freins sur un tour complet, puis baissez le seuil de ménagement à 600 °C.",
    ],
    figures: [
      {
        id: "dist", titre: "Distance pour ralentir jusqu'à 60 km/h", labo: true, hauteur: 250,
        aide: "Comparaison du plan de freinage du pilote et de la capacité réelle de la voiture (adhérence de la piste et masse de la page « Perturbations »).",
        dessiner: ([c], { p }) => {
          const vf = 60 / 3.6, vs = [], plan = [], ant = [], reel = [];
          const mR = 1 + p.pert_masse / 100;
          const fAgr = 0.35 + 0.65 * p.agressivite;
          const decPlan = (v) => decelerationDispo(v, 0, p, p.prudence, 0) * fAgr;
          const decReel = (v) => {
            const mu = muReel(p), adh = mu * (G + appuiReel(mR) * v * v);
            const trainee = 0.5 * CONSTANTES.rho * CONSTANTES.CdA * v * v / (CONSTANTES.masse * mR);
            return Math.min(CONSTANTES.freinMax * Voiture.efficaciteFrein((p.frein_usure_depart || 0) / 100) / (CONSTANTES.masse * mR), adh) + trainee;
          };
          const dist = (v0, f) => { let d = 0, v = vf; const dv = 0.5; while (v < v0) { d += v * dv / f(v + dv / 2); v += dv; } return d; };
          for (let k = 100; k <= 330; k += 10) { vs.push(k); const v0 = k / 3.6; plan.push(dist(v0, decPlan)); ant.push(dist(v0, decPlan) + p.frein_anticip); reel.push(dist(v0, decReel)); }
          tracer(c, { series: [
            { x: vs, y: plan, couleur: COULEURS.bleu, libelle: "plan du pilote", tirets: true },
            { x: vs, y: ant, couleur: COULEURS.bleu, libelle: "avec anticipation" },
            { x: vs, y: reel, couleur: COULEURS.rouge, libelle: "capacité réelle" },
          ], xlabel: "vitesse initiale (km/h)", ylabel: "distance (m)" });
          const i = vs.indexOf(250);
          return `À 250 km/h : le pilote prévoit ${fr(plan[i], 0)} m (${fr(ant[i], 0)} m avec l'anticipation) ; la voiture a besoin de ${fr(reel[i], 0)} m.` +
            (ant[i] < reel[i] ? ' <b class="alerte">Marge négative : la voiture arrivera trop vite au virage.</b>' : "");
        },
      },
      {
        id: "tfrein", titre: "En course : température des freins", live: true,
        aide: "60 dernières secondes. Au-dessus du seuil, le pilote ménage les freins.",
        dessiner: ([c], { X }) => oscillo(c, X.trace(), { duree: 60, ymin: 0, ymax: 1100, ylabel: "°C", courbes: [{ cle: "tempFrein", libelle: "température des disques", couleur: COULEURS.orange }],
          lignesY: [{ y: X.voiture().P.frein_tmenager, libelle: "seuil de ménagement", couleur: COULEURS.rouge }] }),
      },
      {
        id: "decel", titre: "En course : frein et décélération", live: true, canvases: 2, hauteur: 170,
        aide: "20 dernières secondes.",
        dessiner: ([c1, c2], { X }) => {
          oscillo(c1, X.trace(), { duree: 20, ymin: 0, ymax: 1.05, ylabel: "frein", courbes: [{ cle: "frein", libelle: "pédale de frein", couleur: COULEURS.rouge }] });
          oscillo(c2, X.trace(), { duree: 20, ylabel: "m/s²", courbes: [{ cle: "accLong", libelle: "accélération longitudinale", couleur: COULEURS.bleu }] });
        },
      },
    ],
  },

  // ---------------------------------------------------------------------------------------------------------- mécanique
  {
    id: "meca", titre: "Réglages mécaniques : freinage, roulis et différentiel", court: "Mécanique", sections: ["meca"],
    resume: "Avant la course, l'ingénieur règle la voiture elle-même. Ces réglages dépendent du transfert de charge : quand la voiture freine, son poids passe sur l'avant ; en virage, il passe sur la roue extérieure.",
    notions: [
      "<b>Transfert de charge longitudinal</b> : en freinant à 5 g, le poids reporté sur l'avant vaut m·a·h/L (h : hauteur du centre de gravité, L : empattement). L'essieu avant peut alors transmettre bien plus de force que l'arrière.",
      "<b>Répartition du freinage</b> : si l'avant reçoit une part du freinage supérieure à sa part d'adhérence, il sature le premier (le freinage plafonne, la voiture sous-vire) ; dans l'autre sens, c'est l'arrière qui sature (la voiture devient instable). L'optimum suit la charge de chaque essieu, et celle-ci change avec la décélération et l'appui aérodynamique.",
      "<b>Transfert de charge latéral</b> : en virage, la roue extérieure se charge et l'intérieure se décharge de ΔFz = m·a<sub>lat</sub>·h/voie (partagé entre les deux essieux). Deux roues portant des charges différentes n'ont pas la même adhérence.",
      "<b>Quatre roues</b> : chaque roue a sa charge verticale (poids, appui, transferts), son adhérence, son angle de dérive, sa force latérale et sa température. Les forces des quatre roues s'additionnent pour donner l'accélération et le moment de lacet.",
      "<b>Sensibilité à la charge</b> : l'adhérence par newton baisse quand la charge d'un pneu augmente. Deux roues inégalement chargées adhèrent donc moins, ensemble, que deux roues également chargées : le transfert de charge latéral coûte de l'adhérence à l'essieu qui le porte.",
      "<b>Raideur au roulis</b> : le transfert latéral total (m·a·h/voie) se partage entre les essieux selon la raideur des barres antiroulis. L'essieu qui en porte le plus perd le plus d'adhérence : plus à l'avant, la voiture sous-vire ; plus à l'arrière, elle survire. Le transfert suit l'accélération latérale avec le retard du roulis (60 ms).",
      "<b>Différentiel ouvert</b> : il répartit le couple à parts égales entre les deux roues motrices. La roue intérieure, déchargée, patine la première et limite la poussée de tout l'essieu : capacité = 2 × la limite de la roue la moins chargée.",
      "<b>Différentiel bloqué</b> : les deux roues tournent ensemble, chacune pousse jusqu'à sa limite (meilleure traction à la sortie des virages). Mais la roue intérieure, plus lente, reçoit plus de couple : la différence de poussée entre les roues crée un moment de lacet qui s'oppose au virage (sous-virage en accélération). Ce report de couple n'est pas modélisé en décélération.",
      "<b>Compromis</b> : aucun réglage n'est le meilleur partout. Le pilote ne connaît pas ces réglages : il découvre la limite de sa voiture par la mesure (estimation de l'adhérence, mémoire du circuit).",
    ],
    experiences: [
      "Mettez la répartition à 55 % puis à 85 % : relevez le temps au tour et les contacts. Pourquoi un réglage trop arrière est-il bien plus dangereux qu'un réglage trop avant ?",
      "Sur la première figure, comparez la répartition qui donne la décélération maximale à 100 km/h et à 300 km/h. Pourquoi l'optimum se déplace-t-il quand l'appui aérodynamique augmente ?",
      "Faites varier le blocage du différentiel de 0 à 100 % et relevez le temps du tour. Pourquoi l'effet est-il si faible à Monaco (virages lents, mais accélérations limitées par l'adhérence) ?",
      "Mettez la raideur au roulis à l'avant à 35 % puis à 65 % : relevez le temps au tour et les températures des pneus avant et arrière sur la figure en direct. Quel essieu travaille le plus dans chaque cas ?",
      "Page « Perturbations » : perdez 20 % d'adhérence avec un différentiel ouvert puis bloqué. Lequel pardonne le plus ?",
    ],
    figures: [
      {
        id: "equilibre", titre: "Décélération maximale selon la répartition du freinage", labo: true, hauteur: 260,
        aide: "Pour trois vitesses : la décélération que la voiture peut atteindre quand l'avant reçoit la part de freinage en abscisse (le plus faible des deux essieux, ou le matériel, limite). Trait vertical : votre réglage.",
        dessiner: ([c], { p }) => {
          const m = CONSTANTES.masse, mu = muReel(p), W = m * G, Cc = CONSTANTES;
          const amax = (v, kb) => {
            const appui = m * appuiReel() * v * v;
            let a = 30;
            for (let k = 0; k < 40; k++) {
              const t = m * a * Cc.hauteurCG / Cc.empattement;
              const FzAv = Math.max(0.05 * W, W * Cc.chargeAvant + appui * Cc.appuiAvant + t), FzAr = Math.max(0.05 * W, W * (1 - Cc.chargeAvant) + appui * (1 - Cc.appuiAvant) - t);
              const F = Math.min(0.9 * mu * FzAv / kb, 0.9 * mu * FzAr / (1 - kb), Cc.freinMax * Voiture.efficaciteFrein((p.frein_usure_depart || 0) / 100));
              a = 0.5 * a + 0.5 * F / m;
            }
            return a / G;
          };
          const kbs = []; for (let k = 50; k <= 90; k += 1) kbs.push(k);
          const serie = (kmh, couleur) => ({ x: kbs, y: kbs.map((k) => amax(kmh / 3.6, k / 100)), couleur, libelle: kmh + " km/h" });
          tracer(c, { series: [serie(100, COULEURS.bleu), serie(200, COULEURS.vert), serie(300, COULEURS.orange)], lignesX: [{ x: p.frein_repartition, libelle: "réglage", couleur: COULEURS.rouge }],
            xlabel: "part du freinage sur l'essieu avant (%)", ylabel: "décélération max (g)", ymin: 0 });
          const plage = (v) => { let bm = 0; for (let k = 50; k <= 90; k += 0.5) bm = Math.max(bm, amax(v / 3.6, k / 100)); const ok = []; for (let k = 50; k <= 90; k += 0.5) if (amax(v / 3.6, k / 100) >= bm - 0.03) ok.push(k); return [ok[0], ok[ok.length - 1], bm]; };
          const [a1, b1, m1] = plage(100), [a3, b3, m3] = plage(300), ar = amax(250 / 3.6, p.frein_repartition / 100);
          return `Optimum : ${fr(a1, 0)} à ${fr(b1, 0)} % à 100 km/h (${fr(m1, 1)} g) ; ${fr(a3, 0)} à ${fr(b3, 0)} % à 300 km/h (${fr(m3, 1)} g, limité par le matériel). Avec ${fr(p.frein_repartition, 0)} % à l'avant : ${fr(ar, 1)} g à 250 km/h.`;
        },
      },
      {
        id: "traction", titre: "Traction en virage selon le blocage du différentiel", labo: true, hauteur: 250,
        aide: "Part de l'adhérence de l'essieu arrière utilisable pour pousser, selon l'accélération latérale, à 120 km/h. Le transfert de charge décharge la roue intérieure ; un différentiel ouvert en subit toute la perte.",
        dessiner: ([c], { p }) => {
          const m = CONSTANTES.masse, v = 120 / 3.6, Cc = CONSTANTES, mu = muReel(p);
          const FzAr = m * G * (1 - Cc.chargeAvant) + m * appuiReel() * v * v * (1 - Cc.appuiAvant);
          const rho = p.roulis_avant / 100, sens = (f) => Math.max(0.5, Math.min(1.4, 1 - Cc.sensibiliteCharge * (f / Cc.chargeNominale - 1)));
          const cap = (f) => mu * sens(f) * f;                                    // limite d'une roue de charge f
          const ref = 2 * cap(FzAr / 2);
          const k = (lam, g) => {
            const d = Math.min(0.9 * FzAr / 2, (1 - rho) * m * g * G * Cc.hauteurCG / Cc.voie), ci = cap(FzAr / 2 - d), ce = cap(FzAr / 2 + d);
            const ouvert = 2 * Math.min(ci, ce), bloque = ci + ce;
            return (ouvert + lam * (bloque - ouvert)) / ref;
          };
          const gs = []; for (let x = 0; x <= 3.01; x += 0.1) gs.push(x);
          const serie = (lam, couleur, libelle, tirets) => ({ x: gs, y: gs.map((g) => k(lam, g)), couleur, libelle, tirets });
          tracer(c, { series: [serie(0, COULEURS.rouge, "ouvert (0 %)"), serie(0.5, COULEURS.orange, "50 %"), serie(1, COULEURS.vert, "bloqué (100 %)"), serie(p.diff_blocage / 100, COULEURS.bleu, "votre réglage", true)],
            xlabel: "accélération latérale (g)", ylabel: "traction disponible (part de l'essieu)", ymin: 0, ymax: 1.05 });
          return `À 2 g : ${fr(k(0, 2) * 100, 0)} % de la traction avec un différentiel ouvert, ${fr(k(p.diff_blocage / 100, 2) * 100, 0)} % avec votre réglage.`;
        },
      },
      {
        id: "charges", titre: "En course : charge verticale de chaque roue", live: true, hauteur: 190,
        aide: "20 dernières secondes. En virage, les roues extérieures se chargent et les intérieures se déchargent ; au freinage, les roues avant se chargent. L'appui aérodynamique ajoute de la charge à grande vitesse.",
        dessiner: ([c], { X }) => oscillo(c, X.trace(), { duree: 20, ymin: 0, ylabel: "kN", courbes: [
          { cle: "fzAG", libelle: "avant gauche", couleur: COULEURS.bleu }, { cle: "fzAD", libelle: "avant droite", couleur: COULEURS.vert },
          { cle: "fzRG", libelle: "arrière gauche", couleur: COULEURS.orange }, { cle: "fzRD", libelle: "arrière droite", couleur: COULEURS.rouge }] }),
      },
    ],
  },

  // ---------------------------------------------------------------------------------------------------------- pneus et stands
  {
    id: "pneus", titre: "Pneus et arrêts aux stands", court: "Pneus", sections: ["pneus"],
    resume: "Les pneus s'usent et perdent leur adhérence : l'ingénieur règle quand les changer. C'est un problème d'optimisation sous contrainte.",
    notions: [
      "<b>Gommes</b> : plus tendre, plus d'adhérence mais plus d'usure. L'adhérence décroît avec l'usure, de plus en plus vite au-delà de 85 %.",
      "<b>Température</b> : la gomme n'adhère bien que dans une fenêtre de température propre à chaque composition (tendre : 92 °C, moyen : 100 °C, dur : 108 °C). Trop froide, elle durcit et glisse ; trop chaude, elle devient grasse, perd de l'adhérence et s'use beaucoup plus vite (cloques). Elle chauffe par le glissement et le roulement, et se refroidit à l'air et sur la piste, d'autant plus que la voiture va vite : c'est un système du premier ordre (capacité thermique, conductance).",
      "<b>Sortie de stand et premier tour</b> : les pneus partent des couvertures chauffantes (80 °C par défaut) : tant qu'ils n'ont pas atteint leur fenêtre, le pilote doit en demander moins. Le pilote qui lit leur température le fait ; sinon, l'estimation d'adhérence (page « Vitesse ») ne réagit qu'après avoir glissé.",
      "<b>Règle d'arrêt</b> : un arrêt coûte du temps (ralentissement dans la voie des stands + immobilisation) mais restaure l'adhérence. Il faut le déclencher avant que la perte de vitesse en piste dépasse le temps perdu.",
      "<b>Condition de déclenchement</b> : seuil d'usure ou tour programmé ; l'arrêt a lieu à la fin du tour en cours.",
    ],
    experiences: [
      "Sur 20 tours, comparez : tendres au départ avec arrêt à 60 %, et durs sans arrêt (page « Essais » pour comparer).",
      "Comparez le premier tour des trois gommes (température au départ 80 °C) : laquelle met le plus de temps à chauffer ? Que devient l'écart avec le deuxième tour ?",
      "Page « Perturbations » : piste à 15 °C, puis à 50 °C. Dans quel cas les pneus sont-ils trop froids, dans quel cas trop chauds ? Regardez aussi l'usure sur 6 tours.",
      "Mettez « Le pilote lit la température des pneus » sur « Non » : le premier tour est-il plus rapide ? Plus risqué ?",
      "Augmentez la durée d'arrêt à 6 s : l'arrêt reste-t-il intéressant ?",
    ],
    figures: [
      {
        id: "adh", titre: "Adhérence des gommes selon l'usure", labo: true,
        aide: "Adhérence (en g par g de poids apparent) en fonction de l'usure, pour chaque gomme.",
        dessiner: ([c], { p }) => {
          const w = [], mk = (g) => w.map((u) => GOMMES[g].mu * Voiture.adherenceUsure(u / 100));
          for (let u = 0; u <= 100; u += 2) w.push(u);
          tracer(c, { series: [
            { x: w, y: mk("tendre"), couleur: GOMMES.tendre.couleur, libelle: "tendre" },
            { x: w, y: mk("moyen"), couleur: "#d9a400", libelle: "moyen" },
            { x: w, y: mk("dur"), couleur: COULEURS.gris, libelle: "dur" },
          ], xlabel: "usure (%)", ylabel: "adhérence (g)", ymin: 0.8,
          lignesX: [{ x: p.arret_usure, libelle: "arrêt", couleur: COULEURS.rouge }, { x: p.eco_seuil, libelle: "économie", couleur: COULEURS.orange }] });
          return `Gomme de départ : ${NOM_GOMME[p.pneu_depart]} · le pilote suppose ${fr(p.mu_sup, 2)} g, quelle que soit l'usure.`;
        },
      },
      {
        id: "gripT", titre: "Adhérence des gommes selon la température", labo: true,
        aide: "Fenêtre de fonctionnement de chaque gomme (pneus neufs). La courbe est plus large côté froid que côté chaud ; au-delà de 20 °C au-dessus de la température idéale, l'usure s'accélère.",
        dessiner: ([c], { p }) => {
          const T = [], mk = (g) => T.map((t) => GOMMES[g].mu * Voiture.adherenceTemperature(t, g));
          for (let t = 40; t <= 140; t += 2) T.push(t);
          tracer(c, { series: [
            { x: T, y: mk("tendre"), couleur: GOMMES.tendre.couleur, libelle: "tendre" },
            { x: T, y: mk("moyen"), couleur: "#d9a400", libelle: "moyen" },
            { x: T, y: mk("dur"), couleur: COULEURS.gris, libelle: "dur" },
          ], xlabel: "température des pneus (°C)", ylabel: "adhérence (g)", ymin: 1, ymax: 2,
          lignesX: [{ x: p.pneu_temp_depart, libelle: "départ", couleur: COULEURS.bleu }, { x: p.pert_temp_piste, libelle: "piste", couleur: COULEURS.orange }] });
          const g = p.pneu_depart;
          return `Gomme de départ ${NOM_GOMME[g]} : fenêtre idéale ${GOMMES[g].tOpt} °C. Au départ (${fr(p.pneu_temp_depart, 0)} °C) elle donne ${fr(GOMMES[g].mu * Voiture.adherenceTemperature(p.pneu_temp_depart, g), 2)} g au lieu de ${fr(GOMMES[g].mu, 2)} g.`;
        },
      },
      {
        id: "tpneu", titre: "En course : température des pneus et adhérence", live: true, canvases: 2, hauteur: 170,
        aide: "60 dernières secondes. En haut : température des pneus et fenêtre idéale de la gomme (ligne). En bas : coefficient d'adhérence dû à la température (1 : dans la fenêtre).",
        dessiner: ([c1, c2], { X }) => {
          const v = X.voiture();
          oscillo(c1, X.trace(), { duree: 60, ylabel: "°C", ymin: 40, ymax: 140, courbes: [{ cle: "tempPneu", libelle: "température des pneus", couleur: COULEURS.orange }],
            lignesY: [{ y: GOMMES[v.pneu].tOpt, libelle: "température idéale", couleur: COULEURS.vert }] });
          oscillo(c2, X.trace(), { duree: 60, ylabel: "facteur", ymin: 0.6, ymax: 1.05, courbes: [{ cle: "gripTemp", libelle: "adhérence due à la température", couleur: COULEURS.bleu }] });
        },
      },
      {
        id: "troues", titre: "En course : température de chaque pneu", live: true, hauteur: 190,
        aide: "60 dernières secondes. Les roues arrière, motrices, chauffent plus que les avant ; en virage, le côté extérieur travaille plus. La température idéale de la gomme est en vert.",
        dessiner: ([c], { X }) => oscillo(c, X.trace(), { duree: 60, ymin: 40, ymax: 140, ylabel: "°C", courbes: [
          { cle: "tAG", libelle: "avant gauche", couleur: COULEURS.bleu }, { cle: "tAD", libelle: "avant droite", couleur: COULEURS.vert },
          { cle: "tRG", libelle: "arrière gauche", couleur: COULEURS.orange }, { cle: "tRD", libelle: "arrière droite", couleur: COULEURS.rouge }],
          lignesY: [{ y: GOMMES[X.voiture().pneu].tOpt, libelle: "température idéale", couleur: COULEURS.vert }] }),
      },
      {
        id: "usure", titre: "En course : usure des pneus tour après tour", live: true,
        aide: "Usure en fin de tour (points) ; le dernier point est l'usure actuelle. Le seuil d'arrêt est en rouge.",
        dessiner: ([c], { X }) => {
          const co = X.course(), v = X.voiture();
          const x = co.tours.map((t) => t.numero), y = co.tours.map((t) => t.usurePneu * 100);
          x.push(co.etats[0].tourCourant - 1 + (co.etats[0].distTour / X.piste.L)); y.push(v.usurePneu * 100);
          tracer(c, { series: [{ x, y, couleur: COULEURS.bleu, marques: true, libelle: "usure" }], ymin: 0, ymax: 100, xmin: 0, xmax: Math.max(co.nbTours, 2), xlabel: "tours", ylabel: "usure (%)",
            lignesY: [{ y: v.P.arret_usure, libelle: "seuil d'arrêt", couleur: COULEURS.rouge }] });
        },
      },
      {
        id: "arrets", titre: "Arrêts aux stands effectués", live: true, html: true,
        dessiner: ([el], { X }) => {
          const a = X.etat().arrets;
          el.innerHTML = a.length
            ? `<table class="tableau"><thead><tr><th>Tour</th><th>Motif</th><th>Avant</th><th>Après</th></tr></thead><tbody>${a.map((r) => `<tr><td>${r.tour}</td><td style="text-align:left">${r.motif}</td><td>${NOM_GOMME[r.avant]} ${Math.round(r.usure * 100)} %</td><td>${NOM_GOMME[r.apres]}</td></tr>`).join("")}</tbody></table>`
            : '<p class="vide">Aucun arrêt pour l\'instant.</p>';
        },
      },
    ],
  },

  // ---------------------------------------------------------------------------------------------------------- météo
  {
    id: "meteo", titre: "Météo : pluie et pneus intermédiaires", court: "Météo", sections: ["meteo"],
    resume: "L'eau change tout : une pellicule de quelques dixièmes de millimètre fait perdre aux slicks la moitié de leur adhérence. Les rainures des pneus intermédiaires et de pluie évacuent l'eau, au prix d'une adhérence moindre sur le sec. Choisir la gomme, c'est lire la météo.",
    notions: [
      "<b>Pellicule d'eau</b> : la pluie dépose h (mm) d'eau sur la piste, qui s'évacue (pente, caniveaux : débit ∝ h<sup>1,5</sup>) et s'évapore. L'équilibre dépend de l'intensité : environ 0,6 mm à 2 mm/h, 1,8 mm à 8 mm/h, 4,6 mm à 20 mm/h. Le tunnel, à l'abri, ne reçoit pas de pluie : il sèche en premier.",
      "<b>Adhérence sur l'eau</b> : elle chute comme 1/(1 + (h/h<sub>c</sub>)<sup>n</sup>), où h<sub>c</sub> est la hauteur d'eau qui la divise par deux : 0,5 mm pour un slick (pas de rainure), 4 mm pour une intermédiaire, 9 mm pour un pneu de pluie.",
      "<b>Aquaplanage</b> : au-delà de la vitesse critique v<sub>aq</sub> = v<sub>réf</sub>/√h, la gomme flotte sur l'eau (facteur supplémentaire 1/(1 + (v/v<sub>aq</sub>)<sup>4</sup>)). Plus il y a d'eau, plus la vitesse critique baisse.",
      "<b>Prix des rainures</b> : sur piste sèche, les gommes de pluie adhèrent moins (1,45 g pour l'intermédiaire, 1,25 g pour la pluie, contre 1,80 g pour le moyen) et, sans eau pour les refroidir, elles surchauffent et grillent (usure ×4 et ×7).",
      "<b>Eau et température</b> : l'eau de pluie (15 °C) refroidit les pneus : leur fenêtre idéale est plus basse (intermédiaire 55 °C, pluie 45 °C).",
      "<b>Le pilote</b> : s'il « voit » la pluie, il mesure l'eau sous la voiture et sur les 150 m devant et réduit sa prudence en conséquence ; il s'arrête changer de pneus quand la moyenne de l'eau franchit un seuil (avec hystérésis). Sinon il ne découvre la perte d'adhérence que par l'estimation d'adhérence, en glissant.",
      "<b>Accélération de la météo</b> : une piste met une demi-heure à sécher ; l'accélération ×10 la fait sécher en 3 minutes de course.",
    ],
    experiences: [
      "Pluie 8 mm/h dès le début, départ sur pneus moyens, avec puis sans changement de pneus selon la météo : combien de temps perd-on ? Combien de contacts ?",
      "Eau au départ 1 mm sur pneus moyens, puis intermédiaires, puis pluie : quelle gomme est la plus rapide à 1 mm ? à 3 mm ? Comparez avec la figure « Adhérence selon l'eau ».",
      "Désactivez « Le pilote voit la pluie et l'eau » : que devient la prudence au début de l'averse ? Regardez la courbe estimée par le pilote sur la page Vitesse.",
      "Averse de 90 s avec accélération ×10 puis piste qui sèche : à quel moment le pilote repasse-t-il aux slicks ? Ses intermédiaires ont-elles souffert ?",
      "Observez le tunnel sur la figure de l'eau le long du tour : pourquoi la piste y est-elle plus sèche ? Que change-t-il à la sortie, à 200 km/h ?",
      "Départ sur intermédiaires sur piste sèche : quelle usure après 3 tours ?",
    ],
    figures: [
      {
        id: "gripEau", titre: "Adhérence selon la hauteur d'eau", labo: true,
        aide: "Adhérence de chaque gomme neuve (g) selon la hauteur d'eau, à 110 km/h. Les slicks s'effondrent dès 0,3 à 0,5 mm ; l'intermédiaire domine entre ~0,2 et ~2 mm ; au-delà, la gomme de pluie.",
        dessiner: ([c]) => {
          const h = []; for (let x = 0; x <= 8.001; x += 0.1) h.push(x);
          const mk = (g, v) => h.map((x) => GOMMES[g].mu * Voiture.adherenceEau(x, v, g));
          tracer(c, { series: [
            { x: h, y: mk("moyen", 30), couleur: "#d9a400", libelle: "slick (moyen)" },
            { x: h, y: mk("inter", 30), couleur: GOMMES.inter.couleur, libelle: "intermédiaire" },
            { x: h, y: mk("pluie", 30), couleur: GOMMES.pluie.couleur, libelle: "pluie" },
          ], xlabel: "hauteur d'eau (mm)", ylabel: "adhérence (g)", ymin: 0, ymax: 2 });
          return "À 0 mm : moyen 1,80 g, intermédiaire 1,45 g, pluie 1,25 g. À 1 mm : moyen " + fr(1.8 * Voiture.adherenceEau(1, 30, "moyen"), 2) + " g, intermédiaire " + fr(1.45 * Voiture.adherenceEau(1, 30, "inter"), 2) + " g, pluie " + fr(1.25 * Voiture.adherenceEau(1, 30, "pluie"), 2) + " g.";
        },
      },
      {
        id: "aqua", titre: "Aquaplanage : vitesse critique", labo: true,
        aide: "Vitesse au-delà de laquelle la gomme perd en plus son adhérence en flottant (facteur 1/(1 + (v/vaq)⁴), 0,5 à vaq), selon la hauteur d'eau.",
        dessiner: ([c]) => {
          const h = []; for (let x = 0.2; x <= 8.001; x += 0.1) h.push(x);
          const mk = (g) => h.map((x) => (({ slick: 50, inter: 80, pluie: 100 })[g] / Math.sqrt(x)) * 3.6);
          tracer(c, { series: [
            { x: h, y: mk("slick"), couleur: "#d9a400", libelle: "slick" },
            { x: h, y: mk("inter"), couleur: GOMMES.inter.couleur, libelle: "intermédiaire" },
            { x: h, y: mk("pluie"), couleur: GOMMES.pluie.couleur, libelle: "pluie" },
          ], xlabel: "hauteur d'eau (mm)", ylabel: "vitesse critique (km/h)", ymin: 0, ymax: 400 });
          return "Avec 3 mm d'eau, un slick flotte dès 104 km/h, une pluie à 208 km/h : les lignes droites du port restent dangereuses.";
        },
      },
      {
        id: "pluieTemps", titre: "Pluie et pellicule d'eau dans le temps", labo: true,
        aide: "Hauteur d'eau sur une case de piste à l'air libre selon le temps (réglages de pluie ci-contre, accélération comprise : le temps est celui de la course). Lissage de l'intensité sur une minute météo.",
        dessiner: ([c], { p }) => {
          const vit = Math.max(1, p.meteo_vitesse || 1), tFin = Math.max(600, ((p.pluie_debut || 0) + (p.pluie_duree > 0 ? p.pluie_duree : 600) + 1800)) / vit;
          const t = [], h = [], I = []; let hh = p.eau_depart || 0, ii = 0;
          const dt = tFin / 400, dm = dt * vit;
          for (let k = 0; k <= 400; k++) {
            const tm = k * dm, cible = p.pluie_intensite > 0 && tm >= p.pluie_debut && (!(p.pluie_duree > 0) || tm < p.pluie_debut + p.pluie_duree) ? p.pluie_intensite : 0;
            t.push(k * dt); h.push(hh); I.push(ii);
            ii += (cible - ii) * (1 - Math.exp(-dm / 60));
            hh = Math.max(0, hh + (ii / 3600 - 1.2e-3 * Math.pow(hh, 1.5) - (hh > 0 ? 1.5e-4 * ((p.pert_temp_piste ?? 35) / 35) : 0)) * dm);
          }
          tracer(c, { series: [{ x: t, y: h, couleur: COULEURS.bleu, libelle: "eau (mm)" }, { x: t, y: I.map((x) => x / 10), couleur: COULEURS.gris, libelle: "pluie (÷10 : mm/h)", tirets: true }],
            xlabel: "temps de course (s)", ylabel: "mm", ymin: 0,
            lignesY: [{ y: p.meteo_seuil_inter, libelle: "seuil pluie", couleur: COULEURS.orange }, { y: p.meteo_seuil_sec, libelle: "seuil sec", couleur: COULEURS.vert }] });
          return p.pluie_intensite > 0 ? `Pluie de ${fr(p.pluie_intensite, 0)} mm/h : eau d'équilibre ≈ ${fr(Math.pow(p.pluie_intensite / 3600 / 1.2e-3, 2 / 3), 1)} mm.` : "Temps sec : réglez « Intensité de la pluie » pour voir l'averse.";
        },
      },
      {
        id: "eauPiste", titre: "En course : eau le long du tour", live: true, hauteur: 190,
        aide: "Hauteur d'eau en chaque point du tour (cases de 10 m). Le tunnel (gris) est à l'abri ; la trajectoire sèche plus vite, car les pneus chassent l'eau à chaque passage. Trait vertical : la voiture.",
        dessiner: ([c], { X }) => {
          const m = X.course().meteo, x = [], y = [];
          for (let i = 0; i < m.n; i++) { x.push((i + 0.5) * m.dc); y.push(m.h[i]); }
          const T = X.piste.tunnel;
          tracer(c, { series: [{ x, y, couleur: COULEURS.bleu, libelle: "eau (mm)" }], xmin: 0, xmax: X.piste.L, ymin: 0, ymax: Math.max(1, ...y) * 1.1, xlabel: "abscisse (m)", ylabel: "mm",
            bandes: T ? [{ x0: T.debut, x1: T.fin }] : undefined, lignesX: [{ x: X.voiture().s, libelle: "voiture", couleur: COULEURS.rouge }] });
        },
      },
      {
        id: "eauTemps", titre: "En course : eau sous la voiture et adhérence due à l'eau", live: true, canvases: 2, hauteur: 170,
        aide: "60 dernières secondes. En haut : hauteur d'eau sous la voiture (le tunnel est sec). En bas : facteur d'adhérence dû à l'eau (1 : piste sèche), vitesse comprise : l'aquaplanage fait chuter la courbe sur les lignes droites.",
        dessiner: ([c1, c2], { X }) => {
          oscillo(c1, X.trace(), { duree: 60, ylabel: "mm", ymin: 0, courbes: [{ cle: "eau", libelle: "eau sous la voiture", couleur: COULEURS.bleu }] });
          oscillo(c2, X.trace(), { duree: 60, ylabel: "facteur", ymin: 0, ymax: 1.05, courbes: [{ cle: "gripEau", libelle: "adhérence due à l'eau", couleur: COULEURS.vert }, { cle: "adhEst", libelle: "estimée par le pilote", couleur: COULEURS.orange }] });
        },
      },
    ],
  },

  // ---------------------------------------------------------------------------------------------------------- tactique
  {
    id: "carburant", titre: "Carburant", court: "Carburant", sections: ["carburant"],
    resume: "Le carburant est une masse qui s'allège en roulant, et une réserve d'énergie qu'il faut gérer : trop peu, c'est la panne sèche ; trop, c'est une voiture plus lourde, donc plus lente.",
    notions: [
      "<b>Consommation</b> : le débit est proportionnel à la puissance mécanique fournie, divisée par le rendement thermique du moteur (50 %) et par le pouvoir calorifique du carburant (43 MJ/kg). Au ralenti, un petit débit subsiste ; le règlement plafonne le débit à 100 kg/h. Résultat : environ 1,3 kg par tour à Monaco, bien moins que sur un circuit rapide.",
      "<b>Masse et performance</b> : la voiture pèse 800 kg à vide, plus le carburant. Une voiture plus lourde accélère moins, freine plus longtemps, et demande plus d'adhérence en virage (l'appui aérodynamique ne dépend pas de la masse). Le pilote connaît sa masse : il en tient compte dans son plan de vitesse.",
      "<b>Stratégie</b> : la quantité embarquée est un compromis. Avec 100 kg au départ, la voiture est lente au début et s'allège de 1,3 kg par tour ; avec juste le nécessaire, elle est rapide mais n'a aucune marge.",
      "<b>Économie</b> : si le carburant restant ne suffit pas (d'après la consommation du dernier tour), le pilote lève le pied. Il plafonne l'accélérateur au prorata du déficit : une boucle de régulation lente, qui ne s'active qu'à partir du deuxième tour.",
      "<b>Panne sèche</b> : sans carburant, le moteur ne fournit plus de puissance ; la voiture ralentit, s'arrête et abandonne.",
    ],
    experiences: [
      "Comparez 100 kg de carburant au départ et le nécessaire (0), sur 5 tours : de combien le premier tour est-il plus lent ? L'écart se réduit-il d'un tour à l'autre ?",
      "Mettez 5 kg sur 5 tours, avec puis sans « Économiser le carburant » : la voiture finit-elle ? À quel prix en temps ?",
      "Mesurez la consommation par tour (figure) avec une agressivité du pilote de 0,3, puis de 1 (page « Freinage ») : le freinage tardif consomme-t-il plus ?",
    ],
    figures: [
      {
        id: "carb-tours", titre: "En course : carburant restant tour après tour", live: true,
        aide: "Carburant restant en fin de tour (points) ; le dernier point est le carburant actuel. La pente est la consommation par tour.",
        dessiner: ([c], { X }) => {
          const co = X.course(), v = X.voiture();
          const x = [0], y = [v.carburantDepart];
          for (const t of co.tours) { x.push(t.numero); y.push(t.carburant); }
          x.push(co.etats[0].tourCourant - 1 + (co.etats[0].distTour / X.piste.L)); y.push(v.carburant);
          tracer(c, { series: [{ x, y, couleur: COULEURS.bleu, marques: true, libelle: "carburant restant" }], ymin: 0, xmin: 0, xmax: Math.max(co.nbTours, 2), xlabel: "tours", ylabel: "carburant (kg)" });
        },
      },
      {
        id: "carb-live", titre: "En course : carburant restant", live: true, canvases: 1, hauteur: 150,
        aide: "60 dernières secondes : masse de carburant.",
        dessiner: ([c], { X }) => oscillo(c, X.trace(), { duree: 60, ylabel: "kg", courbes: [{ cle: "carburant", libelle: "carburant restant", couleur: COULEURS.orange }] }),
      },
    ],
  },
  {
    id: "tactique", titre: "Tactique de course", court: "Tactique", sections: ["tactique"],
    resume: "Des règles « si… alors… » modifient le comportement selon l'état de la voiture et de la course : le niveau le plus haut de la programmation.",
    notions: [
      "<b>Système à événements</b> : contrairement aux asservissements (continus), les règles évaluent des conditions (seuil d'usure, tours restants) et changent un paramètre : ici la <i>prudence</i>, c'est-à-dire la fraction d'adhérence que la voiture accepte de solliciter.",
      "<b>Hystérésis et priorités</b> : les règles se cumulent (économie puis attaque finale). Veillez aux cas où deux règles se contredisent.",
    ],
    experiences: [
      "Programmez une attaque sur les 3 derniers tours avec un supplément de 0,08 : le gain compense-t-il l'usure ?",
      "Économisez les pneus dès 30 % d'usure avec une réduction de 0,1 : quel effet sur le temps moyen ?",
    ],
    figures: [
      { id: "regles", titre: "Règles et état courant", live: true, html: true, dessiner: ([el], { X }) => { el.innerHTML = tableRegles(X); } },
      {
        id: "prud", titre: "Prudence effective en fin de tour", live: true,
        aide: "Fraction d'adhérence que la voiture accepte de solliciter, selon le tour.",
        dessiner: ([c], { X }) => {
          const co = X.course(), v = X.voiture();
          const x = co.tours.map((t) => t.numero), y = co.tours.map((t) => t.prudence);
          tracer(c, { series: [{ x, y, couleur: COULEURS.violet, marques: true, escalier: false, libelle: "prudence" }], ymin: 0.6, ymax: 1.1, xmin: 0, xmax: Math.max(co.nbTours, 2), xlabel: "tours", ylabel: "prudence",
            lignesY: [{ y: v.P.prudence, libelle: "réglage de base", couleur: COULEURS.gris }] });
        },
      },
    ],
  },

  // ---------------------------------------------------------------------------------------------------------- conditions
  {
    id: "conditions", titre: "Épreuve et perturbations", court: "Perturbations", sections: ["epreuve", "pert_capteurs", "pert_milieu", "pert_voiture"],
    resume: "L'ingénieur ne choisit pas les conditions de course : il doit rendre le pilote robuste. Cette page fixe les perturbations qui s'appliquent en course.",
    notions: [
      "<b>Perturbation</b> : toute influence extérieure qui éloigne le comportement du modèle (bruit, défaut d'étalonnage, retard, vent, adhérence variable, masse). Un bon asservissement la <b>rejette</b>.",
      "<b>Robustesse</b> : un réglage optimal sur piste sèche peut être mauvais dès que les conditions changent. On cherche des gains qui conviennent à toute la plage de perturbations attendue.",
      "<b>Reproductibilité</b> : la graine fixe tous les tirages au sort. Avec la même graine, deux réglages subissent exactement les mêmes perturbations : leur comparaison est équitable.",
      "<b>Retard</b> : il ajoute un déphasage qui peut rendre instable une boucle bien réglée sans retard.",
    ],
    experiences: [
      "Activez la « Voiture fantôme » (section Épreuve), enregistrez, puis choisissez « Fantôme » dans la barre sous les pages : changez un seul réglage (par exemple les pneus ou la répartition du freinage) et comparez les deux voitures sur la page Course (écart en direct, tableau des tours, profils de vitesse). Les perturbations de la piste sont les mêmes pour les deux : seule la voiture change.",
      "Mesurez la robustesse : tour avec bruit 0,3 m ; puis activez le lissage 3 (page « Capteurs »).",
      "Un retard de 100 ms avec les réglages par défaut : que se passe-t-il à Sainte-Dévote ? Comment adapter Kp et Kd ?",
      "Une zone glissante de 50 % dans la chicane : le pilote la voit-il venir ? Que faudrait-il programmer ?",
    ],
    figures: [
      {
        id: "zone", titre: "Plan : zone glissante", labo: true, hauteur: 300,
        aide: "Portion de la piste où l'adhérence est réduite (en rouge), à partir de la ligne de départ (carré noir).",
        dessiner: ([c], { p, X }) => { dessinerZone(c, X, p); },
      },
      {
        id: "adh-live", titre: "En course : adhérence et vent subis", live: true, canvases: 2, hauteur: 170,
        aide: "60 dernières secondes : adhérence totale des pneus (usure, perturbations) et vent de face.",
        dessiner: ([c1, c2], { X }) => {
          oscillo(c1, X.trace(), { duree: 60, ymin: 0.4, ymax: 1.1, ylabel: "adhérence relative", courbes: [{ cle: "gripTotal", libelle: "adhérence (1 = pneus neufs, piste sèche)", couleur: COULEURS.vert }, { cle: "adhEst", libelle: "adhérence estimée par le pilote (page « Vitesse »)", couleur: COULEURS.bleu }] });
          oscillo(c2, X.trace(), { duree: 60, ylabel: "m/s", courbes: [{ cle: "vent", libelle: "vent de face (+) ou arrière (−)", couleur: COULEURS.violet }] });
        },
      },
      { id: "actives", titre: "Perturbations en vigueur dans la course", live: true, html: true, dessiner: ([el], { X }) => { el.innerHTML = listePerturbations(X); } },
    ],
  },

  // ---------------------------------------------------------------------------------------------------------- essais
  {
    id: "essais", titre: "Essais : comparer les réglages", court: "Essais", sections: [],
    resume: "Chaque course terminée est conservée avec ses réglages et ses perturbations : régler, essayer, comparer.",
    html: () => '<div id="essais-contenu"></div>',
  },

  // ---------------------------------------------------------------------------------------------------------- vocabulaire
  {
    id: "vocabulaire", titre: "Vocabulaire", court: "Vocabulaire", sections: [],
    resume: "Les mots de l'automatique utilisés dans les pages d'étude.",
    html: () => VOCABULAIRE,
  },
];

// ----------------------------------------------------------------------------------------------------------------------------------
// Plan du circuit : tracé (secteurs en couleur), numéros et noms des virages, tunnel, ligne d'arrivée, voie des stands, voiture
// ----------------------------------------------------------------------------------------------------------------------------------
// s : abscisse sur le tour (m) ; dir : côté où écrire le nom (vecteur est/nord) ; n : numéro(s) du ou des virages
const LIEUX = [
  { n: "1", nom: "Sainte-Dévote", s: 184, dir: [-1, -0.3], note: "freinage à angle droit après la ligne de départ" },
  { n: "2", nom: "Beau Rivage", s: 280, dir: [-1, 0.2], note: "montée rapide" },
  { n: "3", nom: "Massenet", s: 849, dir: [-1, 0.3], note: "long gauche avant la place" },
  { n: "4", nom: "Casino", s: 880, dir: [1, -0.3], note: "droite devant le Casino de Monte-Carlo" },
  { n: "5", nom: "Mirabeau Haute", s: 1061, dir: [-1, 0.6], note: "" },
  { n: "6", nom: "Épingle du Fairmont", s: 1162, dir: [-0.8, -1], note: "anciennement Loews / Grand Hôtel, le virage le plus lent de la F1" },
  { n: "7", nom: "Mirabeau Bas", s: 1238, dir: [0.2, 1], note: "" },
  { n: "8", nom: "Portier", s: 1284, dir: [1, 0.4], note: "entrée du tunnel" },
  { n: "9", nom: "Tunnel", s: 1470, dir: [1, 0.3], note: "courbe rapide sous le Fairmont" },
  { n: "10-11", nom: "Nouvelle Chicane", s: 1700, dir: [0.2, -1], note: "gros freinage à la sortie du tunnel" },
  { n: "12", nom: "Tabac", s: 2134, dir: [1, 0.5], note: "" },
  { n: "13-14", nom: "Louis Chiron", s: 2205, dir: [1, 0], note: "entrée de la Piscine" },
  { n: "15-16", nom: "Chicane de la Piscine", s: 2296, dir: [1, -0.2], note: "" },
  { n: "17-18", nom: "La Rascasse", s: 2651, dir: [1, 0.5], note: "" },
  { n: "19", nom: "Antony Noghès", s: 2737, dir: [0, -1], note: "retour sur la ligne droite des stands" },
];
const SECTEURS = [{ nom: "Secteur 1", a: 0, b: 990, c: "#2f6fdf" }, { nom: "Secteur 2", a: 990, b: 1790, c: "#e0801f" }, { nom: "Secteur 3", a: 1790, b: 1e9, c: "#2e9e5b" }];

function dessinerPlan(el, X) {
  const piste = X.piste, v = X.voiture();
  if (!el.dataset.pret) {
    el.dataset.pret = "1";
    const N = piste.n, L = piste.L;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < N; i++) { x0 = Math.min(x0, piste.x[i]); x1 = Math.max(x1, piste.x[i]); y0 = Math.min(y0, piste.y[i]); y1 = Math.max(y1, piste.y[i]); }
    const m = 95;
    x0 -= m + 25; x1 += m; y0 -= 75; y1 += 40;
    el.cadre = { x0, y1 };
    const px = (x) => (x - x0).toFixed(1), py = (y) => (y1 - y).toFixed(1);
    const chemin = (a, b) => {
      let d = "";
      for (let s = a; s <= Math.min(b, L); s += 4) { const p = piste.point(s); d += (d ? "L" : "M") + px(p.x) + " " + py(p.y); }
      return d;
    };
    let svg = `<svg id="plan-svg" class="plan-svg" viewBox="0 0 ${(x1 - x0).toFixed(0)} ${(y1 - y0).toFixed(0)}" role="img" aria-label="Plan du circuit de Monaco">`;
    svg += `<text class="plan-eau" x="${px(x0 + (x1 - x0) * 0.62)}" y="${py(y0 + (y1 - y0) * 0.35)}">Port Hercule</text>`;
    for (const sc of SECTEURS) svg += `<path d="${chemin(sc.a, sc.b)}" fill="none" stroke="${sc.c}" stroke-width="11" stroke-linecap="butt" stroke-linejoin="round"/>`;
    if (piste.tunnel) svg += `<path d="${chemin(piste.tunnel.debut, piste.tunnel.fin)}" fill="none" stroke="#1c1d21" stroke-width="5" stroke-dasharray="9 7"/>`;
    // voie des stands
    const S = piste.stands;
    if (S) {
      let d = "";
      for (let k = 0; k < S.n; k++) d += (k ? "L" : "M") + px(S.x[k]) + " " + py(S.y[k]);
      svg += `<path d="${d}" fill="none" stroke="#8d949c" stroke-width="5" stroke-linejoin="round"/>`;
      const e = piste.point(S.s_entree), sa = piste.point(S.s_sortie), st = piste.point(piste.L - 5);
      const k0 = Math.round((piste.L - 5) / piste.pas) - S.i0;
      const stand = { x: S.x[Math.min(S.n - 1, Math.max(0, k0))], y: S.y[Math.min(S.n - 1, Math.max(0, k0))] };
      svg += `<circle cx="${px(stand.x)}" cy="${py(stand.y)}" r="5" fill="#ff9d1c" stroke="#fff" stroke-width="1.5"/>`;
      svg += `<text class="plan-pt" x="${px(stand.x + 14)}" y="${py(stand.y - 28)}" text-anchor="start">Stand</text>`;
      svg += `<text class="plan-pt" x="${px(e.x - 40)}" y="${py(e.y - 18)}" text-anchor="end">Entrée des stands</text>`;
      svg += `<text class="plan-pt" x="${px(sa.x - 14)}" y="${py(sa.y + 8)}" text-anchor="end">Sortie des stands</text>`;
    }
    // ligne de départ et d'arrivée
    const d0 = piste.point(0), nx = Math.cos(d0.cap), ny = -Math.sin(d0.cap);
    svg += `<line x1="${px(d0.x - nx * 11)}" y1="${py(d0.y - ny * 11)}" x2="${px(d0.x + nx * 11)}" y2="${py(d0.y + ny * 11)}" stroke="#111" stroke-width="3.5" stroke-dasharray="2.5 2.5"/>`;
    svg += `<text class="plan-pt" x="${px(d0.x - 24)}" y="${py(d0.y)}" text-anchor="end">Départ / arrivée</text>`;
    svg += `<text class="plan-pt" x="${px(d0.x - 24)}" y="${py(d0.y - 18)}" text-anchor="end" opacity=".7">Boulevard Albert 1er</text>`;
    // virages
    for (const l of LIEUX) {
      const p = piste.point(l.s), dist = 26, ax = p.x + l.dir[0] * dist, ay = p.y + l.dir[1] * dist;
      const ancre = l.dir[0] > 0.25 ? "start" : l.dir[0] < -0.25 ? "end" : "middle";
      svg += `<line x1="${px(p.x)}" y1="${py(p.y)}" x2="${px(ax)}" y2="${py(ay)}" stroke="#555" stroke-width="1"/>`;
      svg += `<circle cx="${px(p.x)}" cy="${py(p.y)}" r="${l.n.length > 2 ? 12.5 : 7.5}" fill="#fff" stroke="#222" stroke-width="1.4"/>`;
      svg += `<text class="plan-num" style="font-size:${l.n.length > 2 ? 7.5 : 9}px" x="${px(p.x)}" y="${(Number(py(p.y)) + 3).toFixed(1)}">${l.n}</text>`;
      svg += `<text class="plan-nom" x="${px(ax + (ancre === "start" ? 3 : ancre === "end" ? -3 : 0))}" y="${(Number(py(ay)) + (l.dir[1] > 0.5 ? -3 : l.dir[1] < -0.5 ? 12 : 4)).toFixed(1)}" text-anchor="${ancre}">${l.nom}</text>`;
    }
    svg += `<circle id="plan-voiture" r="7" fill="#d8232a" stroke="#fff" stroke-width="2" cx="0" cy="0"/>`;
    svg += "</svg>";
    const leg = SECTEURS.map((sc) => `<span><i style="background:${sc.c}"></i>${sc.nom}</span>`).join("") + '<span><i class="tun"></i>Tunnel</span><span><i style="background:#8d949c"></i>Voie des stands</span>';
    const tab = (a, b) => LIEUX.filter((l) => l.s >= a && l.s < b).map((l) => `<li><b>${l.n}</b> ${l.nom}${l.note ? ` <span>— ${l.note}</span>` : ""}</li>`).join("");
    const parSecteur = SECTEURS.map((sc, k) => `<div><h3 style="border-color:${sc.c}">${sc.nom}${["", " — descente vers le port et le tunnel", " — le port et la Rascasse"][k] || " — montée vers le Casino"}</h3><ul>${tab(sc.a, sc.b)}</ul></div>`);
    el.innerHTML = `<div class="plan-legende">${leg}</div><div class="plan-corps">${svg}<div class="plan-liste">${parSecteur.join("")}</div></div>`;
  }
  const c = el.querySelector("#plan-voiture");
  if (c && v) {
    const cad = el.cadre;
    c.setAttribute("cx", (v.x - cad.x0).toFixed(1));
    c.setAttribute("cy", (cad.y1 - v.y).toFixed(1));
  }
}

// ----------------------------------------------------------------------------------------------------------------------------------
// Vocabulaire
// ----------------------------------------------------------------------------------------------------------------------------------
const VOCABULAIRE = `
<dl class="glossaire">
  <dt>Consigne</dt><dd>Valeur que le système doit atteindre (angle de volant, vitesse).</dd>
  <dt>Erreur</dt><dd>Écart entre la consigne et la mesure : c'est ce que le régulateur cherche à annuler.</dd>
  <dt>Boucle fermée</dt><dd>La commande dépend de la mesure du résultat. Elle rejette les perturbations, au risque d'instabilité.</dd>
  <dt>Dépassement, temps de réponse</dt><dd>Qualité d'une réponse à un échelon de consigne.</dd>
  <dt>Erreur statique</dt><dd>Écart qui subsiste en régime établi ; l'action intégrale l'annule.</dd>
  <dt>Saturation</dt><dd>Limite physique d'un actionneur (vitesse de braquage, accélérateur 0-1).</dd>
  <dt>Retard</dt><dd>Délai entre mesure et action ; réduit la marge de stabilité.</dd>
  <dt>Robustesse</dt><dd>Aptitude à bien fonctionner malgré les perturbations et les erreurs de modèle.</dd>
</dl>
`;

// ----------------------------------------------------------------------------------------------------------------------------------
// Schéma-bloc
// ----------------------------------------------------------------------------------------------------------------------------------
const SYSTEME = `
<div class="deux-col arch">
<div>
<svg class="schema syst" viewBox="0 0 990 455" role="img" aria-label="Schéma général : pilote, voiture, trajectoire, perspective">
  <defs><marker id="fg" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker></defs>
  <g class="flux">
    <path d="M240,115 H680"/><path d="M240,145 H680"/><path d="M240,175 H680"/>
    <path d="M790,200 V260"/>
    <path d="M680,305 H240"/>
    <path d="M140,260 V200"/>
    <path d="M140,59 V90"/>
    <path d="M790,395 V350"/>
  </g>
  <g class="blocs">
    <a href="#architecture"><rect x="40" y="90" width="200" height="110" rx="8"/><text x="140" y="140">Pilote</text><text x="140" y="160" class="pt">décide et commande</text></a>
    <a href="#architecture"><rect x="680" y="90" width="220" height="110" rx="8" class="env"/><text x="790" y="140">Voiture</text><text x="790" y="160" class="pt">mécanique, pneus, freins</text></a>
    <rect x="680" y="260" width="220" height="90" rx="8" class="env"/><text x="790" y="301">Trajectoire et position</text><text x="790" y="321" class="pt">cap, vitesse, place sur la piste</text>
    <a href="#capteurs"><rect x="40" y="260" width="200" height="90" rx="8" class="env"/><text x="140" y="301">Perspective</text><text x="140" y="321" class="pt">vue par le pilote</text></a>
    <a href="#tactique"><rect x="40" y="15" width="200" height="44" rx="22" class="sec"/><text x="140" y="42">Consignes et règles</text></a>
    <rect x="680" y="395" width="220" height="44" rx="22" class="sec"/><text x="790" y="422">Géométrie et état de la piste</text>
  </g>
  <g class="etiq">
    <text x="460" y="108">volant</text><text x="460" y="138">pédales (accélérateur, frein)</text><text x="460" y="168">rapport de vitesse</text>
    <text x="840" y="235">mouvement</text>
    <text x="460" y="297">position et cap</text>
    <text x="205" y="235">image de la route</text>
  </g>
</svg>
</div>
<div>
<h3>Lecture du schéma</h3>
<ul>
<li>Le <b>pilote</b> agit sur la voiture par le <b>volant</b>, les <b>pédales</b> et le <b>rapport de vitesse</b>.</li>
<li>La voiture, soumise à la <b>géométrie et à l'état de la piste</b>, a une <b>trajectoire</b> et une <b>position</b>.</li>
<li>La <b>perspective</b> est ce que le pilote voit de la route : c'est sa seule information.</li>
<li>Les <b>consignes et règles</b> (tactique, arrêts) sont données au pilote.</li>
</ul>
</div>
</div>`;

const ARCHITECTURE = `
<div class="deux-col arch">
<div>
<h3>Le pilote automatique, vu comme un système bouclé</h3>
<svg class="schema" viewBox="155 0 1040 505" role="img" aria-label="Schéma-bloc du pilote automatique">
  <defs><marker id="fl" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker></defs>
  <g class="cadre"><a href="#systeme"><rect x="170" y="70" width="620" height="300" rx="12"/><text x="188" y="91" style="text-anchor:start">Pilote</text></a></g>
  <g class="liens">
    <path d="M300,230 H320"/>
    <path d="M440,230 H460 V130 H480"/><path d="M440,230 H480"/>
    <path d="M610,130 H630"/><path d="M610,230 H630"/>
    <path d="M545,260 V320 H630"/>
    <path d="M760,130 H900 V195 H980"/><path d="M760,230 H980"/><path d="M760,320 H900 V265 H980"/>
    <path d="M1000,290 V480 H245 V262"/>
    <path d="M1060,114 V168"/>
    <path d="M400,400 V372"/>
  </g>
  <g class="blocs">
    <a href="#capteurs"><rect x="190" y="200" width="110" height="60" rx="8"/><text x="245" y="225">Capteurs</text><text x="245" y="243" class="pt">perspective</text></a>
    <a href="#capteurs"><rect x="320" y="200" width="120" height="60" rx="8"/><text x="380" y="225">Traitement</text><text x="380" y="243" class="pt">lissage, courbure</text></a>
    <a href="#predictif"><rect x="480" y="100" width="130" height="60" rx="8"/><text x="545" y="125">Pilote prédictif</text><text x="545" y="143" class="pt">angle de volant</text></a>
    <a href="#direction"><rect x="630" y="100" width="130" height="60" rx="8"/><text x="695" y="125">Colonne</text><text x="695" y="143" class="pt">asservissement</text></a>
    <a href="#vitesse"><rect x="480" y="200" width="130" height="60" rx="8"/><text x="545" y="225">Plan de vitesse</text><text x="545" y="243" class="pt">virages, freinage</text></a>
    <a href="#vitesse"><rect x="630" y="200" width="130" height="60" rx="8"/><text x="695" y="225">Régulateur PI</text><text x="695" y="243" class="pt">gaz, frein</text></a>
    <a href="#vitesse"><rect x="630" y="290" width="130" height="60" rx="8"/><text x="695" y="315">Rapport de vitesse</text><text x="695" y="333" class="pt">selon le régime moteur</text></a>
    <rect x="980" y="170" width="160" height="120" rx="8" class="env"/><text x="1060" y="225">Voiture</text><text x="1060" y="243" class="pt">mécanique,</text><text x="1060" y="259" class="pt">pneus, freins</text>
    <rect x="940" y="70" width="220" height="44" rx="22" class="sec"/><text x="1050" y="97">Géométrie et état de la piste</text>
    <a href="#tactique"><rect x="300" y="400" width="200" height="44" rx="22" class="sec"/><text x="400" y="427">Consignes et règles</text></a>
    <a href="#freinage"><rect x="530" y="404" width="130" height="36" rx="8" class="sec"/><text x="595" y="427">Freinage (réglage)</text></a>
    <a href="#pneus"><rect x="680" y="404" width="130" height="36" rx="8" class="sec"/><text x="745" y="427">Pneus, stands</text></a>
  </g>
  <g class="etiq">
    <text x="850" y="122">volant</text><text x="895" y="222">pédales (accélérateur, frein)</text><text x="850" y="312">rapport de vitesse</text>
    <text x="620" y="472">trajectoire et position</text>
  </g>
  <g class="perturbations">
    <a href="#conditions"><g><rect x="190" y="100" width="140" height="44" rx="14"/><text x="260" y="119">⚡ bruit, décalage</text><text x="260" y="135">pertes de mesure</text></g><path d="M260,144 V198"/></a>
    <a href="#conditions"><g><rect x="820" y="50" width="120" height="44" rx="14"/><text x="880" y="69">⚡ retard de</text><text x="880" y="85">la commande</text></g><path d="M880,94 V128"/></a>
    <a href="#conditions"><g><rect x="1020" y="345" width="160" height="44" rx="14"/><text x="1100" y="364">⚡ bosses, couple, vent</text><text x="1100" y="380">adhérence, masse</text></g><path d="M1100,345 V292"/></a>
  </g>
</svg>
<p class="legende-schema"><i class="env"></i> milieu et mécanique &nbsp; <i class="pilote"></i> blocs du pilote (programmables) &nbsp; <i class="pert"></i> perturbations</p>
</div>
<div>
<h3>Votre rôle d'ingénieur de course</h3>
<ol>
  <li><b>Modéliser</b> : ce que la voiture peut faire (adhérence, freinage) et ce que le pilote en suppose (page « Vitesse »).</li>
  <li><b>Régler les boucles</b> : direction (page « Direction ») et vitesse (page « Vitesse ») ; on lit la réponse en laboratoire avant d'aller en piste.</li>
  <li><b>Programmer la décision</b> : trajectoire, freinage, pneus, tactique.</li>
  <li><b>Mettre à l'épreuve</b> : appliquer des perturbations (page « Perturbations ») et vérifier la robustesse.</li>
  <li><b>Comparer</b> : chaque course est conservée (page « Essais »).</li>
</ol>
</div>
</div>`;

// ----------------------------------------------------------------------------------------------------------------------------------
// Figures personnalisées
// ----------------------------------------------------------------------------------------------------------------------------------
function dessinerMPC(canvas, X) {
  const { g, w, h } = preparer(canvas);
  g.clearRect(0, 0, w, h);
  g.fillStyle = css("--surface"); g.fillRect(0, 0, w, h);
  const e = X.etat(), v = X.voiture();
  g.font = "12px system-ui, sans-serif"; g.fillStyle = css("--texte-2");
  const m = e.commande?.mpc;
  if (!e.capteurs || !m) { g.fillText("Le pilote prédictif n'est pas actif : choisissez « prédictif » pour « Pilote de la direction ».", 10, 20); return; }
  const mes = e.capteurs.points;
  let xmax = 0, ymax = 0;
  for (const q of mes) { xmax = Math.max(xmax, q.gx, q.dx, ...m.chemin.map((c) => c[0])); ymax = Math.max(ymax, Math.abs(q.gy), Math.abs(q.dy)); }
  const prof = Math.max(30, Math.min(120, xmax * 1.05));
  const k = Math.min((h - 36) / prof, (w / 2 - 10) / Math.max(10, ymax));
  const O = (fx, fy) => [w / 2 + fy * k, h - 18 - fx * k];
  g.strokeStyle = css("--bord");
  for (let d = 20; d <= prof; d += 20) { const [, y] = O(d, 0); g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); g.fillText(`${d} m`, 4, y - 3); }
  const trace = (liste, couleur, ep, points) => {
    g.strokeStyle = couleur; g.fillStyle = couleur; g.lineWidth = ep; g.beginPath();
    liste.forEach(([x, y], i) => { const [px, py] = O(x, y); i ? g.lineTo(px, py) : g.moveTo(px, py); });
    g.stroke();
    if (points) for (const [x, y] of liste) { const [px, py] = O(x, y); g.beginPath(); g.arc(px, py, 3, 0, 7); g.fill(); }
  };
  trace(mes.map((q) => [q.gx, q.gy]), css("--texte-3"), 4);
  trace(mes.map((q) => [q.dx, q.dy]), css("--texte-3"), 4);
  g.setLineDash([6, 4]); trace(m.ref, COULEURS.vert, 2); g.setLineDash([]);
  trace([[0, 0], ...m.chemin], COULEURS.orange, 2.5, true);
  g.fillStyle = COULEURS.rouge; g.fillRect(w / 2 - 5, h - 36, 10, 24);
  g.fillStyle = css("--texte-2");
  g.fillText(`coût de la meilleure suite de volants : ${fr(m.cout, 1)} · volant demandé ${fr(e.commande.volant * 57.3, 1)}° · vitesse ${fr(v.v * 3.6, 0)} km/h`, 6, 14);
}

function dessinerRadar(canvas, X) {
  const { g, w, h } = preparer(canvas);
  g.clearRect(0, 0, w, h);
  g.fillStyle = css("--surface"); g.fillRect(0, 0, w, h);
  const e = X.etat(), v = X.voiture();
  if (!e.capteurs) return;
  const mes = e.capteurs.points;
  const vrai = mesurerBords(X.piste, v, { ...v.P, pert_bruit: 0, pert_biais: 0 }).points;
  const prof = Math.min(mes[mes.length - 1].s, 150);
  const k = (h - 36) / prof;
  const O = (fx, fy) => [w / 2 + fy * k, h - 18 - fx * k];
  g.font = "11px system-ui, sans-serif"; g.strokeStyle = css("--bord"); g.fillStyle = css("--texte-2");
  for (let d = 20; d <= prof; d += 20) { const [, y] = O(d, 0); g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); g.fillText(`${d} m`, 4, y - 3); }
  const ligne = (liste, cle, couleur, ep, points) => {
    g.strokeStyle = couleur; g.lineWidth = ep; g.beginPath();
    let premier = true;
    for (const q of liste) { if (q.s > prof) break; const [x, y] = O(q[cle + "x"], q[cle + "y"]); premier ? g.moveTo(x, y) : g.lineTo(x, y); premier = false; }
    g.stroke();
    if (points) {
      g.fillStyle = couleur;
      for (const q of liste) { if (q.s > prof) break; const [x, y] = O(q[cle + "x"], q[cle + "y"]); g.beginPath(); g.arc(x, y, 2.6, 0, 7); g.fill(); }
    }
  };
  ligne(vrai, "g", css("--texte-3"), 5, false); ligne(vrai, "d", css("--texte-3"), 5, false);
  ligne(mes, "g", COULEURS.bleu, 1.5, true); ligne(mes, "d", COULEURS.orange, 1.5, true);
  if (e.commande?.visee) { const [x, y] = O(e.commande.visee.x, e.commande.visee.y); g.fillStyle = COULEURS.vert; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); g.strokeStyle = COULEURS.vert; g.lineWidth = 1; g.beginPath(); g.moveTo(w / 2, h - 18); g.lineTo(x, y); g.stroke(); }
  g.fillStyle = COULEURS.rouge; g.fillRect(w / 2 - 5, h - 36, 10, 24);
  // erreur de mesure moyenne
  let somme = 0, n = 0;
  for (let i = 0; i < mes.length && i < vrai.length; i++) for (const c of ["gx", "gy", "dx", "dy"]) { somme += (mes[i][c] - vrai[i][c]) ** 2; n++; }
  g.fillStyle = css("--texte-2");
  g.fillText(`${mes.length} mesures par bord · erreur quadratique moyenne ${fr(Math.sqrt(somme / n), 2)} m${e.perdu ? " · MESURE PERDUE" : ""}`, 6, 14);
}

function dessinerCourbure(canvas, X) {
  const e = X.etat(), v = X.voiture();
  if (!e.capteurs || !e.plan) return tracer(canvas, { series: [] });
  const mes = e.capteurs.points;
  const vrai = milieuEtCourbure(mesurerBords(X.piste, v, { ...v.P, pert_bruit: 0, pert_biais: 0 }).points, 0).kap;
  const s = mes.map((q) => q.s);
  const lim = (a) => Array.from(a, (u) => Math.max(-80, Math.min(80, u * 1000)));
  tracer(canvas, { series: [
    { x: s, y: lim(vrai), couleur: COULEURS.gris, libelle: "vraie courbure", epaisseur: 3 },
    { x: s, y: lim(e.plan.kap), couleur: COULEURS.bleu, libelle: "courbure estimée par le pilote" },
  ], ymin: -80, ymax: 80, xlabel: "distance devant la voiture (m)", ylabel: "courbure (10⁻³ m⁻¹)" });
}

function dessinerZone(canvas, X, p) {
  const { g, w, h } = preparer(canvas);
  g.clearRect(0, 0, w, h); g.fillStyle = css("--surface"); g.fillRect(0, 0, w, h);
  const pi = X.piste;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < pi.n; i++) { x0 = Math.min(x0, pi.x[i]); x1 = Math.max(x1, pi.x[i]); y0 = Math.min(y0, pi.y[i]); y1 = Math.max(y1, pi.y[i]); }
  const e = Math.min((w - 24) / (x1 - x0), (h - 24) / (y1 - y0));
  const ox = (w - (x1 - x0) * e) / 2, oy = (h - (y1 - y0) * e) / 2;
  const T = (i) => [ox + (pi.x[i % pi.n] - x0) * e, h - oy - (pi.y[i % pi.n] - y0) * e];
  g.lineJoin = "round"; g.lineCap = "round";
  g.strokeStyle = css("--texte-3"); g.lineWidth = 5; g.beginPath();
  for (let i = 0; i <= pi.n; i++) { const [x, y] = T(i); i ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke();
  if (p.pert_zone_perte > 0) {
    g.strokeStyle = COULEURS.rouge; g.lineWidth = 7; g.beginPath();
    const i0 = Math.floor(p.pert_zone_s / pi.pas), i1 = Math.ceil((p.pert_zone_s + p.pert_zone_long) / pi.pas);
    for (let i = i0; i <= i1; i++) { const [x, y] = T(i); i === i0 ? g.moveTo(x, y) : g.lineTo(x, y); }
    g.stroke();
  }
  const [lx, ly] = T(0);
  g.fillStyle = "#111"; g.fillRect(lx - 5, ly - 5, 10, 10);
  g.fillStyle = css("--texte-2"); g.font = "11px system-ui, sans-serif";
  for (const vi of pi.virages) { const [x, y] = T(Math.round((vi.debut + vi.fin) / 2 / pi.pas)); g.fillText(vi.nom, x + 6, y - 4); }
}

function tableRegles(X) {
  const v = X.voiture(), e = X.etat(), P = v.P;
  const restants = X.course().nbTours - e.tourCourant + 1;
  const etat = (actif, txt) => `<span class="pastille-etat ${actif ? "on" : ""}"></span>${txt}`;
  const lignes = [
    ["Économie des pneus", `usure ≥ ${P.eco_seuil} %`, `prudence − ${fr(P.eco_reduc, 2)}`, etat(P.eco_seuil > 0 && v.usurePneu * 100 >= P.eco_seuil, `usure ${Math.round(v.usurePneu * 100)} %`)],
    ["Attaque finale", `${P.attaque_tours || "—"} derniers tours`, `prudence + ${fr(P.attaque_bonus, 2)}`, etat(P.attaque_tours > 0 && restants <= P.attaque_tours, `${restants} tour(s) à courir`)],
    ["Suivi d'une voiture", `à moins de ${P.ecart_devant} m`, "limite la vitesse", etat(!!v.mesure?.voisines?.devant, v.mesure?.voisines?.devant ? `${Math.round(v.mesure.voisines.devant.ecart)} m devant` : "personne devant")],
    ["Arrêt : usure", `usure ≥ ${P.arret_usure} %`, "arrêt à la fin du tour", etat(e.arretPhase !== "aucune" && /usure/.test(e.arretMotif), e.arretPhase === "aucune" ? "en attente" : e.arretPhase)],
    ["Arrêt programmé", P.arret_tour ? `tour ${P.arret_tour}` : "aucun", "arrêt à la fin du tour", etat(e.arretPhase !== "aucune" && /programmé/.test(e.arretMotif), P.arret_tour ? `tour en cours : ${e.tourCourant}` : "—")],
  ];
  return `<table class="tableau regles"><thead><tr><th>Règle</th><th>Condition</th><th>Effet</th><th>État</th></tr></thead><tbody>${lignes.map((l) => `<tr>${l.map((c) => `<td style="text-align:left">${c}</td>`).join("")}</tr>`).join("")}</tbody></table>` +
    `<p class="lecture">Prudence effective : <b>${fr(e.prudence, 2)}</b> (réglage de base ${fr(P.prudence, 2)}). Réglages enregistrés, en vigueur dans la course.</p>`;
}

function memoireVoiture(X, freins = false) {
  const v = X.voiture(), M = v.E?.memoire;
  if (!M || !(freins ? M.freins?.size : M.cases.size)) return null;
  const pas = v.P.mem_pas, L = X.course().piste.L;
  const cases = [...(freins ? M.freins : M.cases).entries()].sort((a, b) => a[0] - b[0]).map(([k, e]) => ({ s: k * pas, ...e }));
  return { pas, L, cases };
}

function dessinerMemoire(canvas, X, freins = false) {
  const { g, w, h } = preparer(canvas);
  g.clearRect(0, 0, w, h);
  g.fillStyle = css("--surface"); g.fillRect(0, 0, w, h);
  g.font = "12px system-ui, sans-serif"; g.fillStyle = css("--texte-2");
  const m = memoireVoiture(X, freins);
  if (!m) { g.fillText(freins ? "Rien en mémoire : le pilote n'a pas encore freiné (ou la mémoire est désactivée)." : "Rien en mémoire : le pilote n'a pas encore parcouru de virage prononcé (ou la mémoire est désactivée).", 10, 20); return; }
  const x0 = 44, x1 = w - 10, y0 = 26, y1 = h - 30, fmin = 0.4;
  const X_ = (s) => x0 + (s / m.L) * (x1 - x0), Y_ = (f) => y1 - ((f - fmin) / (1.1 - fmin)) * (y1 - y0);
  g.strokeStyle = css("--bord"); g.fillStyle = css("--texte-3");
  for (const f of [0.5, 0.75, 1]) { g.beginPath(); g.moveTo(x0, Y_(f)); g.lineTo(x1, Y_(f)); g.stroke(); g.fillText(fr(f, 2), 6, Y_(f) + 4); }
  for (let s = 0; s <= m.L; s += 500) { g.fillText(`${s} m`, X_(s) - 12, h - 10); }
  const tour = X.etat().tourCourant ?? 1;
  const lw = Math.max(2, (m.pas / m.L) * (x1 - x0));
  for (const e of m.cases) {
    const val = freins ? e.rho : e.adh;
    g.fillStyle = val < 0.97 ? COULEURS.rouge : COULEURS.vert;
    g.globalAlpha = e.tour >= tour ? 0.35 : 1;                 // case écrite pendant le tour en cours : pas encore relue
    g.fillRect(X_(e.s), Y_(val), lw, y1 - Y_(val));
  }
  g.globalAlpha = 1;
  const v = X.voiture(); g.strokeStyle = COULEURS.bleu; g.lineWidth = 2; g.beginPath(); g.moveTo(X_(v.s), y0); g.lineTo(X_(v.s), y1); g.stroke(); g.lineWidth = 1;
  g.fillStyle = css("--texte-2"); g.fillText(`${m.cases.length} cases en mémoire (≈ ${fr(m.cases.length * 7 / 1024, 1)} ko) · rouge : ${freins ? "freinage réduit" : "adhérence réduite"} · pâle : écrit pendant ce tour · trait bleu : la voiture`, x0, 14);
}

function listeMemoire(X) {
  const m = memoireVoiture(X);
  if (!m) return "<p class=\"aide\">Aucun virage mémorisé pour l'instant.</p>";
  const zones = [];
  for (const e of m.cases) {
    const z = zones[zones.length - 1];
    if (z && e.s - z.fin <= 2 * m.pas) { z.fin = e.s + m.pas; z.cases.push(e); } else zones.push({ debut: e.s, fin: e.s + m.pas, cases: [e] });
  }
  const lignes = zones.map((z) => {
    const c = z.cases, moy = (f) => c.reduce((a, e) => a + f(e), 0) / c.length;
    const lieu = LIEUX.reduce((b, l) => (Math.abs(l.s - (z.debut + z.fin) / 2) < Math.abs(b.s - (z.debut + z.fin) / 2) ? l : b), LIEUX[0]);
    const proche = Math.abs(lieu.s - (z.debut + z.fin) / 2) < 120 ? lieu.nom : "";
    const R = 1 / Math.max(...c.map((e) => e.kap));
    return `<tr><td>${z.debut}–${z.fin} m</td><td style="text-align:left">${proche}</td><td>${fr(R, 0)} m</td><td>${fr(Math.min(...c.map((e) => e.adh)), 2)}</td><td>${fr(moy((e) => e.vit) * 3.6, 0)} km/h</td><td>${fr(Math.max(...c.map((e) => e.acc)) / 9.81, 1)} g</td><td>${fr(c[c.length - 1].usureP * 100, 0)} %</td><td>${fr(c[c.length - 1].usureF * 100, 1)} %</td><td>${Math.max(...c.map((e) => e.passages))}</td></tr>`;
  });
  return `<div style="overflow-x:auto"><table class="tableau"><thead><tr><th>Zone</th><th style="text-align:left">Virage</th><th>Rayon mini</th><th>Adhérence</th><th>Vitesse</th><th>Acc. lat. max</th><th>Pneus</th><th>Freins</th><th>Passages</th></tr></thead><tbody>${lignes.join("")}</tbody></table></div>`;
}

function listePerturbations(X) {
  const v = X.voiture(), P = v.P;
  const defauts = X.defauts, items = [];
  for (const d of X.schema.parametres) {
    if (!/^pert_/.test(d.cle) || d.cle === "pert_graine") continue;
    if (P[d.cle] !== defauts[d.cle]) items.push(`<li><b>${d.libelle}</b> : ${fr(P[d.cle], d.pas < 1 ? 2 : 0)} ${d.unite}</li>`);
  }
  return `<p>Graine du hasard : ${P.pert_graine}</p>` + (items.length ? `<ul>${items.join("")}</ul>` : '<p class="vide">Aucune perturbation : conditions idéales.</p>');
}

// ----------------------------------------------------------------------------------------------------------------------------------
// Essais : historique des courses terminées
// ----------------------------------------------------------------------------------------------------------------------------------
const CLE_ESSAIS = "circuitauto.essais";
const lireEssais = () => { try { return JSON.parse(localStorage.getItem(CLE_ESSAIS)) || []; } catch { return []; } };
const ecrireEssais = (l) => { try { localStorage.setItem(CLE_ESSAIS, JSON.stringify(l.slice(-40))); } catch { /* stockage plein ou refusé */ } };

export function enregistrerEssai(course) {
  const r = course.resume();
  if (!r.tours.length) return;
  const temps = r.tours.filter((t) => !t.arret && !t.depart).map((t) => t.temps);
  const moyen = temps.length ? temps.reduce((a, b) => a + b, 0) / temps.length : r.tours.reduce((a, t) => a + t.temps, 0) / r.tours.length;
  const l = lireEssais();
  l.push({
    date: new Date().toISOString(), reglages: { ...course.params },
    meilleur: r.meilleur?.temps ?? null, moyen, total: r.t, tours: r.tours.length, vmax: r.vmax * 3.6, contacts: r.contacts, remises: r.remises,
    usurePneu: r.usurePneu, usureFrein: r.usureFrein, arrets: r.arrets.length,
  });
  ecrireEssais(l);
}

function rendreEssais(X, conteneur) {
  const l = lireEssais();
  const nom = (cle) => X.schema.parametres.find((p) => p.cle === cle);
  const diff = (e) => {
    const out = [];
    for (const [k, v] of Object.entries(e.reglages)) {
      if (v !== X.defauts[k] && nom(k)) out.push(`${nom(k).libelle} ${typeof v === "number" ? fr(v, v % 1 ? 2 : 0) : v}`);
    }
    return out.length ? out.join(" · ") : "réglages par défaut";
  };
  const fmt = (t) => (t == null ? "—" : `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, "0")}`);
  if (!l.length) { conteneur.innerHTML = '<p class="vide">Aucune course terminée pour l\'instant. Lancez une course (page « Course », vitesse × 20 pour aller plus vite) : son résultat apparaîtra ici.</p>'; return; }
  const meilleur = Math.min(...l.map((e) => e.moyen));
  conteneur.innerHTML = `<div class="defile"><table class="tableau essais"><thead><tr><th>#</th><th>Date</th><th>Tours</th><th>Meilleur</th><th>Moyen</th><th>Vmax</th><th>Contacts</th><th>Pneus</th><th>Arrêts</th><th>Réglages différents du défaut</th><th></th></tr></thead><tbody>` +
    l.map((e, i) => `<tr class="${e.moyen === meilleur ? "meilleur" : ""}"><td>${i + 1}</td><td>${new Date(e.date).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</td><td>${e.tours}</td><td>${fmt(e.meilleur)}</td><td>${fmt(e.moyen)}</td><td>${Math.round(e.vmax)}</td><td>${e.contacts}</td><td>${Math.round(e.usurePneu * 100)} %</td><td>${e.arrets}</td><td style="text-align:left;white-space:normal">${diff(e)}</td><td><button type="button" data-recharger="${i}">Recharger</button></td></tr>`).join("") +
    `</tbody></table></div><div class="boutons"><button type="button" id="b-vider-essais">Effacer l'historique</button></div>`;
  conteneur.querySelectorAll("[data-recharger]").forEach((b) => b.addEventListener("click", () => { reglages.charger(l[+b.dataset.recharger].reglages); }));
  conteneur.querySelector("#b-vider-essais").addEventListener("click", () => { ecrireEssais([]); rendreEssais(X, conteneur); });
}

// ----------------------------------------------------------------------------------------------------------------------------------
// Construction et rafraîchissement
// ----------------------------------------------------------------------------------------------------------------------------------
let contexte, actives = null;
const figures = [];            // { def, page, el, canvases, lecture, etat }

function creerFigure(def, pageId) {
  const el = document.createElement("figure");
  el.className = "figure";
  const etat = {};
  let corps = `<figcaption><b>${def.titre}</b>${def.live ? ' <span class="badge">en direct</span>' : ""}${def.aide ? `<span class="aide-fig">${def.aide}</span>` : ""}</figcaption>`;
  if (def.controles) {
    corps += '<div class="controles">' + def.controles.map((c) => {
      etat[c.id] = c.defaut;
      return c.type === "check"
        ? `<label class="ctl"><input type="checkbox" data-ctl="${c.id}"${c.defaut ? " checked" : ""}> ${c.libelle}</label>`
        : `<label class="ctl">${c.libelle} <input type="range" data-ctl="${c.id}" min="${c.min}" max="${c.max}" step="${c.pas}" value="${c.defaut}"><output>${c.defaut}</output> ${c.unite}</label>`;
    }).join("") + "</div>";
  }
  const n = def.canvases || 1;
  if (def.html) corps += '<div class="fig-html"></div>';
  else for (let i = 0; i < n; i++) corps += `<canvas class="fig" style="height:${def.hauteur || 220}px"></canvas>`;
  corps += '<p class="lecture"></p>';
  el.innerHTML = corps;
  const f = { def, page: pageId, el, etat, lecture: el.querySelector(".lecture"), canvases: def.html ? [el.querySelector(".fig-html")] : [...el.querySelectorAll("canvas")] };
  el.querySelectorAll("[data-ctl]").forEach((inp) => inp.addEventListener("input", () => {
    etat[inp.dataset.ctl] = inp.type === "checkbox" ? inp.checked : Number(inp.value);
    const o = inp.parentElement.querySelector("output"); if (o) o.textContent = inp.value;
    dessiner(f);
  }));
  figures.push(f);
  return f;
}

function dessiner(f) {
  try {
    const txt = f.def.dessiner(f.canvases, { X: contexte, p: P(), etat: f.etat });
    if (typeof txt === "string") f.lecture.innerHTML = txt; else if (!f.def.html) f.lecture.innerHTML = "";
  } catch (err) { console.error(err); f.lecture.textContent = "Erreur d'affichage : " + err.message; }
}

export function construire(X, { conteneur, nav }) {
  contexte = X;
  for (const page of PAGES) {
    const bouton = document.createElement("button");
    bouton.type = "button"; bouton.role = "tab"; bouton.dataset.page = page.id; bouton.innerHTML = `${page.court}<i class="pt-modif" hidden title="Réglages modifiés sur cette page"></i>`;
    bouton.addEventListener("click", () => { location.hash = page.id; });
    nav.appendChild(bouton);
    if (page.id === "course") continue;
    const sec = document.createElement("section");
    sec.className = "page-etude"; sec.id = `page-${page.id}`; sec.hidden = true;
    sec.innerHTML = `<div class="entete"><h2>${page.titre}</h2>${page.resume ? `<p class="resume">${page.resume}</p>` : ""}</div>`;
    if (page.html) {
      const d = document.createElement("div"); d.className = "libre"; d.innerHTML = page.html(); sec.appendChild(d);
    } else {
      const principe = document.createElement("details");
      principe.className = "principe"; principe.open = true;
      principe.innerHTML = `<summary>Principe et expériences à faire</summary><div class="deux-col"><div><h3>À retenir</h3><ul>${page.notions.map((n) => `<li>${n}</li>`).join("")}</ul></div><div><h3>À essayer</h3><ul>${page.experiences.map((n) => `<li>${n}</li>`).join("")}</ul></div></div>`;
      sec.appendChild(principe);
    }
    if (page.sections?.length || page.figures) {
      const corps = document.createElement("div"); corps.className = "corps";
      const g = document.createElement("div"); g.className = "colonne-reglages";
      if (page.sections?.length) {
        for (const id of page.sections) g.appendChild(reglages.section(id));
        const b = document.createElement("button"); b.type = "button"; b.className = "defauts"; b.textContent = "Valeurs par défaut de cette page";
        b.addEventListener("click", () => reglages.defauts(page.sections));
        g.appendChild(b);
      }
      const d = document.createElement("div"); d.className = "colonne-figures";
      for (const fd of page.figures || []) d.appendChild(creerFigure(fd, page.id).el);
      if (page.sections?.length) corps.appendChild(g);
      corps.appendChild(d);
      corps.classList.toggle("sans-reglages", !page.sections?.length);
      sec.appendChild(corps);
    }
    conteneur.appendChild(sec);
  }
  X.defauts = Object.fromEntries(X.schema.parametres.map((p) => [p.cle, p.defaut]));
  reglages.surChangement(() => {
    const mod = reglages.pagesModifiees();
    nav.querySelectorAll("button[data-page]").forEach((b) => { b.querySelector(".pt-modif").hidden = !mod.has(b.dataset.page); });
    redessinerLabos();
  });
}

function redessinerLabos() { for (const f of figures) if (f.page === actives && !f.def.live) dessiner(f); }

// Affiche une page d'étude (les figures de laboratoire sont recalculées)
export function activer(id) {
  actives = id;
  if (id === "essais") rendreEssais(contexte, document.getElementById("essais-contenu"));
  for (const f of figures) if (f.page === id) dessiner(f);
}

// Appelé régulièrement par la boucle : met à jour les figures en direct de la page affichée
export function actualiser() {
  if (!actives) return;
  for (const f of figures) if (f.page === actives && f.def.live) dessiner(f);
}
