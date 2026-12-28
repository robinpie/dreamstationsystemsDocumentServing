// Thin wrapper around gzipt.wasm. All scores are sizes in BITS; divide by 8 and
// round up and you have exactly what stock zlib would output.

export class Gzip {
  static async load(bytes) {
    const module = await WebAssembly.compile(bytes);
    const instance = await WebAssembly.instantiate(module, {
      env: { emscripten_notify_memory_growth() {} },
    });
    instance.exports._initialize();
    return new Gzip(instance.exports);
  }

  constructor(x) { this.x = x; this.bufs = {}; }

  // Reusable named buffers inside wasm memory.
  buf(name, size) {
    let b = this.bufs[name];
    if (!b || b.size < size) {
      if (b) this.x.gz_free(b.ptr);
      const cap = Math.max(size * 2, 1024);
      b = this.bufs[name] = { ptr: this.x.gz_alloc(cap), size: cap };
    }
    return b.ptr;
  }
  put(name, bytes) {
    const p = this.buf(name, bytes.length);
    new Uint8Array(this.x.memory.buffer).set(bytes, p);
    return p;
  }
  putList(name, list) {
    const offs = new Uint32Array(list.length + 1);
    list.forEach((b, i) => { offs[i + 1] = offs[i] + b.length; });
    const blob = this.buf(name, offs[list.length]);
    const tbl = this.buf(name + ":offs", offs.byteLength);
    const mem = new Uint8Array(this.x.memory.buffer);
    list.forEach((b, i) => mem.set(b, blob + offs[i]));
    new Uint32Array(this.x.memory.buffer, tbl, offs.length).set(offs);
    return [blob, tbl];
  }
  u32(ptr, n) { return new Uint32Array(this.x.memory.buffer, ptr, n).slice(); }

  prime(ctx, level) { this.x.gz_prime(this.put("ctx", ctx), ctx.length, level); }

  score(list) {
    const [blob, offs] = this.putList("cands", list);
    const out = this.buf("out", list.length * 4);
    this.x.gz_score(blob, offs, list.length, out);
    return this.u32(out, list.length);
  }

  extend(beams, count, depth, alphabet) {
    const b = this.put("beams", beams), a = this.put("alpha", alphabet);
    const n = count * alphabet.length, out = this.buf("out", n * 4);
    this.x.gz_extend(b, count, depth, a, alphabet.length, out);
    return this.u32(out, n);
  }

  // Marginal cost of q after (primed context + doc), for each doc.
  rank(docs, q) {
    const [blob, offs] = this.putList("docs", docs);
    const p = this.put("q", q), out = this.buf("out", docs.length * 4);
    this.x.gz_rank(blob, offs, docs.length, p, q.length, out);
    return this.u32(out, docs.length);
  }

  // How zlib parses text after the context: [pos, len, dist] (dist 0 = literal).
  trace(text) {
    const p = this.put("q", text), out = this.buf("out", (text.length + 600) * 12);
    const n = this.x.gz_trace(p, text.length, out);
    if (n < 0) return [];
    const v = new Int32Array(this.x.memory.buffer, out, n * 3), r = [];
    for (let i = 0; i < n; i++) r.push([v[i * 3], v[i * 3 + 1], v[i * 3 + 2]]);
    return r;
  }

  stock(bytes) { return this.x.gz_stock(this.put("q", bytes), bytes.length); }
}
