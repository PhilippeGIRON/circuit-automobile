// Environnement réel du circuit : terrain (LiDAR HD de l'IGN) et immeubles (BD TOPO de l'IGN), fabriqués par
// circuit/relever_monaco.py. Repère local de la piste : x est, y nord, z altitude (m).

export async function chargerEnvironnement() {
  try {
    const [t, b, bin] = await Promise.all([
      fetch("/static/terrain.json").then((r) => r.json()),
      fetch("/static/batiments.json").then((r) => r.json()),
      fetch("/static/terrain.bin").then((r) => r.arrayBuffer()),
    ]);
    const h = new Int16Array(bin);
    if (h.length !== t.nx * t.ny) throw new Error("terrain.bin n'a pas la taille attendue");
    return { terrain: { ...t, h }, batiments: b.b };
  } catch (e) {
    console.warn("Environnement réel indisponible, décor simplifié :", e);
    return null;
  }
}
