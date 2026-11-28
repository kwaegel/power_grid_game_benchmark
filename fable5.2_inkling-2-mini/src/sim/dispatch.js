// Cost-ordered dispatch over the network.
//
// Uses an exact min-cost flow (successive shortest paths with potentials)
// that respects capacity on every line at once. Deterministic for fixed inputs.

export function solveFlow({ lines, supplies, demands, interruptibleFactories }) {
  // supplies: [{ key, siteId, cap, cost }]
  // demands: { consumerId: demandMW }
  // interruptibleFactories: { consumerId: dropCost }  (factory can be dropped at cost)

  // ---- collect nodes ----------------------------------------------------------
  const mapNodes = new Set();
  for (const ln of lines) { mapNodes.add(ln.a); mapNodes.add(ln.b); }
  for (const d of Object.keys(demands)) mapNodes.add(d);

  // plant supply nodes: unique per supply
  const targetPlants = supplies.filter(s => s.cap > 0);
  const plantNodes = targetPlants.map((s, i) => `__supply_${s.key}__`);

  const S = '__S__', T = '__T__';
  const nodeIdList = [S, ...Array.from(mapNodes), ...plantNodes, T];
  const idx = new Map(nodeIdList.map((id, i) => [id, i]));
  const N = nodeIdList.length;

  // ---- edges -------------------------------------------------------------------
  const edges = [];
  const addEdge = (u, v, cap, cost) => {
    const i = edges.length;
    edges.push({ u: idx.get(u), v: idx.get(v), cap, cost, flow: 0, rev: i + 1 });
    edges.push({ u: idx.get(v), v: idx.get(u), cap: 0, cost: -cost, flow: 0, rev: i });
    return i;
  };

  // Lines (bidirectional, separate arcs per direction)
  for (const ln of lines) {
    if (ln.cap <= 0) continue;
    addEdge(ln.a, ln.b, ln.cap, 0);
    addEdge(ln.b, ln.a, ln.cap, 0);
  }

  // Plant supplies: S -> plant (supply cap, cost 0), plant -> site (cap, cost 0)
  const plantArc = new Map();    // key -> S->plant edge idx
  const supplyNodeFor = new Map(); // key -> plant node id
  for (let i = 0; i < targetPlants.length; i++) {
    const s = targetPlants[i];
    const pNode = plantNodes[i];
    // Cost-ordered dispatch: charge the supply-side arc with the unit cost so
    // the SSP prefers the cheapest sources first (wind/solar -> nuclear ->
    // hydro/storage -> coal -> gas -> imports).
    plantArc.set(s.key, addEdge(S, pNode, s.cap, s.cost || 0));
    addEdge(pNode, s.siteId, s.cap, 0);
    supplyNodeFor.set(s.key, pNode);
  }

  // Demands: consumer -> T (cap demand, cost 0). Optional drop arc.
  const demandArc = new Map();
  const dropArc = new Map();
  for (const [consumerId, demand] of Object.entries(demands)) {
    if (demand <= 0) continue;
    demandArc.set(consumerId, addEdge(consumerId, T, demand, 0));
    if (interruptibleFactories && interruptibleFactories[consumerId] != null) {
      dropArc.set(consumerId, addEdge(consumerId, T, demand, interruptibleFactories[consumerId]));
    }
  }

  // ---- SSP ---------------------------------------------------------------------
  const totalDemand = Object.values(demands).reduce((a, b) => a + b, 0);
  const totalSupply = targetPlants.reduce((a, s) => a + s.cap, 0);

  const potentials = new Array(N).fill(0);
  let delivered = 0;
  const maxIter = 2000;
  for (let iter = 0; iter < maxIter; iter++) {
    if (delivered >= Math.min(totalDemand, totalSupply)) break;
    // Dijkstra with potentials
    const dist = new Array(N).fill(Infinity);
    const prevEdge = new Array(N).fill(-1);
    const prevNode = new Array(N).fill(-1);
    const visited = new Array(N).fill(false);
    const S_ = idx.get(S);
    dist[S_] = 0;
    for (let i = 0; i < N; i++) {
      let u = -1, best = Infinity;
      for (let j = 0; j < N; j++) {
        if (!visited[j] && dist[j] < best) { best = dist[j]; u = j; }
      }
      if (u === -1 || best === Infinity) break;
      visited[u] = true;
      if (u === idx.get(T)) break;
      for (let e = 0; e < edges.length; e++) {
        if (edges[e].u !== u) continue;
        const cap = edges[e].cap - edges[e].flow;
        if (cap <= 0) continue;
        const v = edges[e].v;
        const rc = edges[e].cost + potentials[u] - potentials[v];
        const nd = dist[u] + rc;
        if (nd < dist[v]) { dist[v] = nd; prevNode[v] = u; prevEdge[v] = e; }
      }
    }
    if (prevNode[idx.get(T)] === -1) break;
    for (let i = 0; i < N; i++) if (dist[i] < Infinity) potentials[i] += dist[i];

    let pathCap = Infinity;
    for (let v = idx.get(T); v !== S_; v = prevNode[v]) {
      const e = prevEdge[v];
      pathCap = Math.min(pathCap, edges[e].cap - edges[e].flow);
    }
    if (pathCap <= 0 || !isFinite(pathCap)) break;
    for (let v = idx.get(T); v !== S_; v = prevNode[v]) {
      const e = prevEdge[v];
      edges[e].flow += pathCap;
      edges[edges[e].rev].flow -= pathCap;
    }
    delivered += pathCap;
  }

  // ---- Results ------------------------------------------------------------------
  const siteDelivered = new Map(); // key -> used MW
  for (const [key, eIdx] of plantArc) {
    siteDelivered.set(key, edges[eIdx].flow);
  }
  const served = {};
  for (const [consumerId, eIdx] of demandArc) served[consumerId] = edges[eIdx].flow;
  const dropped = {};
  for (const [consumerId, eIdx] of dropArc) dropped[consumerId] = edges[eIdx].flow;
  const lineFlows = new Map();
  for (const ln of lines) {
    let flow = 0;
    for (let e = 0; e < edges.length; e++) {
      const ed = edges[e];
      // Only forward arcs carry real flow; reverse residual arcs (cap 0) are excluded
      if (ed.cap === 0) continue;
      const a = nodeIdList[ed.u], b = nodeIdList[ed.v];
      if (a === ln.a && b === ln.b) flow += ed.flow;
      else if (a === ln.b && b === ln.a) flow -= ed.flow;
    }
    lineFlows.set(`${ln.a}|${ln.b}`, flow);
  }

  return {
    siteDelivered: siteDelivered,
    served,
    dropped,
    lineFlows,
    totalDelivered: delivered,
  };
}
