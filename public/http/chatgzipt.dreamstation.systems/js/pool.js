import { Gzip } from "./gzip.js";

// Plain Web Workers, each with its own wasm instance. No SharedArrayBuffer, so
// no special headers: any static file server will do.
export class Pool {
  static async create(wasmUrl, size) {
    const res = await fetch(wasmUrl);
    if (!res.ok) throw new Error(`Could not load the engine (HTTP ${res.status})`);
    const bytes = await res.arrayBuffer();
    const p = new Pool();
    p.pending = new Map();
    p.id = 0;
    p.workers = Array.from({ length: size }, () => {
      const w = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
      w.onmessage = ({ data }) => {
        const job = p.pending.get(data.id);
        p.pending.delete(data.id);
        data.error ? job.reject(new Error(data.error)) : job.resolve(data.result);
      };
      w.onerror = (e) => {
        for (const job of p.pending.values()) job.reject(new Error(e.message || "Worker failed to start"));
        p.pending.clear();
      };
      return w;
    });
    await p.all("load", [bytes]);
    return p;
  }

  call(i, op, args) {
    return new Promise((resolve, reject) => {
      const id = this.id++;
      this.pending.set(id, { resolve, reject });
      this.workers[i].postMessage({ id, op, args });
    });
  }
  all(op, args) { return Promise.all(this.workers.map((_, i) => this.call(i, op, args))); }
  // Split [0, n) across the workers and join the results.
  async split(n, fn) {
    const k = Math.min(this.workers.length, n), parts = [];
    for (let i = 0; i < k; i++) parts.push(fn(i, Math.floor(n * i / k), Math.floor(n * (i + 1) / k)));
    const done = await Promise.all(parts);
    const out = new Uint32Array(done.reduce((s, d) => s + d.length, 0));
    let o = 0;
    for (const d of done) { out.set(d, o); o += d.length; }
    return out;
  }

  prime(ctx, level) { return this.all("prime", [ctx, level]); }
  score(list) { return this.call(0, "score", [list]); }
  trace(text) { return this.call(0, "trace", [text]); }
  extend(beams, count, depth, alphabet) {
    return this.split(count, (i, a, b) =>
      this.call(i, "extend", [beams.slice(a * depth, b * depth), b - a, depth, alphabet]));
  }
  rank(docs, q) {
    return this.split(docs.length, (i, a, b) => this.call(i, "rank", [docs.slice(a, b), q]));
  }
}

// Same interface on the current thread, for the command line.
export class Solo {
  static async create(bytes) { const s = new Solo(); s.gz = await Gzip.load(bytes); return s; }
  async prime(...a) { return this.gz.prime(...a); }
  async score(...a) { return this.gz.score(...a); }
  async trace(...a) { return this.gz.trace(...a); }
  async extend(...a) { return this.gz.extend(...a); }
  async rank(...a) { return this.gz.rank(...a); }
}
