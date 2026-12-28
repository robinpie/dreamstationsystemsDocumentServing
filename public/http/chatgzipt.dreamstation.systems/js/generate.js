// Text generation. The model is gzip; this file only decides what to ask it.

export const USER = 1, BOT = 2;               // turn markers: \x01 user \x02 reply
export const WINDOW = 32768;                  // DEFLATE's entire memory
const CORPUS_BUDGET = 28500, HISTORY_BUDGET = 2400;

const enc = new TextEncoder(), dec = new TextDecoder();
export const bytes = (s) => enc.encode(s);
export const text = (b) => dec.decode(b);
const clean = (s) => s.replace(/[\x00-\x08\x0b-\x1f]/g, "");   // no marker injection

export function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const latin1 = (b) => { let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };
const unlatin1 = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

export function exchange(u, a) { return bytes(`\x01${clean(u)}\x02${clean(a)}`); }

export function parseCorpus(raw) {
  return raw.split("\x01").filter(Boolean).map((t) => {
    const i = t.indexOf("\x02");
    return { u: t.slice(0, i), a: t.slice(i + 1), bytes: bytes("\x01" + t) };
  });
}

export function sample(costs, temperature, rng = Math.random) {
  let best = 0;
  for (let i = 1; i < costs.length; i++) if (costs[i] < costs[best]) best = i;
  if (temperature <= 0) return best;
  // Temperature is per byte, as in gzipt; costs are in bits.
  const w = Array.from(costs, (c) => Math.exp(-(c - costs[best]) / 8 / temperature));
  let r = rng() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) if ((r -= w[i]) <= 0) return i;
  return best;
}

/* Retrieval, also by gzip: which exchange makes your message cheapest to encode?
 * For a corpus too big to fit in the window, prime with a slice of unrelated
 * exchanges first, so phrases common to all of it ("can you help me") are cheap
 * already and earn an exchange nothing. In a small corpus that slice would
 * contain the right answer and hide it. (Settings from test/retrieval.js.) */
export async function retrieve(engine, corpus, query, level) {
  const turn = (s) => bytes(`\x01${clean(s).slice(0, 400).toLowerCase()}\x02`);
  const size = corpus.reduce((n, e) => n + e.bytes.length, 0), base = [];
  if (size > CORPUS_BUDGET * 4) {
    const step = Math.max(1, Math.floor(corpus.length / 60));
    for (let i = 0, n = 0; i < corpus.length && n < 8000; i += step) {
      const b = turn(corpus[i].u);
      base.push(b); n += b.length;
    }
  }
  await engine.prime(concat(...base), level);
  const bits = await engine.rank(corpus.map((e) => turn(e.u)), turn(query));
  return corpus.map((e, i) => ({ e, bits: bits[i] })).sort((a, b) => a.bits - b.bits);
}

export function fillWindow(ranked, budget = CORPUS_BUDGET) {
  const used = [];
  let n = 0;
  for (const r of ranked) {
    if (n + r.e.bytes.length > budget) continue;
    used.push(r); n += r.e.bytes.length;
  }
  return used;                                // best first
}

function recentHistory(history) {
  const out = [];
  let n = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const b = exchange(history[i].u, history[i].a);
    if (n + b.length > HISTORY_BUDGET) break;
    out.unshift(b); n += b.length;
  }
  return concat(...out);
}

/* opts: { mode, level, temperature, beam, horizon, spanLen, key, tail, maxLen,
 *         exact, signal, onText(text, ghost) } */
