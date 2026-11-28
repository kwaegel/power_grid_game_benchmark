// Min-cost flow by successive shortest paths (SPFA / Bellman-Ford queue). The graph is tiny
// (a few dozen nodes, a few hundred arcs) so this is fast enough and, being purely sequential
// with a fixed arc order, gives exactly the same answer for the same inputs.

export class FlowGraph {
  n: number;
  head: number[];
  to: number[] = [];
  next: number[] = [];
  cap: number[] = [];
  cost: number[] = [];
  flow: number[] = [];

  constructor(n: number) {
    this.n = n;
    this.head = new Array(n).fill(-1);
  }

  /** Adds an arc u->v and its residual; returns the forward arc index. */
  addArc(u: number, v: number, cap: number, cost: number): number {
    const i = this.to.length;
    this.to.push(v, u);
    this.cap.push(Math.max(0, cap), 0);
    this.cost.push(cost, -cost);
    this.flow.push(0, 0);
    this.next.push(this.head[u], this.head[v]);
    this.head[u] = i;
    this.head[v] = i + 1;
    return i;
  }

  /** Undirected capacity: two arcs that share capacity is approximated by two independent arcs
   * with the same limit; since a min-cost solution never pushes flow both ways (that would only add
   * cost), the net flow respects the capacity. */
  addEdge(u: number, v: number, cap: number, cost: number): [number, number] {
    return [this.addArc(u, v, cap, cost), this.addArc(v, u, cap, cost)];
  }

  residual(i: number): number {
    return this.cap[i] - this.flow[i];
  }

  /** Push flow from s to t while the cheapest path has negative cost (i.e. is worth it). */
  solve(s: number, t: number, maxIter = 10000): { flow: number; cost: number } {
    const n = this.n;
    const dist = new Float64Array(n);
    const inq = new Uint8Array(n);
    const prevArc = new Int32Array(n);
    const queue = new Int32Array(n * 64 + 16);
    let totalFlow = 0;
    let totalCost = 0;
    const EPS = 1e-9;
    for (let iter = 0; iter < maxIter; iter++) {
      dist.fill(Infinity);
      prevArc.fill(-1);
      dist[s] = 0;
      let qh = 0, qt = 0;
      queue[qt++] = s;
      inq[s] = 1;
      let count = 0;
      while (qh !== qt) {
        const u = queue[qh];
        qh = (qh + 1) % queue.length;
        inq[u] = 0;
        const du = dist[u];
        for (let e = this.head[u]; e !== -1; e = this.next[e]) {
          if (this.cap[e] - this.flow[e] > EPS) {
            const v = this.to[e];
            const nd = du + this.cost[e];
            if (nd < dist[v] - 1e-6) {
              dist[v] = nd;
              prevArc[v] = e;
              if (!inq[v]) {
                inq[v] = 1;
                queue[qt] = v;
                qt = (qt + 1) % queue.length;
              }
            }
          }
        }
        if (++count > n * this.to.length + 1000) throw new Error('negative cycle in flow graph');
      }
      if (dist[t] === Infinity || dist[t] >= 0) break;
      // bottleneck
      let push = Infinity;
      let steps = 0;
      for (let v = t; v !== s; ) {
        if (++steps > n + 1) throw new Error('flow: cycle in shortest-path tree');
        const e = prevArc[v];
        push = Math.min(push, this.cap[e] - this.flow[e]);
        v = this.to[e ^ 1];
      }
      if (push <= EPS) break;
      for (let v = t; v !== s; ) {
        const e = prevArc[v];
        this.flow[e] += push;
        this.flow[e ^ 1] -= push;
        v = this.to[e ^ 1];
      }
      totalFlow += push;
      totalCost += push * dist[t];
    }
    return { flow: totalFlow, cost: totalCost };
  }

  /** Nodes reachable from s in the residual graph, optionally ignoring some arcs. */
  reachable(s: number, skip?: (arc: number) => boolean): Uint8Array {
    const seen = new Uint8Array(this.n);
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const u = stack.pop()!;
      for (let e = this.head[u]; e !== -1; e = this.next[e]) {
        if (skip && skip(e)) continue;
        if (this.cap[e] - this.flow[e] > 1e-6 && !seen[this.to[e]]) {
          seen[this.to[e]] = 1;
          stack.push(this.to[e]);
        }
      }
    }
    return seen;
  }
}
