// Vue 3D (Three.js) : le circuit autour de la voiture, vu du cockpit (vue subjective) ou de derrière.
// Repère du monde : x est, y nord, z haut ; Three.js : (x, z, -y).
import * as THREE from "../vendor/three.module.js";

// Hauteur des yeux du pilote au-dessus du sol (m) : assis très bas, le haut des roues avant est à peine sous les yeux
const HAUTEUR_YEUX = 0.8;
const aT = (x, y, z) => new THREE.Vector3(x, z, -y);

function toileAsphalte() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#3a3d42";
  g.fillRect(0, 0, 256, 256);
  const id = g.getImageData(0, 0, 256, 256);
  for (let i = 0; i < id.data.length; i += 4) {
    const b = (Math.random() - 0.5) * 26;
    id.data[i] += b; id.data[i + 1] += b; id.data[i + 2] += b;
  }
  g.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Rayures rouges et blanches des vibreurs : une répétition = un bloc rouge et un bloc blanc
function toileRayures() {
  const c = document.createElement("canvas");
  c.width = 8; c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#f2f2f2"; g.fillRect(0, 0, 8, 64);
  g.fillStyle = "#d9141c"; g.fillRect(0, 64, 8, 64);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function toileFenetres() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 6; x++) {
      g.fillStyle = Math.random() < 0.15 ? "#f6e7a8" : "#55657a";
      g.fillRect(x * 21 + 5, y * 16 + 4, 11, 9);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function toileDamier() {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 32;
  const g = c.getContext("2d");
  for (let y = 0; y < 4; y++) for (let x = 0; x < 16; x++) { g.fillStyle = (x + y) % 2 ? "#111" : "#fff"; g.fillRect(x * 8, y * 8, 8, 8); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function toileCiel() {
  const c = document.createElement("canvas");
  c.width = 4; c.height = 256;
  const g = c.getContext("2d");
  const d = g.createLinearGradient(0, 0, 0, 256);
  d.addColorStop(0, "#3f7fc8"); d.addColorStop(0.6, "#9cc6ea"); d.addColorStop(1, "#e4eef5");
  g.fillStyle = d; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Vue3D {
  constructor(canvas, piste, env = null) {
    this.piste = piste;
    this.env = env;
    this.canvas = canvas;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.r.xr.enabled = true;
    this.r.xr.setReferenceSpaceType("local");     // origine à la tête au lancement : le siège du pilote est l'origine de la plate-forme
    this.scene = new THREE.Scene();
    this.scene.background = toileCiel();
    this.scene.fog = new THREE.Fog(0xcfe0ee, 250, 1400);
    this.camera = new THREE.PerspectiveCamera(85, 1, 0.1, 3000);
    this.lumiereHemi = new THREE.HemisphereLight(0xdcecff, 0x8a7a66, 1.15);
    this.soleil = new THREE.DirectionalLight(0xfff1d6, 1.7);
    this.soleil.position.set(-300, 500, 200);
    this.scene.add(this.lumiereHemi, this.soleil);
    this.mode = "cockpit";
    this.construireMonde();
    this.construireVoiture();
    this.construireFantome();
    this.construireCommissaire();
    this.construirePluie();
    this.meteoR = 0; this.meteoW = 0;
    this.redimensionner();
    window.addEventListener("resize", () => this.redimensionner());
  }

  redimensionner() {
    const w = this.canvas.clientWidth || 800, h = this.canvas.clientHeight || 450;
    this.r.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  construireMonde() {
    const P = this.piste, n = P.n;
    const normale = (i) => [Math.cos(P.cap[i]), -Math.sin(P.cap[i])];   // vers la droite de la piste

    // distance de chaque point de l'axe à la partie de piste la plus proche non voisine (pour ne pas recouvrir une autre route)
    const dmin = new Float64Array(n).fill(1e9);
    const voisins = Math.ceil(70 / P.pas);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const ecart = Math.min(Math.abs(i - j), n - Math.abs(i - j));
        if (ecart < voisins) continue;
        const d = Math.hypot(P.x[i] - P.x[j], P.y[i] - P.y[j]);
        if (d < dmin[i]) dmin[i] = d;
      }
    }
    this.dmin = dmin;

    // --- bandes le long de la piste : fonction générique ---
    const bande = (decal0, decal1, hauteur, couleurFn, opts = {}) => {
      const pos = [], col = [], uv = [], idx = [];
      for (let i = 0; i <= n; i++) {
        const k = i % n;
        const [nx, ny] = normale(k);
        const w = P.largeur[k] / 2;
        const a = typeof decal0 === "function" ? decal0(k, w) : decal0 * w;
        const b = typeof decal1 === "function" ? decal1(k, w) : decal1 * w;
        const h0 = typeof hauteur === "function" ? hauteur(k)[0] : hauteur, h1 = typeof hauteur === "function" ? hauteur(k)[1] : hauteur;
        const z = P.z[k];
        pos.push(P.x[k] + nx * a, z + h0, -(P.y[k] + ny * a), P.x[k] + nx * b, z + h1, -(P.y[k] + ny * b));
        const c = couleurFn(k, i);
        col.push(...c, ...c);
        uv.push(0, i * P.pas / (opts.echelleV || 8), 1, i * P.pas / (opts.echelleV || 8));
        if (i < n) { const o = i * 2; idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
      }
      // la bande se lit de gauche (a) à droite (b) : l'ordre des sommets donne la face vers le haut
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    const mat = (o = {}) => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, ...o });
    const blanc = [1, 1, 1];

    // Chaussée (texture d'asphalte)
    const route = new THREE.Mesh(bande(-1, 1, 0, () => blanc, { echelleV: 6 }),
      new THREE.MeshLambertMaterial({ map: toileAsphalte(), vertexColors: true, side: THREE.DoubleSide }));
    route.material.map.repeat.set(2, 1);
    this.matChaussee = route.material;
    this.scene.add(route);

    // Bords blancs, larges bandes de vibreurs rouges et blancs (1,6 m, jusqu'à la glissière, blocs de 3 m comme sur les photos)
    const LONG_VIB = 3;   // vibreurs entièrement hors de la chaussée (largeur roulable = largeur du tracé)
    const po = { polygonOffset: true, polygonOffsetFactor: -2 };
    const lignes = new THREE.Mesh(bande((k, w) => -w, (k, w) => -w + 0.2, 0.03, () => [0.95, 0.95, 0.95]), mat(po));
    const lignesD = new THREE.Mesh(bande((k, w) => w - 0.2, (k, w) => w, 0.03, () => [0.95, 0.95, 0.95]), mat(po));
    const rayures = toileRayures();
    const matVib = () => new THREE.MeshLambertMaterial({ map: rayures, side: THREE.DoubleSide, ...po });
    const blancs = () => [1, 1, 1];
    const vibG = new THREE.Mesh(bande((k, w) => -w - P.vib[k], (k, w) => -w, 0.035, blancs, { echelleV: 2 * LONG_VIB }), matVib());
    const vibD = new THREE.Mesh(bande((k, w) => w, (k, w) => w + P.vibD[k], 0.035, blancs, { echelleV: 2 * LONG_VIB }), matVib());
    this.scene.add(lignes, lignesD, vibG, vibD);

    // Glissières : face côté piste (gris métal) et sommet rouge et blanc
    const glis = (cote) => {
      const e = cote * 0.0;
      const pos = [], col = [], idx = [];
      for (let i = 0; i <= n; i++) {
        const k = i % n;
        const [nx, ny] = normale(k);
        const w = P.largeur[k] / 2 + (cote > 0 ? P.vibD[k] : P.vib[k]) + 0.05;
        const x0 = P.x[k] + nx * w * cote, y0 = P.y[k] + ny * w * cote;
        const x1 = P.x[k] + nx * (w + 0.35) * cote, y1 = P.y[k] + ny * (w + 0.35) * cote;
        const z = P.z[k];
        // sommets : base côté piste, haut côté piste, haut côté extérieur
        pos.push(x0, z, -y0, x0, z + 1.05, -y0, x1, z + 1.05, -y1, x1, z, -y1);
        const alt = Math.floor(i * P.pas / 6) % 2;
        const gris = [0.72, 0.74, 0.78], haut = alt ? [0.85, 0.08, 0.1] : [0.96, 0.96, 0.96];
        col.push(...gris, ...gris, ...haut, ...haut);
        if (i < n && !(cote > 0 && (P.ouvD[k] || P.ouvD[(k + 1) % n]))) { const o = i * 4; idx.push(o, o + 1, o + 4, o + 4, o + 1, o + 5, o + 1, o + 2, o + 5, o + 5, o + 2, o + 6, o + 2, o + 3, o + 6, o + 6, o + 3, o + 7); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return new THREE.Mesh(g, mat());
    };
    this.scene.add(glis(-1), glis(1));
    this.construireStands();

    if (!this.env) {
    // Plateau de terre de chaque côté (limité pour ne jamais recouvrir une autre partie de la piste), puis falaise vers la mer
    const largeurPlateau = (k) => Math.max(0.5, Math.min(45, dmin[k] / 2 - P.largeur[k] / 2 - 1.2));
    const terre = [0.62, 0.6, 0.55];
    for (const cote of [-1, 1]) {
      const plateau = bande((k, w) => (w + 0.9) * cote, (k, w) => (w + 0.9 + largeurPlateau(k)) * cote, -0.15, (k) => terre);
      this.scene.add(new THREE.Mesh(plateau, mat()));
      const falaise = bande((k, w) => (w + 0.9 + largeurPlateau(k)) * cote, (k, w) => (w + 0.9 + largeurPlateau(k) + 2) * cote,
        (k) => [-0.15, -P.z[k] - 1], (k) => [0.42, 0.4, 0.38]);
      this.scene.add(new THREE.Mesh(falaise, mat()));
    }
    this.largeurPlateau = largeurPlateau;

    }
    // Mer
    const mer = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.MeshLambertMaterial({ color: 0x2a6f9e }));
    mer.rotation.x = -Math.PI / 2;
    mer.position.set(0, -0.5, 0);
    this.scene.add(mer);

    // Ligne de départ : damier en travers de la piste
    const damier = toileDamier();
    const dam = new THREE.Mesh(new THREE.PlaneGeometry(P.largeur[0], 3), new THREE.MeshBasicMaterial({ map: damier, polygonOffset: true, polygonOffsetFactor: -3 }));
    dam.rotation.x = -Math.PI / 2;
    const pivotDam = new THREE.Group();
    pivotDam.add(dam);
    pivotDam.position.copy(aT(P.x[0], P.y[0], P.z[0] + 0.04));
    pivotDam.rotation.y = -P.cap[0];
    this.scene.add(pivotDam);
    // Portique de la ligne de départ
    const portique = new THREE.Group();
    const poutre = new THREE.Mesh(new THREE.BoxGeometry(P.largeur[0] + 6, 1.2, 0.8), new THREE.MeshLambertMaterial({ color: 0xd8232a }));
    poutre.position.y = 7;
    const pg = new THREE.Mesh(new THREE.BoxGeometry(0.8, 7, 0.8), new THREE.MeshLambertMaterial({ color: 0xcccccc }));
    const pd = pg.clone();
    pg.position.set(-(P.largeur[0] / 2 + 3), 3.5, 0); pd.position.set(P.largeur[0] / 2 + 3, 3.5, 0);
    portique.add(poutre, pg, pd);
    portique.position.copy(aT(P.x[0], P.y[0], P.z[0]));
    portique.rotation.y = -P.cap[0];
    this.scene.add(portique);

    if (this.env) {
      this.construireTerrain(this.env.terrain);
      this.construireBatiments(this.env.batiments);
    } else {
    // Immeubles : boîtes aux murs à fenêtres, posées sur le plateau, jamais sur une autre route
    const fen = toileFenetres();
    const palette = [0xe9d8b4, 0xf1e3c6, 0xd9b48f, 0xe7c3a8, 0xcfd6dd, 0xf4efe4, 0xe0b9a0, 0xc9b79c];
    const boite = new THREE.BoxGeometry(1, 1, 1);
    const immeubles = [];
    const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
    for (let i = 0; i < n; i += 5) {
      for (const cote of [-1, 1]) {
        if (rnd() < 0.3) continue;
        const [nx, ny] = normale(i);
        const w = P.largeur[i] / 2;
        const lp = this.largeurPlateau(i);
        const prof = 8 + rnd() * 10, long = 9 + rnd() * 14, haut = 9 + rnd() * 34;
        const retrait = w + 1.6 + prof / 2 + rnd() * 5;
        if (retrait + prof / 2 + 1 > w + 0.9 + lp) continue;
        const cx = P.x[i] + nx * retrait * cote, cy = P.y[i] + ny * retrait * cote;
        let ok = true;
        const rayon = Math.hypot(prof, long) / 2 + 2;
        for (let j = 0; j < n; j += 2) {
          const ecart = Math.min(Math.abs(i - j), n - Math.abs(i - j));
          if (ecart < 3) continue;
          if (Math.hypot(P.x[j] - cx, P.y[j] - cy) < rayon + P.largeur[j] / 2 + 1.5) { ok = false; break; }
        }
        for (const o of immeubles) if (Math.hypot(o.x - cx, o.y - cy) < (o.r + rayon) * 0.9) { ok = false; break; }
        if (!ok) continue;
        immeubles.push({ x: cx, y: cy, z: P.z[i] - 0.15, cap: P.cap[i], prof, long, haut, r: rayon, couleur: palette[Math.floor(rnd() * palette.length)] });
      }
    }
    const inst = new THREE.InstancedMesh(boite, new THREE.MeshLambertMaterial({ map: fen }), immeubles.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), couleur = new THREE.Color();
    immeubles.forEach((b, k) => {
      e.set(0, -b.cap, 0);
      q.setFromEuler(e);
      m4.compose(aT(b.x, b.y, b.z + b.haut / 2), q, new THREE.Vector3(b.prof, b.haut, b.long));
      inst.setMatrixAt(k, m4);
      inst.setColorAt(k, couleur.set(b.couleur));
    });
    this.scene.add(inst);
    this.nbImmeubles = immeubles.length;

    }

    // Tunnel : plafond, parois et lampes sur le tronçon du tunnel
    if (P.tunnel) this.construireTunnel(normale);
  }

  // Terrain : maillage régulier des altitudes du LiDAR HD (mer et quais compris), avec une jupe sur les quatre côtés
  construireTerrain(T) {
    const { nx, ny, pas, x0, y1, h, echelle } = T;
    const z = (i, j) => h[j * nx + i] / echelle;
    const pos = new Float32Array(nx * ny * 3), col = new Float32Array(nx * ny * 3);
    const mer = [0.16, 0.42, 0.6], sol = [0.6, 0.59, 0.55], roc = [0.47, 0.44, 0.4];
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        const alt = z(i, j);
        pos.set([x0 + (i + 0.5) * pas, alt, -(y1 - (j + 0.5) * pas)], k * 3);
        const pente = Math.hypot(z(Math.min(i + 1, nx - 1), j) - z(Math.max(i - 1, 0), j), z(i, Math.min(j + 1, ny - 1)) - z(i, Math.max(j - 1, 0))) / (2 * pas);
        let c;
        if (alt < 0.7 && pente < 0.08) c = mer;
        else {
          const m = Math.min(1, Math.max(0, (pente - 0.4) / 0.5));
          const bruit = 0.96 + 0.08 * Math.sin(i * 1.7) * Math.cos(j * 2.3);
          c = [(sol[0] + (roc[0] - sol[0]) * m) * bruit, (sol[1] + (roc[1] - sol[1]) * m) * bruit, (sol[2] + (roc[2] - sol[2]) * m) * bruit];
        }
        col.set(c, k * 3);
      }
    }
    // Trou dans le terrain devant chaque portail du tunnel : la mouture de 5 m ferait une rampe qui masque l'ouverture
    // (le terrain passe du niveau de la route à celui du dessus du tunnel en une maille). Le couloir de la chaussée, de 7 m avant à 9 m
    // après le portail, n'est pas dessiné ; on y voit l'intérieur du tunnel. De part et d'autre, les murs des portails retiennent le terrain.
    const trous = [];
    const tn = this.piste.tunnel;
    if (tn) {
      for (const [s0, dedans] of [[tn.debut, 1], [tn.fin, -1]]) {
        const q = this.piste.point(s0);
        trous.push({ x: q.x, y: q.y, fx: Math.sin(q.cap), fy: Math.cos(q.cap), demi: q.larg / 2 + 2.6, a0: dedans > 0 ? -7 : -9, a1: dedans > 0 ? 9 : 7 });
      }
    }
    const dansTrou = (xn, yn) => trous.some((t) => {
      const al = (xn - t.x) * t.fx + (yn - t.y) * t.fy, la = (xn - t.x) * t.fy - (yn - t.y) * t.fx;
      return al >= t.a0 && al <= t.a1 && Math.abs(la) <= t.demi;
    });
    const idx = [];
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      if (trous.length && dansTrou(x0 + (i + 1) * pas, y1 - (j + 1) * pas)) continue;
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    this.scene.add(m);
    // jupe : bord du terrain prolongé vers le bas, pour ne pas voir à travers
    const jp = [], ji = [];
    const bord = [];
    for (let i = 0; i < nx; i++) bord.push(i);
    for (let j = 1; j < ny; j++) bord.push(j * nx + nx - 1);
    for (let i = nx - 2; i >= 0; i--) bord.push((ny - 1) * nx + i);
    for (let j = ny - 2; j > 0; j--) bord.push(j * nx);
    bord.forEach((k, r) => {
      jp.push(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2], pos[k * 3], -6, pos[k * 3 + 2]);
      const a = r * 2, b = ((r + 1) % bord.length) * 2;
      ji.push(a, a + 1, b, b, a + 1, b + 1);
    });
    const gj = new THREE.BufferGeometry();
    gj.setAttribute("position", new THREE.Float32BufferAttribute(jp, 3));
    gj.setIndex(ji);
    gj.computeVertexNormals();
    this.scene.add(new THREE.Mesh(gj, new THREE.MeshLambertMaterial({ color: 0x6d6a62, side: THREE.DoubleSide })));
  }

  // Immeubles : emprise et hauteur de la BD TOPO, murs et toits gris, sans détail de façade
  construireBatiments(liste) {
    const pos = [], col = [];
    const V = THREE.Vector2;
    for (let n = 0; n < liste.length; n++) {
      const [base, haut, xy, pied] = liste[n];
      const np = xy.length / 2;
      let ring = [];
      for (let i = 0; i < np; i++) ring.push(new V(xy[2 * i], xy[2 * i + 1]));
      if (THREE.ShapeUtils.isClockWise(ring)) ring.reverse();
      const z0 = pied ?? base - 1.0, z1 = base + haut;
      const gris = 0.62 + 0.16 * ((n * 2654435761 % 1000) / 1000);
      const mur = [gris, gris, gris * 1.02], toit = [gris * 1.1, gris * 1.1, gris * 1.12];
      let tri;
      try { tri = THREE.ShapeUtils.triangulateShape(ring, []); } catch { tri = []; }
      for (const t of tri) for (const k of t) { pos.push(ring[k].x, z1, -ring[k].y); col.push(...toit); }
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        pos.push(a.x, z0, -a.y, b.x, z0, -b.y, b.x, z1, -b.y, a.x, z0, -a.y, b.x, z1, -b.y, a.x, z1, -a.y);
        for (let k = 0; k < 6; k++) col.push(...mur);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    this.scene.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    this.nbImmeubles = liste.length;
  }

  construireTunnel(normale) {
    const P = this.piste, t = P.tunnel;
    const i0 = Math.floor(t.debut / P.pas), i1 = Math.floor(t.fin / P.pas);
    const pos = [], idx = [], col = [];
    let m = 0;
    for (let i = i0; i <= i1; i++) {
      const [nx, ny] = normale(i);
      const w = P.largeur[i] / 2 + 2.1, h = 7;
      const z = P.z[i];
      for (const [cote, dh] of [[-1, 0], [1, 0]]) {
        pos.push(P.x[i] + nx * w * cote, z, -(P.y[i] + ny * w * cote), P.x[i] + nx * w * cote, z + h, -(P.y[i] + ny * w * cote));
        col.push(0.1, 0.1, 0.11, 0.1, 0.1, 0.11);
      }
      // plafond : relie les deux parois en haut (sommets 1 et 3 de la tranche)
    }
    const lignes = i1 - i0 + 1;
    for (let k = 0; k < lignes - 1; k++) {
      const a = k * 4;           // tranche k : [Lbas, Lhaut, Rbas, Rhaut]
      const b = (k + 1) * 4;
      idx.push(a, a + 1, b, b, a + 1, b + 1);                 // paroi gauche
      idx.push(a + 2, b + 2, a + 3, a + 3, b + 2, b + 3);     // paroi droite
      idx.push(a + 1, a + 3, b + 1, b + 1, a + 3, b + 3);     // plafond
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    // parois sombres : l'intérieur reste sombre vu de dehors en plein soleil
    this.scene.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    // lampes : rangée centrale de chaque côté ; deux fois plus serrées sur 50 m à chaque entrée (éclairage de seuil)
    const lampe = new THREE.BoxGeometry(0.5, 0.12, 2.2);
    const positions = [];
    const L = t.fin - t.debut;
    for (let d = 3; d < L - 3; d += (d < 50 || d > L - 50) ? 6 : 12) positions.push(t.debut + d);
    const lampes = new THREE.InstancedMesh(lampe, new THREE.MeshBasicMaterial({ color: 0xffc46b }), positions.length * 2);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    positions.forEach((s, k) => {
      const p = P.point(s);
      const nx = Math.cos(p.cap), ny = -Math.sin(p.cap);
      e.set(0, -p.cap, 0);
      q.setFromEuler(e);
      for (const cote of [-1, 1]) {
        m4.compose(aT(p.x + nx * 3.2 * cote, p.y + ny * 3.2 * cote, p.z + 6.8), q, new THREE.Vector3(1, 1, 1));
        lampes.setMatrixAt(k * 2 + (cote > 0 ? 1 : 0), m4);
      }
    });
    this.scene.add(lampes);
    this.construirePortails(normale);
  }

  // Altitude du terrain fabriqué (LiDAR) au point (x, y), ou null sans environnement
  altitudeTerrain(x, y) {
    const T = this.env && this.env.terrain;
    if (!T) return null;
    const c = Math.min(T.nx - 2, Math.max(0, (x - T.x0) / T.pas - 0.5)), r = Math.min(T.ny - 2, Math.max(0, (T.y1 - y) / T.pas - 0.5));
    const c0 = Math.floor(c), r0 = Math.floor(r), fc = c - c0, fr = r - r0, h = T.h, nx = T.nx;
    return (h[r0 * nx + c0] * (1 - fc) * (1 - fr) + h[r0 * nx + c0 + 1] * fc * (1 - fr) + h[(r0 + 1) * nx + c0] * (1 - fc) * fr + h[(r0 + 1) * nx + c0 + 1] * fc * fr) / T.echelle;
  }

  // Entrée et sortie du tunnel : façade en béton avec l'ouverture de la voûte (jambages, linteau), murs de soutènement
  // de part et d'autre de la route sur 30 m, bandeau sombre au-dessus de l'ouverture
  construirePortails(normale) {
    const P = this.piste, t = P.tunnel;
    const beton = new THREE.MeshLambertMaterial({ color: 0xb4b2ac });
    const betonSombre = new THREE.MeshLambertMaterial({ color: 0x8e8c86 });
    const bandeau = new THREE.MeshLambertMaterial({ color: 0x2b2d31 });
    const g = new THREE.Group();
    const boite = (mat, lx, ly, lz, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(lx, ly, lz), mat); m.position.set(x, y, z); return m; };
    for (const entree of [true, false]) {
      const s0 = entree ? t.debut : t.fin;
      const sens = entree ? 1 : -1;                 // vers l'intérieur du tunnel
      const p = P.point(s0);
      const i = Math.round(s0 / P.pas) % P.n;
      const w = P.largeur[i] / 2 + 2.1;             // demi-largeur de la voûte
      const hv = 7;                                 // hauteur de la voûte
      const sol = this.altitudeTerrain(p.x, p.y);
      const haut = Math.min(22, Math.max(hv + 2.2, (sol ?? 0) - p.z + 1.5));   // le mur dépasse le terrain ou, à défaut, la voûte
      const lat = 4.0;                              // largeur de façade de chaque côté de l'ouverture
      const rep = new THREE.Group();                // repère de la façade : x à droite, y haut, -z devant la route
      const ep = 1.6;
      rep.add(boite(beton, lat, haut, ep, -(w + lat / 2), haut / 2, 0));                  // jambage gauche
      rep.add(boite(beton, lat, haut, ep, w + lat / 2, haut / 2, 0));                     // jambage droit
      rep.add(boite(beton, 2 * w, haut - hv, ep, 0, hv + (haut - hv) / 2, 0));            // linteau
      rep.add(boite(bandeau, 2 * w + 0.6, 0.45, ep + 0.2, 0, hv + 0.25, 0));             // bandeau de rive
      rep.add(boite(betonSombre, 0.5, hv, ep + 0.3, -w - 0.25, hv / 2, 0));               // chants de l'ouverture
      rep.add(boite(betonSombre, 0.5, hv, ep + 0.3, w + 0.25, hv / 2, 0));
      // murs de soutènement, côté extérieur du tunnel, qui s'abaissent vers la route : chaque tronçon suit la route
      // (cap, altitude et largeur à son abscisse), car les portails sont dans des virages
      for (let k = 0; k < 6; k++) {
        const hh = Math.max(1.0, 3.2 - k * 0.4);
        const sk = s0 - sens * (ep / 2 + 2.6 + k * 5);
        const pk = P.point(sk);
        const wk = pk.larg / 2 + 2.1;
        for (const c of [-1, 1]) {
          const mur = boite(betonSombre, 0.5, hh, 5.2, c * (wk + 0.45), hh / 2, 0);
          const repM = new THREE.Group();
          repM.add(mur);
          repM.rotation.y = -pk.cap;
          repM.position.copy(aT(pk.x, pk.y, pk.z));
          g.add(repM);
        }
      }
      // positionnement : au point s0, orientée selon le cap de la route ; l'extérieur est du côté opposé à l'intérieur
      rep.rotation.y = -p.cap + (entree ? 0 : 0);
      rep.position.copy(aT(p.x, p.y, p.z));
      g.add(rep);
    }
    this.scene.add(g);
  }

  // Voie des stands : chaussée de l'entrée (qui coupe l'épingle d'Antony Noghès) à la fusion de sortie, lignes blanches, lignes de
  // limitation de vitesse, ligne jaune de sortie le long de Sainte-Dévote, rangée d'arbres entre la piste et la voie, garages côté port
  construireStands() {
    const P = this.piste, S = P.stands;
    if (!S) return;
    const V = P.voieStands();
    const n = P.n, L = P.L;
    const idx = (u) => Math.round(u / P.pas);
    const mat = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, ...o });
    // ruban le long de la voie : de l'indice a à b (dépliés), décalage latéral d0 → d1 par rapport à l'axe de la voie (fonctions de l'indice)
    const ruban = (a, b, d0, d1, dz, couleur, opts) => {
      const pos = [], ix = [];
      for (let i = a; i <= b; i++) {
        const k = ((i % n) + n) % n;
        const w = V.largeur[k] / 2;
        const nx = Math.cos(V.cap[k]), ny = -Math.sin(V.cap[k]);
        const l0 = d0(k, w), l1 = d1(k, w);
        pos.push(V.x[k] + nx * l0, V.z[k] + dz, -(V.y[k] + ny * l0), V.x[k] + nx * l1, V.z[k] + dz, -(V.y[k] + ny * l1));
        if (i < b) { const o = (i - a) * 2; ix.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(ix);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat(couleur, opts));
      this.scene.add(m);
      return m;
    };
    const a = S.i0, b = S.i0 + S.n - 1;
    ruban(a, b, (k, w) => -w, (k, w) => w, 0.03, 0x3b3c40);                                     // chaussée
    // lignes blanches de rive sur la voie parallèle
    const ia = idx(S.ouverture[0][1]), ib = idx(S.ouverture[1][0]);
    ruban(ia, ib, (k, w) => -w + 0.15, (k, w) => -w + 0.35, 0.045, 0xf2f2f2);
    ruban(ia, ib, (k, w) => w - 0.35, (k, w) => w - 0.15, 0.045, 0xf2f2f2);
    // ligne jaune de sortie : bord gauche de la voie de sortie, sur la piste, le long du virage de Sainte-Dévote
    ruban(idx(L + 150), idx(L + 185), (k, w) => -w - 0.1, (k, w) => -w + 0.1, 0.05, 0xf2c500);
    // lignes de limitation de vitesse (entrée et sortie) : bande blanche en travers
    for (const sl of [S.s_entree, S.s_sortie]) {
      const k = idx(sl) % n, w = V.largeur[k] / 2;
      const nx = Math.cos(V.cap[k]), ny = -Math.sin(V.cap[k]), fx = Math.sin(V.cap[k]), fy = Math.cos(V.cap[k]);
      const pos = [], ix = [0, 2, 1, 1, 2, 3];
      for (const [l, f] of [[-w, 0], [w, 0], [-w, 0.5], [w, 0.5]]) pos.push(V.x[k] + nx * l + fx * f, V.z[k] + 0.05, -(V.y[k] + ny * l + fy * f));
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(ix); g.computeVertexNormals();
      this.scene.add(new THREE.Mesh(g, mat(0xffffff, { polygonOffsetFactor: -6 })));
    }
    // arbres entre la piste et la voie (sur le bord droit de la piste, derrière la glissière)
    const troncs = [], cimes = [];
    for (let u = S.ouverture[0][1] + 10; u < S.ouverture[1][0] - 8; u += 9) {
      const p = P.point(u);
      const nx = Math.cos(p.cap), ny = -Math.sin(p.cap);
      const dec = p.larg / 2 + p.vibD + 0.4 + 1.3;
      troncs.push([p.x + nx * dec, p.y + ny * dec, p.z]);
    }
    const mt = new THREE.Matrix4();
    const itr = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.2, 2.6, 6), new THREE.MeshLambertMaterial({ color: 0x5b4331 }), troncs.length);
    const icm = new THREE.InstancedMesh(new THREE.SphereGeometry(1.5, 8, 6), new THREE.MeshLambertMaterial({ color: 0x3f7a3a }), troncs.length);
    troncs.forEach((t, k) => {
      mt.makeTranslation(t[0], t[2] + 1.3, -t[1]); itr.setMatrixAt(k, mt);
      mt.makeTranslation(t[0], t[2] + 3.6, -t[1]); icm.setMatrixAt(k, mt);
    });
    this.scene.add(itr, icm);
    // Les deux stands (le premier est celui où la voiture s'arrête, le second est juste derrière) : garage en retrait, à droite de la baie où la voiture se range (la voie s'y élargit vers la droite,
    // la voie rapide reste libre à gauche). La voiture s'arrête à l'abscisse L − 4,5 m, au centre de la baie.
    for (const decalage of [0, 13]) {
      const u = L - 4.5 + decalage, k = idx(u) % n;
      const nx = Math.cos(V.cap[k]), ny = -Math.sin(V.cap[k]), fx = Math.sin(V.cap[k]), fy = Math.cos(V.cap[k]);
      const pos = (lat, along) => [V.x[k] + nx * lat + fx * along, V.y[k] + ny * lat + fy * along];
      const rep = new THREE.Group();
      const [bx, by] = pos(V.largeur[k] / 2 + 3.1, 0);
      rep.position.copy(aT(bx, by, V.z[k])); rep.rotation.y = -V.cap[k];
      // repère local : x vers la droite (le fond du garage est à +x, l'ouverture à −x), z le long de la voie (−z : devant), y vers le haut
      const mur = new THREE.MeshLambertMaterial({ color: 0xe9ebed }), beton = new THREE.MeshLambertMaterial({ color: 0xcfcfca });
      const boite = (mat, lx, ly, lz, x, y, z) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(lx, ly, lz), mat);
        m.position.set(x, y, z); rep.add(m); return m;
      };
      const flat = (c) => new THREE.MeshBasicMaterial({ color: c });
      const lam = (c) => new THREE.MeshLambertMaterial({ color: c });
      const D = 6, LG = 12, H = 5;                                    // profondeur (x), longueur (z), hauteur
      // coque extérieure : dessus, fond, côtés, façade percée d'une grande ouverture (9,2 m × 3,8 m)
      boite(beton, D + 0.4, 0.3, LG + 0.4, 0, H + 0.15, 0);
      boite(mur, 0.25, H, LG, D / 2, H / 2, 0);
      for (const c of [-1, 1]) boite(mur, D, H, 0.25, 0, H / 2, c * LG / 2);
      for (const c of [-1, 1]) boite(beton, 0.3, H, 1.4, -D / 2, H / 2, c * (LG / 2 - 0.7));
      boite(beton, 0.3, H - 3.8, 9.2, -D / 2, 3.8 + (H - 3.8) / 2, 0);
      boite(flat(0xd8232a), 0.18, 0.7, 10.6, -D / 2 - 0.2, 4.35, 0);   // bandeau de l'écurie
      boite(lam(0xb9bcc0), 0.1, 0.4, 9.2, -D / 2 + 0.2, 3.55, 0);        // tablier du rideau métallique relevé
      // sol, plafond, lumière
      boite(lam(0xc9ced2), D - 0.3, 0.06, LG - 0.3, 0, 0.03, 0);
      for (let k2 = -4; k2 <= 4; k2 += 2) boite(flat(0xf2c500), D - 0.3, 0.07, 0.12, 0, 0.032, k2 * 1.25);   // bandes de sol jaunes
      boite(lam(0x9aa0a6), D - 0.4, 0.06, LG - 0.4, 0, H - 0.05, 0);
      for (const z of [-4, 0, 4]) for (const x of [-1.2, 1.2]) boite(flat(0xfff6d8), 0.3, 0.05, 3, x, H - 0.1, z);   // rampes lumineuses
      for (const z of [-4, 0, 4]) {
        const pl = new THREE.PointLight(0xfff1d6, 7, 14, 1.6);
        pl.position.set(0, H - 0.8, z); rep.add(pl);
      }
      // fond : panneau de l'écurie, établi, armoires à outils
      boite(flat(0xd8232a), 0.05, 1.5, 9, D / 2 - 0.15, 3.2, 0);
      boite(flat(0xffffff), 0.06, 0.3, 4.5, D / 2 - 0.17, 3.2, 0);
      boite(lam(0x2b2f36), 0.7, 0.08, 4.2, D / 2 - 0.55, 0.95, 2.6);                         // établi
      boite(lam(0x777c82), 0.6, 0.9, 4.0, D / 2 - 0.55, 0.45, 2.6);
      for (const z of [-4.8, -3.4]) {
        boite(lam(0xc01f26), 0.7, 1.6, 1.2, D / 2 - 0.5, 0.8, z);                              // armoires à outils
        boite(lam(0x2a2c30), 0.72, 0.05, 1.22, D / 2 - 0.5, 1.62, z);
        for (const y of [0.35, 0.8, 1.25]) boite(lam(0xe5e5e5), 0.04, 0.05, 1.0, D / 2 - 0.86, y, z);   // poignées de tiroirs
      }
      // pneus : piles et râtelier sur le côté
      const gomme = new THREE.MeshLambertMaterial({ color: 0x17181a }), bande = new THREE.MeshBasicMaterial({ color: 0xf2c500 });
      for (const [x, z] of [[1.4, -5.1], [2.2, -5.1], [1.4, 5.1], [2.2, 5.1]]) {
        for (let h = 0; h < 4; h++) {
          const t = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.38, 16), gomme);
          t.position.set(x, 0.2 + h * 0.4, z); rep.add(t);
        }
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.365, 0.365, 0.04, 16), bande);
        b.position.set(x, 1.65, z); rep.add(b);
      }
      // cric roulant, bac à pneus chauffés (couvertures), lampe d'atelier
      boite(lam(0xd8232a), 0.5, 0.25, 1.4, -0.8, 0.2, 3.7);
      boite(lam(0x3a3d42), 0.18, 0.7, 0.18, -0.8, 0.5, 3.7);
      boite(lam(0x34373c), 0.9, 0.5, 1.6, 1.5, 0.28, 0.2);
      boite(flat(0xd8232a), 0.92, 0.05, 1.62, 1.5, 0.55, 0.2);
      this.scene.add(rep);
      // emplacement d'arrêt tracé au sol, devant le garage : rectangle blanc de 5,4 m × 3,2 m centré sur la voiture
      const trait = (lat, along, lx, lz) => {
        const [x, y] = pos(lat, along);
        const m = new THREE.Mesh(new THREE.BoxGeometry(lx, 0.02, lz), mat(0xffffff, { polygonOffsetFactor: -8 }));
        m.position.copy(aT(x, y, V.z[k] + 0.06)); m.rotation.y = -V.cap[k]; this.scene.add(m);
      };
      trait(3.9 - 1.6, 0, 0.14, 5.4); trait(3.9 + 1.6, 0, 0.14, 5.4); trait(3.9, -2.7, 3.2, 0.14); trait(3.9, 2.7, 3.2, 0.14);
    }
  }

  // Surface lissée passant par des sections rectangulaires arrondies (z croissant) : fuselage, nez, pontons
  lofter(sections, mat, { seg = 18, p = 3.2 } = {}) {
    const pos = [], idx = [];
    const sg = (a) => (a < 0 ? -1 : 1);
    for (const s of sections) {
      for (let j = 0; j < seg; j++) {
        const a = (2 * Math.PI * j) / seg, c = Math.cos(a), si = Math.sin(a);
        pos.push((s.dx || 0) + (s.w / 2) * sg(c) * Math.abs(c) ** (2 / p), s.yc + (s.h / 2) * sg(si) * Math.abs(si) ** (2 / p), s.z);
      }
    }
    for (let i = 0; i < sections.length - 1; i++) {
      for (let j = 0; j < seg; j++) {
        const a = i * seg + j, b = i * seg + (j + 1) % seg, c = a + seg, d = b + seg;
        idx.push(a, b, c, b, d, c);
      }
    }
    for (const [i, face] of [[0, 0], [sections.length - 1, 1]]) {      // fermeture des deux bouts
      const s = sections[i];
      pos.push(s.dx || 0, s.yc, s.z);
      const ctr = pos.length / 3 - 1;
      for (let j = 0; j < seg; j++) {
        const a = i * seg + j, b = i * seg + (j + 1) % seg;
        if (face) idx.push(ctr, a, b); else idx.push(ctr, b, a);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, mat);
  }

  construireVoiture() {
    const gr = new THREE.Group();
    this.voiture = gr;                     // position et orientation de la voiture
    const D = THREE.DoubleSide;
    const noir = new THREE.MeshLambertMaterial({ color: 0x15171a });
    const rouge = new THREE.MeshPhongMaterial({ color: 0xc8161d, shininess: 70, specular: 0x553333, side: D });
    const rougeSombre = new THREE.MeshPhongMaterial({ color: 0x8e0f15, shininess: 40, side: D });
    const carbone = new THREE.MeshPhongMaterial({ color: 0x1b1d21, shininess: 55, specular: 0x333333, side: D });
    const blanc = new THREE.MeshLambertMaterial({ color: 0xf2f2f2, side: D });
    const alu = new THREE.MeshPhongMaterial({ color: 0x9aa0a8, shininess: 80 });
    const jaune = new THREE.MeshBasicMaterial({ color: 0xf2c200 });
    this.matGomme = new THREE.MeshBasicMaterial({ color: 0xf2c200 });
    const boite = (w, h, l, mat, x, y, z, rx = 0, rz = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat);
      m.position.set(x, y, z); m.rotation.x = rx; m.rotation.z = rz;
      return m;
    };
    const barre = (a, b, r, mat) => {          // tige entre deux points (bras de suspension)
      const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, va.distanceTo(vb), 6), mat);
      m.position.copy(va).add(vb).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
      return m;
    };

    // --- Éléments vus du cockpit (devant le pilote : -Z) : nez effilé, aileron avant à deux volets, bras de suspension ---
    const cockpit = new THREE.Group();
    cockpit.add(this.lofter([
      { z: -3.75, w: 0.07, h: 0.06, yc: 0.17 }, { z: -3.3, w: 0.15, h: 0.11, yc: 0.2 },
      { z: -2.6, w: 0.26, h: 0.17, yc: 0.26 }, { z: -1.8, w: 0.32, h: 0.19, yc: 0.28 }, { z: -1.1, w: 0.4, h: 0.21, yc: 0.3 },
    ], rouge));
    // aileron avant : plan principal, deux volets étagés, plaques d'extrémité à bord supérieur incliné
    cockpit.add(boite(2.12, 0.022, 0.46, carbone, 0, 0.09, -3.82));
    cockpit.add(boite(2.02, 0.02, 0.3, rouge, 0, 0.15, -3.72, 0.15));
    cockpit.add(boite(1.9, 0.02, 0.22, rouge, 0, 0.2, -3.64, 0.25));
    cockpit.add(boite(1.74, 0.018, 0.16, rouge, 0, 0.245, -3.58, 0.35));
    for (const c of [-1, 1]) {
      cockpit.add(boite(0.025, 0.34, 0.72, rouge, c * 1.06, 0.2, -3.78));            // grandes plaques d'extrémité
      cockpit.add(boite(0.025, 0.04, 0.5, carbone, c * 1.05, 0.03, -3.8));          // patin
      cockpit.add(boite(0.02, 0.03, 0.3, carbone, c * 1.05, 0.38, -3.92));
      cockpit.add(boite(0.05, 0.05, 0.34, carbone, c * 0.18, 0.12, -3.5));          // pylônes
      // bras de suspension avant : deux triangles vers chaque roue
      cockpit.add(barre([c * 0.22, 0.28, -2.7], [c * 0.9, 0.37, -2.55], 0.014, carbone));
      cockpit.add(barre([c * 0.22, 0.28, -2.3], [c * 0.9, 0.37, -2.45], 0.014, carbone));
      cockpit.add(barre([c * 0.22, 0.15, -2.75], [c * 0.9, 0.22, -2.55], 0.014, carbone));
      cockpit.add(barre([c * 0.22, 0.15, -2.35], [c * 0.9, 0.22, -2.45], 0.014, carbone));
      cockpit.add(boite(0.28, 0.1, 0.35, carbone, c * 0.96, 0.37, -2.5));            // conduit de frein
    }
    this.cockpit = cockpit;
    gr.add(cockpit);

    // --- Roues : pneu arrondi (lathe), flanc coloré selon la gomme, jante et écrou central ---
    this.roues = []; this.rouesToutes = [];
    const rouePart = (x, z, avant) => {
      const R = avant ? 0.36 : 0.37, W = avant ? 0.38 : 0.48, cote = Math.sign(x);   // diamètres 720 et 740 mm, comme les monoplaces récentes
      const pivot = new THREE.Group();
      pivot.position.set(x, R, z);
      const tourne = new THREE.Group();
      const demi = W / 2, r = R, ep = 0.07;
      const profil = [[0.22, -demi], [r - ep, -demi], [r - 0.02, -demi + 0.03], [r, -demi + 0.08], [r, demi - 0.08],
        [r - 0.02, demi - 0.03], [r - ep, demi], [0.22, demi]].map(([a, b]) => new THREE.Vector2(a, b));
      const pneu = new THREE.Mesh(new THREE.LatheGeometry(profil, 28), noir);
      pneu.rotation.z = Math.PI / 2;
      const jante = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, W - 0.04, 20), alu);
      jante.rotation.z = Math.PI / 2;
      const ext = cote * (demi + 0.002);
      const bague = new THREE.Mesh(new THREE.TorusGeometry(r - 0.075, 0.012, 6, 28), this.matGomme);
      bague.rotation.y = Math.PI / 2; bague.position.x = ext - cote * 0.004;
      const disque = new THREE.Mesh(new THREE.CircleGeometry(0.21, 20), rouge);         // cache de jante
      disque.rotation.y = cote * Math.PI / 2; disque.position.x = ext + cote * 0.004;
      const ecrou = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 8), jaune);
      ecrou.rotation.z = Math.PI / 2; ecrou.position.x = ext + cote * 0.012;
      tourne.add(pneu, jante, bague, disque, ecrou);
      // rayures de pneu pour que la rotation se voie
      for (let k = 0; k < 6; k++) {
        const t = new THREE.Mesh(new THREE.BoxGeometry(W * 0.4, 0.02, 0.02), new THREE.MeshLambertMaterial({ color: 0x2a2d33 }));
        const a = (k * Math.PI) / 3;
        t.position.set(0, Math.cos(a) * (r - 0.002), Math.sin(a) * (r - 0.002)); t.rotation.x = -a;
        tourne.add(t);
      }
      pivot.add(tourne);
      gr.add(pivot);
      this.rouesToutes.push({ tourne, R });
      if (avant) this.roues.push(pivot);
    };
    rouePart(-1.02, -2.5, true); rouePart(1.02, -2.5, true);
    rouePart(-0.98, 1.5, false); rouePart(0.98, 1.5, false);

    // --- Carrosserie : « corps » est toujours visible (pontons, plancher, ailerons, roues arrière), « exterieur » seulement
    // dans la vue de derrière (dessus du fuselage fermé, casque), « habitacle » seulement depuis le cockpit ---
    const corps = new THREE.Group();
    const ext = new THREE.Group();
    // fuselage : dessus fermé devant et autour du pilote (vue de derrière), capot moteur effilé derrière (toujours)
    ext.add(this.lofter([
      { z: -1.1, w: 0.4, h: 0.21, yc: 0.3 }, { z: -0.6, w: 0.6, h: 0.38, yc: 0.4 }, { z: -0.1, w: 0.68, h: 0.44, yc: 0.45 },
      { z: 0.5, w: 0.6, h: 0.5, yc: 0.5 },
    ], rouge));
    corps.add(this.lofter([
      { z: 0.5, w: 0.6, h: 0.5, yc: 0.5 }, { z: 1.2, w: 0.42, h: 0.42, yc: 0.5 }, { z: 1.9, w: 0.24, h: 0.3, yc: 0.48 }, { z: 2.25, w: 0.16, h: 0.2, yc: 0.46 },
    ], rouge));
    // pontons : entrée d'air à l'avant, flancs creusés vers l'arrière
    for (const c of [-1, 1]) {
      corps.add(this.lofter([
        { z: -0.95, w: 0.36, h: 0.32, yc: 0.4, dx: c * 0.55 }, { z: -0.4, w: 0.5, h: 0.5, yc: 0.45, dx: c * 0.58 },
        { z: 0.3, w: 0.52, h: 0.48, yc: 0.43, dx: c * 0.58 }, { z: 1.0, w: 0.36, h: 0.3, yc: 0.35, dx: c * 0.48 }, { z: 1.65, w: 0.16, h: 0.16, yc: 0.27, dx: c * 0.32 },
      ], rouge));
      corps.add(boite(0.3, 0.2, 0.03, noir, c * 0.58, 0.4, -0.96));              // entrée d'air du radiateur
      corps.add(boite(0.02, 0.3, 0.5, rougeSombre, c * 0.78, 0.26, -0.65));         // déflecteur
      // aileron arrière : plaques d'extrémité
      corps.add(boite(0.025, 0.62, 0.62, rouge, c * 0.62, 0.95, 2.0));
      corps.add(boite(0.02, 0.04, 0.3, carbone, c * 0.62, 1.27, 1.95));
      // bras de suspension arrière
      corps.add(barre([c * 0.2, 0.3, 1.25], [c * 0.88, 0.36, 1.5], 0.016, carbone));
      corps.add(barre([c * 0.2, 0.3, 1.75], [c * 0.88, 0.36, 1.5], 0.016, carbone));
      corps.add(barre([c * 0.2, 0.15, 1.3], [c * 0.88, 0.22, 1.5], 0.016, carbone));
      // déflecteur de plancher, devant la roue arrière
      corps.add(boite(0.02, 0.18, 0.5, carbone, c * 0.97, 0.16, 0.7));
    }
    // plancher à effet de sol, avec diffuseur relevé à l'arrière
    corps.add(boite(1.5, 0.035, 3.3, carbone, 0, 0.1, 0.0));
    corps.add(boite(1.2, 0.035, 0.7, carbone, 0, 0.2, 1.95, -0.3));
    corps.add(boite(0.9, 0.03, 0.5, noir, 0, 0.12, -1.45));
    // prise d'air derrière la tête du pilote, ailette sur le capot moteur
    corps.add(this.lofter([
      { z: 0.6, w: 0.22, h: 0.3, yc: 0.9 }, { z: 0.98, w: 0.26, h: 0.32, yc: 0.84 }, { z: 1.4, w: 0.12, h: 0.2, yc: 0.7 },
    ], rouge, { seg: 12 }));
    corps.add(boite(0.012, 0.2, 0.05, noir, 0, 0.9, 0.58));                        // ouverture de la prise d'air
    corps.add(boite(0.02, 0.3, 1.2, rouge, 0, 0.66, 1.3, 0.0));                    // ailette du capot
    // pilote : casque blanc à visière sombre, volant
    const casque = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), new THREE.MeshPhongMaterial({ color: 0xf6f6f6, shininess: 90 }));
    casque.position.set(0, 0.72, -0.05); casque.scale.set(0.95, 1, 1.15);
    const visiere = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.1), new THREE.MeshPhongMaterial({ color: 0x14171c, shininess: 120 }));
    visiere.position.set(0, 0.73, -0.18);
    ext.add(casque, visiere);
    // aileron arrière : plan principal, volet supérieur (DRS), « beam wing » et feu de pluie
    corps.add(boite(1.24, 0.03, 0.34, carbone, 0, 0.8, 2.0));
    corps.add(boite(1.24, 0.025, 0.26, rouge, 0, 1.05, 2.02, 0.35));
    corps.add(boite(0.9, 0.02, 0.2, carbone, 0, 0.5, 2.25));
    corps.add(boite(0.12, 0.4, 0.04, carbone, 0, 0.62, 2.0));
    corps.add(boite(0.05, 0.09, 0.02, new THREE.MeshBasicMaterial({ color: 0xff2020 }), 0, 0.52, 2.3));
    // sortie d'échappement
    const ech = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.2, 10), alu);
    ech.rotation.x = Math.PI / 2; ech.position.set(0, 0.58, 2.2);
    corps.add(ech);
    this.corps = corps;
    gr.add(corps);
    this.exterieur = ext;
    gr.add(ext);
    this.construireHabitacle(gr, { boite, barre });
    // Plate-forme de la caméra : fixée à la voiture, c'est elle qui place la tête du pilote (la caméra y est reliée,
    // le casque ne fait que tourner et bouger la caméra à l'intérieur)
    this.plateforme = new THREE.Group();
    this.plateforme.add(this.camera);
    gr.add(this.plateforme);
    this.construireInterieur(gr);
    this.scene.add(gr);
  }

  // Baquet : tout ce qui entoure le pilote quand on est dans la voiture (parois du monocoque, bourrelet, siège, appui-tête,
  // harnais, tablier devant le volant). Repère de la voiture : x droite, y haut, -z devant ; les yeux sont à (0 ; 0,8 ; 0).
  construireHabitacle(gr, { boite, barre }) {
    const hab = new THREE.Group();
    const D = THREE.DoubleSide;
    const coussin = new THREE.MeshLambertMaterial({ color: 0x2b2e35 });
    const rouge = new THREE.MeshPhongMaterial({ color: 0xc8161d, shininess: 70, side: D });
    // Parois du baquet : le flanc de la carrosserie lui-même, rouge, dans la ligne du tablier et du capot moteur (profil vu de côté : z, hauteur).
    // Pas de bourrelet ni de panneau sombre sur les côtés.
    const profil = [[-0.72, 0.55], [-0.55, 0.6], [-0.38, 0.64], [0.2, 0.65], [0.62, 0.75], [0.62, 0.3], [-0.72, 0.3]];
    const forme = new THREE.Shape();
    profil.forEach(([z, y], k) => (k ? forme.lineTo(-z, y) : forme.moveTo(-z, y)));   // x local = -z de la voiture (nez vers -Z)
    for (const c of [-1, 1]) {
      const g = new THREE.ExtrudeGeometry(forme, { depth: 0.03, bevelEnabled: false });
      const m = new THREE.Mesh(g, rouge);
      m.rotation.y = Math.PI / 2;                                                       // extrusion vers +x
      m.position.set(c * 0.3 - 0.015, 0, 0);
      hab.add(m);
    }
    const siege = boite(0.46, 0.4, 0.08, coussin, 0, 0.42, 0.4); siege.rotation.x = 0.3;      // dossier bas : s'arrête sous les épaules, la tête peut partir en arrière
    hab.add(siege);
    hab.add(boite(0.46, 0.04, 1.15, coussin, 0, 0.22, -0.18));                    // assise
    hab.add(boite(0.6, 0.7, 0.05, rouge, 0, 0.45, 0.62));                         // cloison arrière
    // tablier : dessus du fuselage devant le volant, avec la prise de la colonne de direction
    hab.add(this.lofter([
      { z: -1.1, w: 0.4, h: 0.21, yc: 0.3 }, { z: -0.9, w: 0.5, h: 0.32, yc: 0.45 }, { z: -0.62, w: 0.6, h: 0.26, yc: 0.5 },
    ], rouge));
    this.habitacle = hab;
    gr.add(hab);
  }

  // Intérieur du cockpit vu seulement dans le casque : volant qui tourne avec la colonne de direction, afficheur
  construireInterieur(gr) {
    const interieur = new THREE.Group();
    const sombre = new THREE.MeshLambertMaterial({ color: 0x1a1c20 });
    const volant = new THREE.Group();
    volant.add(new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.03), sombre));
    for (const cote of [-1, 1]) {
      const poignee = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.13, 12), new THREE.MeshLambertMaterial({ color: 0x2c2f35 }));
      poignee.position.set(cote * 0.16, -0.015, 0);
      volant.add(poignee);
      const bouton = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.01, 10), new THREE.MeshBasicMaterial({ color: cote < 0 ? 0xd8232a : 0x2f6fdf }));
      bouton.rotation.x = Math.PI / 2; bouton.position.set(cote * 0.1, 0.02, 0.02);
      volant.add(bouton);
    }
    const bandeau = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.012, 0.012), new THREE.MeshBasicMaterial({ color: 0xf2c200 }));
    bandeau.position.set(0, 0.052, 0.016);
    volant.add(bandeau);
    const pivot = new THREE.Group();      // la direction fait tourner le volant autour de son axe
    pivot.add(volant);
    const support = new THREE.Group();
    support.add(pivot);
    support.position.set(0, 0.45, -0.5);
    support.rotation.x = -0.45;
    interieur.add(support);
    this.volant3d = pivot;
    // Afficheur (texture dessinée) au-dessus du volant
    this.toileTableau = document.createElement("canvas");
    this.toileTableau.width = 512; this.toileTableau.height = 256;
    this.textureTableau = new THREE.CanvasTexture(this.toileTableau);
    this.textureTableau.colorSpace = THREE.SRGBColorSpace;
    const tableau = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.14), new THREE.MeshBasicMaterial({ map: this.textureTableau }));
    tableau.position.set(0, 0.75, -0.85);       // au-dessus du bord du tablier (0,63 m) : rien ne le cache
    tableau.rotation.x = -0.45;
    interieur.add(tableau);
    // Appui-tête et arceau : repères autour de la tête
    interieur.visible = false;
    this.interieur = interieur;
    gr.add(interieur);
  }

  // Dessine l'afficheur du cockpit : d = { vitesse, rapport, tour, temps, meilleur, pneu, usurePneu, couleurPneu, tfrein, usureFrein, annonce }
  majTableau(d) {
    const g = this.toileTableau.getContext("2d");
    g.fillStyle = "#06080c"; g.fillRect(0, 0, 512, 256);
    g.fillStyle = "#fff"; g.textAlign = "center";
    g.font = "bold 120px system-ui"; g.fillText(String(d.vitesse), 190, 125);
    g.font = "28px system-ui"; g.fillStyle = "#9aa4b2"; g.fillText("km/h", 190, 160);
    g.fillStyle = "#ffd24a"; g.font = "bold 110px system-ui"; g.fillText(String(d.rapport), 430, 125);
    g.fillStyle = "#9aa4b2"; g.font = "24px system-ui"; g.fillText("rapport", 430, 155);
    g.textAlign = "left"; g.fillStyle = "#fff"; g.font = "bold 30px system-ui";
    g.fillText(`${d.tour}   ${d.temps}`, 16, 200);
    g.font = "26px system-ui"; g.fillStyle = "#9aa4b2";
    g.fillText(`meilleur ${d.meilleur}`, 16, 238);
    g.fillStyle = d.couleurPneu; g.beginPath(); g.arc(300, 192, 10, 0, 7); g.fill();
    g.fillStyle = "#fff"; g.fillText(`pneus ${d.usurePneu} %`, 318, 200);
    g.fillStyle = "#9aa4b2"; g.fillText(`freins ${d.tfrein} °C · ${d.usureFrein} %`, 268, 238);
    // voyant d'arrêt au stand (en haut à droite) : clignote tant que l'arrêt est demandé, fixe à l'arrêt
    if (d.stand) {
      const allume = d.stand === "fixe" || Math.floor(performance.now() / 350) % 2 === 0;
      g.fillStyle = allume ? "#ff9d1c" : "#3a3326"; g.beginPath(); g.arc(468, 38, 24, 0, 7); g.fill();
      g.fillStyle = allume ? "#2a1700" : "#7a6a4a"; g.font = "bold 18px system-ui"; g.textAlign = "center"; g.fillText("STAND", 468, 45);
    }
    if (d.annonce) {                                 // l'annonce est réduite pour tenir dans la largeur de l'afficheur ; une 2e ligne facultative donne un détail (écart)
      g.fillStyle = "rgba(0,0,0,.8)"; g.fillRect(0, 70, 512, 90); g.fillStyle = "#ffd24a"; g.textAlign = "center";
      let taille = 38; g.font = `bold ${taille}px system-ui`;
      while (taille > 18 && g.measureText(d.annonce).width > 488) { taille -= 2; g.font = `bold ${taille}px system-ui`; }
      g.fillText(d.annonce, 256, d.annonce2 ? 112 : 125);
      if (d.annonce2) { g.fillStyle = "#fff"; g.font = "bold 28px system-ui"; g.fillText(d.annonce2, 256, 148); }
    }
    this.textureTableau.needsUpdate = true;
  }

  get enVR() { return this.r.xr.isPresenting; }

  async verifierVR() {
    try { return !!(navigator.xr && await navigator.xr.isSessionSupported("immersive-vr")); } catch { return false; }
  }

  async entrerVR() {
    const session = await navigator.xr.requestSession("immersive-vr", { optionalFeatures: ["local-floor"] });
    await this.r.xr.setSession(session);
    session.addEventListener("end", () => { this.interieur.visible = false; });
    return session;
  }

  sortirVR() { this.r.xr.getSession()?.end(); }

  // Place la caméra et la voiture selon l'état de la voiture ; mode : "cockpit" ou "poursuite"
  // Pluie : traits qui tombent autour de la voiture (positions fixes dans le monde : la voiture les traverse), inclinés par la vitesse.
  construirePluie() {
    const N = 1600;
    this.pluieN = N;
    this.pluieGraines = new Float32Array(N * 3);
    for (let i = 0; i < N * 3; i++) this.pluieGraines[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 6), 3));
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xd5deea, transparent: true, opacity: 0.55, depthWrite: false }));
    l.frustumCulled = false; l.visible = false;
    this.pluie3d = l;
    this.scene.add(l);
  }
  // Météo à l'écran : m = { intensite (mm/h), eau (mm sous la voiture) } ; v : voiture ; t : temps de simulation. Ciel gris, brouillard, route sombre, pluie.
  fixerMeteo(m, v, t) {
    const cible = m ? Math.min(1, m.intensite / 12) : 0, eau = m ? Math.min(1, m.eau / 0.6) : 0;
    this.meteoR += (cible - this.meteoR) * 0.05; this.meteoW += (eau - this.meteoW) * 0.1;
    const r = this.meteoR, w = this.meteoW;
    if (!this.cielNormal) { this.cielNormal = this.scene.background; this.cielPluie = new THREE.Color(0x9aa5b0); }
    this.scene.background = r > 0.04 ? this.cielPluie.setRGB(0.81 + (0.6 - 0.81) * r, 0.88 + (0.65 - 0.88) * r, 0.93 + (0.7 - 0.93) * r) : this.cielNormal;
    this.matChaussee.color.setRGB(1 - 0.45 * w, 1 - 0.43 * w, 1 - 0.38 * w);
    const L = this.pluie3d;
    if (r < 0.02) { L.visible = false; return; }
    L.visible = true;
    const N = this.pluieN, n = Math.max(40, Math.floor(N * r)), pos = L.geometry.attributes.position.array, s = this.pluieGraines;
    const bx = v.x, by = v.z, bz = -v.y, fx = Math.sin(v.cap), fz = -Math.cos(v.cap), k = v.v * 0.03;
    for (let i = 0; i < n; i++) {
      const dx = (((s[i * 3] * 50 - bx) % 50) + 75) % 50 - 25, dz = (((s[i * 3 + 1] * 50 - bz) % 50) + 75) % 50 - 25;
      const dy = (((s[i * 3 + 2] * 16 - t * 12) % 16) + 16) % 16 - 1;
      const x = bx + dx, y = by + dy, z = bz + dz;
      pos[i * 6] = x; pos[i * 6 + 1] = y; pos[i * 6 + 2] = z;
      pos[i * 6 + 3] = x + fx * k; pos[i * 6 + 4] = y + 0.5; pos[i * 6 + 5] = z + fz * k;
    }
    L.geometry.attributes.position.needsUpdate = true;
    L.geometry.setDrawRange(0, n * 2);
  }
  // Voiture de commissaire : berline sportive argentée (nez vers -Z comme la voiture), bandeau de feux orange clignotants sur le toit.
  construireCommissaire() {
    const g = new THREE.Group();
    this.matsCommissaire = [];
    const mat = (m) => { this.matsCommissaire.push(m); return m; };
    const argent = mat(new THREE.MeshPhongMaterial({ color: 0xc3c8cf, shininess: 90, specular: 0x666666 }));
    const vert = mat(new THREE.MeshPhongMaterial({ color: 0x0d6b57, shininess: 60 }));
    const verre = mat(new THREE.MeshPhongMaterial({ color: 0x101820, shininess: 120, specular: 0x8899aa }));
    const noir = mat(new THREE.MeshLambertMaterial({ color: 0x15171a }));
    const boite = (w, h, l, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), m); o.position.set(x, y, z); g.add(o); return o; };
    boite(1.95, 0.5, 4.7, argent, 0, 0.55, 0);                       // caisse
    boite(1.9, 0.12, 4.7, vert, 0, 0.3, 0);                          // bas de caisse
    boite(1.55, 0.42, 2.0, verre, 0, 1.0, 0.35);                     // habitacle vitré
    boite(1.5, 0.05, 1.6, argent, 0, 1.24, 0.4);                     // toit
    boite(1.8, 0.14, 0.5, noir, 0, 0.36, -2.4);                      // lame avant
    boite(1.4, 0.1, 0.5, noir, 0, 1.1, 2.3);                         // aileron arrière
    for (const sx of [-1, 1]) for (const z of [-1.45, 1.4]) {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.28, 16), noir);
      r.rotation.z = Math.PI / 2; r.position.set(sx * 0.95, 0.36, z); g.add(r);
    }
    const rouge = mat(new THREE.MeshBasicMaterial({ color: 0xff2020 }));            // feux arrière : la voiture se repère de loin dans le tunnel
    for (const sx of [-1, 1]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.1, 0.05), rouge); f.position.set(sx * 0.62, 0.7, 2.36); g.add(f); }
    this.feuxCommissaire = [0, 1].map((k) => {
      const m = mat(new THREE.MeshBasicMaterial({ color: 0xff9a00 }));
      const o = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.12, 0.22), m);
      o.position.set(k ? 0.36 : -0.36, 1.33, 0.4); g.add(o);
      return m;
    });
    g.visible = false;
    this.commissaire = g;
    this.scene.add(g);
  }
  // Place la voiture de commissaire (objet `VoitureCommissaire` du moteur, ou null) ; `t` : temps de simulation (clignotement des feux)
  fixerCommissaire(sc, pente, t) {
    const g = this.commissaire;
    if (!g) return;
    if (!sc) { g.visible = false; return; }
    g.visible = true;
    g.position.copy(aT(sc.x, sc.y, sc.z));
    g.rotation.order = "YXZ";
    g.rotation.set(Math.atan(pente) * (this.enVR ? 0.6 : 1), -sc.cap, 0);
    const o = sc.opacite;
    for (const m of this.matsCommissaire) { m.transparent = o < 1; m.opacity = o; }
    const ph = Math.floor(t / 0.15) % 2;
    this.feuxCommissaire[0].color.set(ph ? 0xff9a00 : 0x3a2200);
    this.feuxCommissaire[1].color.set(ph ? 0x3a2200 : 0xff9a00);
  }
  // Voiture fantôme : copie transparente de la carrosserie de la voiture, teintée de bleu (les pièces rouges deviennent bleues). Les parties vues du
  // pilote seulement (baquet, volant, afficheur, caméra) n'y sont pas ; les roues ne tournent pas.
  construireFantome() {
    const g = new THREE.Group();
    this.matGommeF = new THREE.MeshBasicMaterial({ color: 0xf2c200, transparent: true, opacity: 0.5, depthWrite: false });
    for (const partie of [this.cockpit, this.corps, this.exterieur]) {
      if (!partie) continue;
      const c = partie.clone(true);
      c.visible = true;
      c.traverse((o) => {
        if (!o.isMesh) return;
        o.renderOrder = 5;
        if (o.material === this.matGomme) { o.material = this.matGommeF; return; }
        const m = o.material.clone();
        const col = m.color;
        if (col && col.r > 1.6 * col.g && col.r > 1.6 * col.b) col.setRGB(0.12, 0.42, 0.95);       // pièces rouges -> bleu
        m.transparent = true; m.opacity = 0.42; m.depthWrite = false;
        o.material = m;
      });
      g.add(c);
    }
    g.visible = false;
    this.fantome = g;
    this.scene.add(g);
  }
  // Place le fantôme (voiture du moteur, ou null pour le cacher)
  fixerFantome(v, pente) {
    const g = this.fantome;
    if (!g) return;
    if (!v) { g.visible = false; return; }
    g.visible = true;
    g.position.copy(aT(v.x, v.y, v.z));
    g.rotation.order = "YXZ";
    g.rotation.set(Math.atan(pente) * (this.enVR ? 0.6 : 1), -v.cap, 0);
    this.matGommeF.color.set(v.couleurGomme || "#f2c200");
  }
  mettreAJour(v, mode, pente) {
    const g = this.voiture;
    g.position.copy(aT(v.x, v.y, v.z));
    const tangage = Math.atan(pente);
    g.rotation.set(0, 0, 0);
    g.rotation.order = "YXZ";
    g.rotation.y = -v.cap;
    g.rotation.x = tangage;
    for (const r of this.roues) r.rotation.y = -v.delta;
    const maintenant = performance.now();
    const dt = Math.min(0.1, (maintenant - (this.tRoues || maintenant)) / 1000);
    this.tRoues = maintenant;
    for (const w of this.rouesToutes) w.tourne.rotation.x -= (v.v / w.R) * dt;       // les roues tournent avec la vitesse
    this.matGomme.color.set(v.couleurGomme || "#f2c200");
    const vr = this.enVR;
    if (vr) g.rotation.x = tangage * 0.6;                      // tangage atténué dans le casque (confort)
    if (this.volant3d) this.volant3d.rotation.z = -v.delta * 10;
    const cockpit = mode === "cockpit" || vr;
    this.exterieur.visible = !cockpit;
    this.corps.visible = !cockpit || vr;         // pontons et plancher : dans le casque seulement (sur l'écran ils cachent la vue)
    this.habitacle.visible = cockpit;           // le baquet entoure le pilote, dans le casque comme sur l'écran (vue subjective)
    this.interieur.visible = vr;
    this.cockpit.visible = true;
    const pl = this.plateforme;
    if (vr) {
      pl.position.set(0, HAUTEUR_YEUX, 0); pl.rotation.set(0, 0, 0);     // la tête bouge dans le casque : on ne touche pas à la caméra
    } else {
      this.camera.fov = cockpit ? 85 : 62;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(0, 0, 0); this.camera.rotation.set(0, 0, 0);
      if (cockpit) { pl.position.set(0, HAUTEUR_YEUX, 0); pl.rotation.set(0, 0, 0); }
      else { pl.position.set(0, 2.4, 7.5); pl.rotation.set(-0.12, 0, 0); }
    }
    // Ambiance du tunnel : la lumière baisse progressivement sur 30 m après l'entrée (adaptation de l'œil) et remonte à la sortie
    const t = this.piste.tunnel;
    let f = 0;
    if (t) {
      const prof = Math.min(v.s - t.debut, t.fin - v.s);
      f = prof <= 0 ? 0 : Math.min(1, prof / 30);
      f = f * f * (3 - 2 * f);
    }
    const lerp = (a, b) => a + (b - a) * f;
    const R = this.meteoR || 0;                                   // temps de pluie : lumière plus faible, brouillard gris et plus proche
    this.lumiereHemi.intensity = lerp(1.15 * (1 - 0.25 * R), 0.5);
    this.soleil.intensity = lerp(1.7 * (1 - 0.7 * R), 0.3);
    this.scene.fog.color.setRGB(lerp(0.812 - 0.25 * R, 0.02), lerp(0.878 - 0.23 * R, 0.02), lerp(0.933 - 0.22 * R, 0.02));
    this.scene.fog.near = lerp(250 * (1 - 0.7 * R), 30); this.scene.fog.far = lerp(1400 * (1 - 0.65 * R), 520);   // la sortie du tunnel reste visible de loin
    this.r.render(this.scene, this.camera);
  }
}