export async function reply(engine, corpus, history, user, opts) {
  const o = { mode: "spans", level: 9, temperature: 0.5, beam: 32, horizon: 24, spanLen: 8,
              key: 8, tail: 80, maxLen: 600, rng: Math.random, onText() {}, ...opts };
  const stop = () => { if (o.signal?.aborted) throw new DOMException("Stopped", "AbortError"); };
  const t0 = performance.now();

  const ranked = corpus.length ? await retrieve(engine, corpus, user, o.level) : [];
  stop();
  const used = fillWindow(ranked);
  // Nearest exchanges go last, where distances are shortest and cheapest.
  const prior = concat(...used.map((r) => r.e.bytes).reverse(), recentHistory(history));
  const pinned = concat([USER], bytes(clean(user)).slice(0, 900), [BOT]);
  let out = new Uint8Array(0), done = false;

  // The question stays visible however long the reply gets; older output does
  // not, to stop gzip from copying itself forever.
  const context = () => concat(prior, pinned, out.subarray(Math.max(0, out.length - o.tail)));
  const push = (span) => {
    const end = span.findIndex((b) => b === USER || b === BOT);
    if (end >= 0) { span = span.subarray(0, end); done = true; }
    out = concat(out, span);
    if (out.length >= o.maxLen) done = true;
    o.onText(text(out), "");
  };

  if (o.mode === "spans") {
    // With no corpus, all it can quote is you.
    const hay = latin1(corpus.length ? prior : concat(prior, pinned));
    if (used.length) {
      // First span: the opening of a reply to a message like yours.
      const top = used.slice(0, 8);
      const pick = top[sample(top.map((r) => r.bits), o.temperature * 0.4, o.rng)];
      push(bytes(pick.e.a + "\x01").subarray(0, o.spanLen));
    }
    while (!done) {
      stop();
      const recent = latin1(concat(pinned, out));
      const seen = new Set();
      for (let k = Math.min(o.key, recent.length); k >= 1 && !seen.size; k--) {
        const pat = recent.slice(-k);
        for (let i = hay.indexOf(pat); i >= 0 && seen.size < 96; i = hay.indexOf(pat, i + 1)) {
          const s = hay.slice(i + k, i + k + o.spanLen);
          // An exchange ending exactly here is also a continuation: stopping.
          if (s.length) seen.add(s.length < o.spanLen ? s + "\x01" : s);
        }
      }
      if (!seen.size) break;
      const cands = [...seen].map(unlatin1);
      await engine.prime(context(), o.level);
      push(cands[sample(await engine.score(cands), o.temperature, o.rng)]);
    }
  } else {
    const present = new Set([...prior, ...pinned]);
    present.delete(BOT); present.add(USER);
    const alphabet = Uint8Array.from([...present].sort((a, b) => a - b));
    const letters = alphabet.filter((b) => b !== USER);
    while (!done) {
      await engine.prime(context(), o.level);
      let beams = new Uint8Array(0), count = 1, costs = [0], depth = 0;
      for (; depth < o.horizon; depth++) {
        stop();
        const al = out.length + depth === 0 ? letters : alphabet;   // say something
        let c = await engine.extend(beams, count, depth, al);
        if (o.exact) c = c.map((b) => Math.ceil(b / 8) * 8);
        const order = Array.from(c.keys()).sort((a, b) => c[a] - c[b] || a - b).slice(0, o.beam);
        const next = new Uint8Array(order.length * (depth + 1));
        order.forEach((ci, i) => {
          const h = Math.floor(ci / al.length);
          next.set(beams.subarray(h * depth, (h + 1) * depth), i * (depth + 1));
          next[i * (depth + 1) + depth] = al[ci % al.length];
        });
        beams = next; count = order.length; costs = order.map((i) => c[i]);
        o.onText(text(out), text(beams.subarray(0, depth + 1)).replace(/\x01[^]*/, ""));
      }
      const i = sample(costs, o.temperature, o.rng);
      push(beams.slice(i * depth, (i + 1) * depth));
    }
  }
  const before = concat(prior, pinned);
  return { text: text(out).trimEnd(), bytes: out, before, sources: used.length,
           seconds: (performance.now() - t0) / 1000 };
}

/* Show the working: how gzip would encode this reply given what it had seen. */
export async function explain(engine, before, out, level) {
  const room = WINDOW - 300 - out.length, ctx = before.subarray(Math.max(0, before.length - room));
  await engine.prime(ctx, level);
  const [empty, full] = await engine.score([new Uint8Array(0), out]);
  const tokens = (await engine.trace(out)).map(([pos, len, dist]) => {
    const from = Math.max(0, pos), end = Math.min(out.length, pos + len);
    const src = ctx.length + from - dist;
    return dist
      ? { from, end, dist, self: src >= ctx.length, inPrompt: src < ctx.length && src >= ctx.lastIndexOf(USER), src }
      : { from, end, dist: 0 };
  }).filter((t) => t.end > t.from);
  return { tokens, all: concat(ctx, out), bits: full - empty, contextBytes: ctx.length };
}

/* HellaSwag-style multiple choice: cost of each option after a context. */
export async function choose(engine, context, options, level) {
  await engine.prime(context, level);
  return engine.score(options);
}
