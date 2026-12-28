import { Pool } from "./pool.js";
import { CONTEXTS, DEFAULTS, parseLog, pairsFrom } from "./contexts.js";
import { reply, explain, parseCorpus, fillWindow, exchange, bytes, text, WINDOW } from "./generate.js";
import { MOVES, beats, predictRps, parseRps, chessReply, encodeGame, Chess } from "./games.js";
import { optionMenu, menuBar, menuButton, scrollBar } from "./motif.js";

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const num = (n) => n.toLocaleString("en-US");

const LEVEL = 9;                                 // the recommended model
let engine, ctx, level = LEVEL, busy = null;         // busy: AbortController while replying
const chats = new Map(), corpora = new Map();    // both keyed by context id
const chat = () => chats.get(ctx.id);
const changed = {};                              // settings the user has touched; these follow them between contexts
const settings = (c) => ({ ...DEFAULTS, ...c.opts, ...changed });
const fresh = (c) => ({ history: [], nodes: [], used: c.fills ?? 0, chess: c.kind === "chess" ? new Chess() : null, rps: [], tally: [0, 0, 0], sel: null });

/* ---------- corpora ---------- */
async function loadCorpus(c) {
  if (!c.file) return corpora.get(c.id) ?? [];
  if (!corpora.has(c.id)) {
    const p = (async () => {
      const res = await fetch(new URL(`../corpora/${c.file}.gz`, import.meta.url));
      if (!res.ok) throw new Error(`Could not load this context (HTTP ${res.status}). Try again.`);
      let b = new Uint8Array(await res.arrayBuffer());
      // Some servers label .gz files so that the browser has already unpacked them.
      if (b[0] === 0x1f && b[1] === 0x8b) b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
      const s = text(b);
      return c.kind === "chess" ? s.split("\n").map(encodeGame) : parseCorpus(s);
    })();
    corpora.set(c.id, p);
    p.catch(() => corpora.delete(c.id));
  }
  return corpora.get(c.id);
}

/* ---------- chrome ---------- */
const levels = optionMenu({ labelledBy: "level-label", value: LEVEL, onpick: (v) => { level = v; canReset(); },
  choices: [9, 8, 7, 6, 5, 4, 3, 2, 1].map((i) => ({ value: i, label: `gzip-${i}` })) });
levels.dataset.hint = "How hard zlib looks for a match."; $("#level").append(levels);
const pick = (c) => { togglePane(false); open(c); };
for (const c of CONTEXTS) $("#contexts").append(el("button", { textContent: c.name, onclick: () => pick(c) }));
function togglePane(on) {                        // only matters on narrow screens, where the pane covers the chat
  const was = $("#pane").classList.contains("open");
  $("#pane").classList.toggle("open", on); $("#tune").setAttribute("aria-expanded", on);
  if (on) $("#contexts [aria-current=true]").focus(); else if (was) $("#tune").focus();
}
$("#tune").onclick = () => togglePane(true); $("#done").onclick = () => togglePane(false);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#context-dialog").open) togglePane(false); });
const newChat = () => { chats.set(ctx.id, fresh(ctx)); if (ctx.kind === "custom") corpora.delete("custom"); open(ctx); };
$("#new").onclick = newChat;
scrollBar($("#scroll")); scrollBar($("#pane-scroll")); scrollBar($("#context-text"));

/* ---------- context viewer ---------- */
const contextDialog = $("#context-dialog");
const readable = (b) => text(b).replaceAll("\x01", "\n› ").replaceAll("\x02", "\n‹ ").trim();
function openContextDialog(c) {
  $("#context-title").textContent = `Context — ${c.name}`;
  $("#context-meta").textContent = "Loading…";
  $("#context-text").textContent = "";
  $("#context-text").scrollTop = 0;
  if (!contextDialog.open) contextDialog.showModal();
}
function closeContextDialog() { contextDialog.close(); }
$("#show-context").onclick = async () => {
  const c = ctx, dlg = contextDialog, meta = $("#context-meta"), body = $("#context-text");
  openContextDialog(c);
  if (c.kind === "rps") {
    const moves = chat().rps;
    meta.textContent = moves.length ? `${num(moves.length)} moves played` : "No corpus";
    body.textContent = moves.length ? moves.map((m, i) => `${i + 1}. ${MOVES[m]}`).join("\n") : "Your past moves are the context. Play a round and they will appear here.";
    return;
  }
  if (c.kind === "custom" && needsLog()) {
    meta.textContent = "No corpus yet";
    body.textContent = "Paste a chat log and press Start chatting to load it as the context.";
    return;
  }
  if (!c.file && c.kind !== "custom") {
    meta.textContent = "No corpus";
    body.textContent = "Blank slate has no corpus. gzip reads only this chat.";
    return;
  }
  let corpus;
  try { corpus = await loadCorpus(c); } catch (e) {
    if (dlg.open && ctx === c) { meta.textContent = "Could not load context"; body.textContent = e.message; }
    return;
  }
  if (!dlg.open || ctx !== c) return;
  const raw = (e) => e.bytes ?? e;          // chess games are bare byte arrays
  const size = corpus.reduce((n, e) => n + raw(e).length, 0);
  meta.textContent = `${num(corpus.length)} ${c.kind === "chess" ? "games" : "exchanges"} · ${num(size)} bytes`;
  body.textContent = corpus.length ? corpus.map((e) => readable(raw(e))).join("\n\n") : "This corpus is empty.";
};
$("#context-close").onclick = closeContextDialog;
contextDialog.onclick = (e) => { if (e.target === contextDialog) closeContextDialog(); };

const LINKS = { how: "how.html", code: "https://github.com/robinpie/chatgzipt", exit: "https://dreamstation.systems/" };
menuBar($(".menubar"), {
  file: () => [{ label: "New Chat", run: newChat, off: !engine }, null, { label: "Exit", href: LINKS.exit }],
  help: () => [{ label: "How It Works", href: LINKS.how }, { label: "gzipt", href: LINKS.code }, null, { label: "Credits", href: "credits.html" }],
});
const noteDialog = $("#note-dialog");
$("#note-button").onclick = () => { if (!noteDialog.open) noteDialog.showModal(); };
$("#note-close").onclick = () => noteDialog.close();
noteDialog.onclick = (e) => { if (e.target === noteDialog) noteDialog.close(); };

/* The line at the bottom of the window explains whatever is under the pointer or has focus. */
const idleHint = $("#hint").textContent;
for (const [type, on] of [["pointerover", 1], ["focusin", 1], ["pointerleave", 0], ["focusout", 0]])
  $("#pane").addEventListener(type, (e) => { $("#hint").textContent = (on && e.target.closest("[data-hint]")?.dataset.hint) || idleHint; });

/* Windows can be minimized to icons, and the main one maximized over the Front Panel. */
function minimize(win, label, image, size) {
  win.classList.add("iconified"); win.hidden = true;
  const b = el("button", { onclick: () => { win.classList.remove("iconified"); win.hidden = false; b.remove(); } }, el("span", {}, el("img", { src: image, alt: "", width: size, height: size })), label);
  $("#icons").append(b); b.focus();
}
const shrink = () => { if (document.body.classList.contains("maximized")) maximize(); minimize($("#window"), "ChatGZIPT", "theme/gzip.png", 32); };
const maximize = () => $("#win-max").setAttribute("aria-pressed", document.body.classList.toggle("maximized"));
const shrinkPanel = () => minimize($("#front"), "One", "theme/panel.png", 48);
$("#win-min").onclick = shrink; $("#win-max").onclick = maximize; $("#front-min").onclick = shrinkPanel;
$("#title").ondblclick = maximize;
menuButton($("#win-menu"), () => [{ label: "Minimize", run: shrink }, { label: document.body.classList.contains("maximized") ? "Restore" : "Maximize", run: maximize }, null, { label: "Close", href: LINKS.exit }]);
menuButton($("#front-menu"), () => [{ label: "Minimize", run: shrinkPanel }]);

/* ---------- Front Panel ---------- */
function control(image, label, act) {
  const icon = el("span", { className: "icon" }); icon.style.backgroundImage = `url(theme/${image}.png)`;
  const c = el(typeof act === "string" ? "a" : act ? "button" : "div", { className: "ctl-fp", title: label }, icon);
  if (typeof act === "string") c.href = act; else if (act) c.onclick = act;
  if (act) c.ariaLabel = label;
  return { c, icon };
}
const clock = control("clock", "Clock"), date = control("calendar", "Calendar"), trash = control("trash", "Throw this chat away", newChat);
clock.icon.innerHTML = '<svg viewBox="0 0 48 48" shape-rendering="crispEdges" aria-hidden="true"><path/></svg>';
const day = el("time", { className: "date" }); date.icon.append(day);
$("#front-left").append(clock.c, date.c);
$("#front-right").append(control("info", "How it works", LINKS.how).c, control("help", "Credits", "credits.html").c, trash.c);
function tick() {
  const now = new Date(), turn = now.getMinutes() / 60;
  const hand = (t, len) => { const a = t * 2 * Math.PI, p = (ang, l) => `${(24 + l * Math.sin(ang)).toFixed(1)} ${(24 - l * Math.cos(ang)).toFixed(1)}`; return `M${p(a, len)}L${p(a + 2.4, 3)}L${p(a - 2.4, 3)}Z`; };
  clock.icon.querySelector("path").setAttribute("d", hand(turn, 15) + hand((now.getHours() % 12 + turn) / 12, 10));
  day.textContent = `${now.toLocaleString("en-US", { month: "short" })}\n${now.getDate()}`;
  day.dateTime = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  setTimeout(tick, 60000 - now % 60000);
}
tick();

function status(msg = "", bad = false) { const s = $("#status"); s.textContent = msg; s.classList.toggle("bad", bad); }
function meter(n) {
  const m = $("#meter");
  $("#meter-text").textContent = `${num(n)} / ${num(WINDOW)} bytes`;
  $("#meter-bar").style.width = `${Math.min(100, 100 * n / WINDOW)}%`;
  m.setAttribute("aria-valuenow", n);
  m.setAttribute("aria-valuemax", WINDOW);
  m.setAttribute("aria-valuetext", `${num(n)} of ${num(WINDOW)} bytes used`);
}
const scroller = $("#scroll");
const toEnd = () => { scroller.scrollTop = scroller.scrollHeight; };
const nearEnd = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 90;

async function open(c) {
  busy?.abort();
  ctx = c;
  if (!chats.has(c.id)) chats.set(c.id, fresh(c));
  document.title = `${c.name} — ChatGZIPT`; $("#title").textContent = `ChatGZIPT — ${c.name}`;
  document.body.dataset.ws = CONTEXTS.indexOf(c) % 4 + 1;        // four backdrops, in turn
  [...$("#contexts").children].forEach((b, i) => b.setAttribute("aria-current", CONTEXTS[i] === c));
  $("#log").replaceChildren(...chat().nodes);
  $("#input").placeholder = c.kind === "chess" ? "Type a move like e4 or Nf3 or use your mouse to interact with the chessboard" : c.kind === "rps" ? "rock, paper or scissors" : "Message ChatGZIPT";
  $("#input-label").textContent = c.kind === "chess" ? "Chess move" : c.kind === "rps" ? "Rock, paper or scissors" : "Message";
  meter(chat().used); drawHello(); drawPanel(); drawSettings(); ready(); status(); toEnd();
  try { await loadCorpus(c); } catch (e) { if (ctx === c) status(e.message, true); }
}

function drawHello() {
  const box = $("#hello");
  box.hidden = chat().nodes.length > 0;
  box.replaceChildren(
    el("h2", { id: "hello-title", textContent: ctx.id === "assistant" ? "What can I compress for you?" : ctx.name }), ...(ctx.blurb ? [el("p", { textContent: ctx.blurb })] : []),
    el("div", { className: "starters" }, ...ctx.starters.map((s) => el("button", { textContent: s, disabled: !engine, onclick: () => send(s) }))));
}
const needsLog = () => ctx.kind === "custom" && !corpora.has("custom");
function ready() {
  const off = !engine || needsLog();
  $("#input").disabled = off; $("#send").disabled = off && !busy;
  $("#send").textContent = busy ? "Stop" : "Send";
  $("#hello").querySelectorAll("button").forEach((b) => { b.disabled = off || !!busy; });
  $("#panel").querySelectorAll(".rps button, .board button").forEach((b) => { b.disabled = off || !!busy || !!chat().chess?.isGameOver(); });
  $("#new").disabled = trash.c.disabled = !engine;
  trash.icon.style.backgroundImage = `url(theme/trash${chat().nodes.length ? "-full" : ""}.png)`;
  $("#busy").src = `theme/busy-${busy ? "on" : "off"}.png`;
}

/* ---------- settings ---------- */
const isGame = () => ctx.kind === "chess" || ctx.kind === "rps";      // games only use the model
const canReset = () => { $("#recommended").disabled = level === LEVEL && (isGame() || !Object.keys(changed).length); };
$("#recommended").onclick = () => {
  level = levels.value = LEVEL;
  if (!isGame()) for (const k in changed) delete changed[k];
  levels.focus(); drawSettings();                 // the button is about to be disabled, so move focus off it
};
function drawSettings() {
  const o = settings(ctx), set = (k, v) => { o[k] = changed[k] = v; canReset(); }, box = $("#settings"), game = isGame();
  canReset();
  const hinted = (e, note) => { e.dataset.hint = game ? "This one is a game: gzip just picks from a list of moves." : note; e.classList.toggle("insensitive", game); return e; };
  const radio = (v, name, note) => hinted(el("label", {}, el("input", { type: "radio", name: "mode", checked: o.mode === v, disabled: game, onchange: () => { set("mode", v); drawSettings(); box.querySelector(":checked").focus(); } }), name, el("small", { textContent: note })), note);
  const slide = (k, label, min, max, step, note) => {
    const id = `setting-${k}`, out = el("output"), show = () => { out.textContent = o[k]; row.style.setProperty("--at", (o[k] - min) / (max - min)); };
    out.setAttribute("for", id);
    const row = hinted(el("label", { className: "scale" }, el("span", { className: "val" }, out), el("input", { id, type: "range", min, max, step, value: o[k], disabled: game, ariaLabel: label, oninput: (e) => { set(k, +e.target.value); if (k === "key") set("spanLen", Math.max(3, Math.min(8, o[k]))); show(); } }), label, el("small", { textContent: note })), note);
    show(); return row;
  };
  box.replaceChildren(
    el("fieldset", {}, el("legend", { textContent: "Mode" }),
      radio("spans", "Remix phrases", "gzip ranks short snippets of what it has read. Fast and readable."),
      radio("bytes", "Pure gzip", "gzip invents every byte with a beam search. Slow and unwell.")),
    slide("temperature", "Temperature", 0, 2, 0.1, "0 always takes whatever compresses best."),
    slide("maxLen", "Longest reply", 40, 1200, 20, "In bytes."),
    ...(o.mode === "spans" ? [slide("key", "Phrase memory", 2, 12, 1, "Bytes that must match before it jumps. Low is unhinged, high just quotes.")]
      : [slide("beam", "Beam width", 1, 64, 1, "Candidate replies kept alive at once."), slide("horizon", "Horizon", 1, 40, 1, "Bytes planned ahead before committing.")]));
}

/* ---------- messages ---------- */
function rich(s) {                       // just enough Markdown: **bold** and `code`
  const f = document.createDocumentFragment();
  for (const part of s.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/)) {
    if (/^\*\*[^]+\*\*$/.test(part)) f.append(el("strong", { textContent: part.slice(2, -2) }));
    else if (/^`[^]+`$/.test(part)) f.append(el("code", { textContent: part.slice(1, -1) }));
    else f.append(part);
  }
  return f;
}
function add(c, who, content = "") {
  const body = el("div", { className: "body" }), m = el("article", { className: `msg ${who}` }, body);
  body.textContent = content;
  chats.get(c.id).nodes.push(m);
  if (ctx === c) { $("#log").append(m); $("#hello").hidden = true; toEnd(); }
  return { m, body };
}

/* Color a reply by where zlib's back-references point. */
async function addWorking(c, node, r, lvl) {
  const { tokens, all, bits, contextBytes } = await explain(engine, r.before, r.bytes, lvl);
  chats.get(c.id).used = contextBytes + r.bytes.length;
  if (ctx === c) meter(chat().used);
  const btn = el("button", { textContent: "Show the working", ariaExpanded: "false" });
  node.m.append(el("div", { className: "meta" }, btn,
    el("span", { textContent: `${num(r.bytes.length)} bytes → ${num(Math.max(1, Math.ceil(bits / 8)))} compressed` }), el("span", { textContent: `${r.seconds.toFixed(r.seconds < 1 ? 2 : 1)} s` })));
  const base = all.length - r.bytes.length;
  let source;
  btn.onclick = () => {
    const on = !node.m.classList.contains("working");
    node.m.classList.toggle("working", on); btn.textContent = on ? "Hide the working" : "Show the working"; btn.ariaExpanded = String(on);
    if (!on) { source.remove(); node.body.replaceChildren(rich(r.text)); return; }
    source = el("div", { className: "source", ariaLive: "polite" });
    const detail = el("div", { className: "detail", textContent: "Pick a colored piece to see where gzip got it." });
    const legend = (cls, t) => el("span", { className: `tok ${cls}`, textContent: t });
    source.append(el("div", { className: "key" }, legend("ref", "copied from the corpus or this chat"), legend("you", "copied from your message"), legend("self", "copied from this reply"), "plain: spelled out"), detail);
    const show = (t, span) => {
      node.body.querySelector(".on")?.classList.remove("on"); span.classList.add("on");
      const n = t.end - t.from, tidy = (b) => text(b).replaceAll("\x01", "\n› ").replaceAll("\x02", "\n‹ ");
      const pre = el("pre"); pre.append(tidy(all.subarray(Math.max(0, t.src - 90), t.src)), el("mark", { textContent: tidy(all.subarray(t.src, t.src + n)) }), tidy(all.subarray(t.src + n, Math.min(base + t.from, t.src + n + 90))));
      detail.replaceChildren(el("div", { textContent: `Go back ${num(t.dist)} bytes and copy ${n}:` }), pre);
    };
    const dec = new TextDecoder();       // streaming, so characters split across tokens survive
    node.body.replaceChildren(...tokens.map((t) => {
      const s = dec.decode(r.bytes.subarray(t.from, t.end), { stream: true });
      if (!t.dist) return document.createTextNode(s);
      const span = el("span", { className: `tok ${t.self ? "self" : t.inPrompt ? "you" : "ref"}`, textContent: s, tabIndex: 0, role: "button" });
      span.onclick = () => show(t, span);
      span.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); show(t, span); } };
      return span;
    }));
    node.m.append(source);
  };
}

async function send(raw) {
  const msg = raw.trim();
  if (!msg || busy || !engine || needsLog()) return;
  const c = ctx, ch = chat(), lvl = level, ac = busy = new AbortController();
  $("#input").value = ""; grow(); status(); ready();
  try {
    if (c.kind === "rps") await playRps(c, ch, msg, lvl);
    else if (c.kind === "chess") await playChess(c, ch, msg, lvl, ac.signal);
    else {
      add(c, "user", msg);
      const node = add(c, "bot"); node.body.append(el("span", { className: "ghost", textContent: "…" }));
      const corpus = await loadCorpus(c);
      let shown = "";
      try {
        const r = await reply(engine, corpus, ch.history, msg, { ...settings(c), level: lvl, signal: ac.signal, onText(t, ghost) {
          const stick = ctx === c && nearEnd(); shown = t;
          node.body.replaceChildren(rich(t), el("span", { className: "ghost", textContent: ghost })); if (stick) toEnd();
        } });
        node.body.replaceChildren(rich(r.text || "(gzip had nothing to add.)"));
        ch.history.push({ u: msg, a: r.text });
        const stick = ctx === c && nearEnd();
        if (r.bytes.length) await addWorking(c, node, r, lvl);
        if (stick) toEnd();
      } catch (e) {
        node.body.replaceChildren(rich(shown || (e.name === "AbortError" ? "(stopped)" : "")));
        if (shown) ch.history.push({ u: msg, a: shown });
        throw e;
      }
    }
  } catch (e) {
    if (e.name !== "AbortError" && ctx === c) status(`Something went wrong: ${e.message}`, true);
  } finally {
    if (busy === ac) busy = null;
    if (chats.get(c.id) === ch && ctx === c) drawPanel();
    ready();
    if (!matchMedia("(pointer: coarse)").matches && !document.activeElement?.closest?.("#panel, #pane, #front, .popup")) $("#input").focus();
  }
}

/* ---------- games ---------- */
async function playRps(c, ch, msg, lvl) {
  add(c, "user", msg);
  const you = parseRps(msg);
  if (you === null) { add(c, "bot", "Rock, paper or scissors?"); return; }
  const { guess } = await predictRps(engine, ch.rps, lvl);        // sees past rounds only
  const mine = beats(guess), first = !ch.rps.length;
  const r = mine === you ? 2 : mine === beats(you) ? 0 : 1;
  ch.rps.push(you); ch.tally[r]++; ch.used = ch.rps.length * 4;
  if (ctx === c) meter(ch.used);
  add(c, "bot", `${first ? "With nothing to go on, I guessed" : "I expected"} ${MOVES[guess]}, so I played ${MOVES[mine]}. ${["I win.", "You win.", "Draw."][r]}`);
}

async function playChess(c, ch, msg, lvl, signal) {
  add(c, "user", msg);
  const g = ch.chess;
  if (g.isGameOver()) { add(c, "bot", "This game is over. Start a new chat to play again."); return; }
  let mv;
  try { mv = g.move(msg.replace(/^\d+\.+\s*/, "")); } catch {
    const some = g.moves().slice(0, 3).join(", ");
    add(c, "bot", `That isn’t a legal move here. You could play ${some}. Capital letters matter: N is a knight, b is a pawn.`); return;
  }
  ch.last = [mv.from, mv.to]; ch.sel = null;
  if (ctx === c) { drawPanel(); ready(); }
  const ending = () => g.isCheckmate() ? "Checkmate." : g.isStalemate() ? "Stalemate." : g.isDraw() ? "That’s a draw." : "";
  if (ending()) { add(c, "bot", `${ending()}${g.isCheckmate() ? " Well played. I am a compression algorithm." : ""}`); return; }
  const games = await loadCorpus(c), t0 = performance.now();
  const r = await chessReply(engine, games, g, lvl);
  if (chats.get(c.id) !== ch) return;                  // "New chat" was pressed meanwhile
  if (signal.aborted) { g.undo(); ch.last = null; add(c, "bot", "(stopped; your move was taken back)"); return; }
  const mine = g.move(r.move); ch.last = [mine.from, mine.to]; ch.used = r.window;
  if (ctx === c) meter(r.window);
  const node = add(c, "bot", `${r.move}${ending() ? `\n${ending()}` : ""}`);
  const top = r.ranked.filter((x) => x.san !== r.move).slice(0, 3).map((x) => `${x.san} (+${x.bits - r.ranked[0].bits} bits)`);
  node.m.append(el("div", { className: "meta" }, el("span", { textContent: top.length ? `Also considered ${top.join(", ")}` : "The only legal move" }), el("span", { textContent: `${((performance.now() - t0) / 1000).toFixed(2)} s` })));
}

const PIECES = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" }, PNAMES = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };
function drawPanel() {
  const box = $("#panel"), ch = chat();
  box.hidden = !ctx.kind || (ctx.kind === "custom" && !needsLog());
  box.setAttribute("aria-label", ctx.kind === "chess" ? "Chess" : ctx.kind === "custom" ? "Chat log" : "Rock paper scissors");
  if (ctx.kind === "rps") {
    const [g, y, d] = ch.tally, n = g + y + d;
    box.replaceChildren(el("div", { className: "rps", role: "group", ariaLabel: "Play a move" }, ...MOVES.map((m) => el("button", { textContent: m[0].toUpperCase() + m.slice(1), onclick: () => send(m) })),
      el("span", { className: "tally", textContent: n ? `gzip ${g}, you ${y}, draws ${d}. gzip wins ${Math.round(100 * g / n)}%; luck would be 33%.` : "It gets better the longer you play." })));
  } else if (ctx.kind === "chess") {
    const g = ch.chess, had = document.activeElement?.dataset?.sq;
    const targets = ch.sel ? g.moves({ square: ch.sel, verbose: true }) : [];
    const board = el("div", { className: "board", role: "group", ariaLabel: "Chess board, you are White" });
    g.board().forEach((row, r) => row.forEach((p, f) => {
      const sq = "abcdefgh"[f] + (8 - r), to = targets.find((m) => m.to === sq);
      const b = el("button", { className: `${(r + f) % 2 ? "d" : "l"}${p?.color === "w" ? " w" : ""}${ch.sel === sq ? " sel" : ""}${to ? " to" : ""}${ch.last?.includes(sq) ? " last" : ""}`,
        textContent: p ? PIECES[p.type] + "\ufe0e" : "", ariaLabel: `${sq}${p ? `, ${p.color === "w" ? "white" : "black"} ${PNAMES[p.type]}` : ", empty"}${to ? ", legal move" : ""}` });
      b.dataset.sq = sq;
      b.onclick = () => {
        if (to) { const q = targets.find((m) => m.to === sq && m.promotion === "q"); send((q ?? to).san); return; }
        ch.sel = p?.color === "w" && ch.sel !== sq ? sq : null; drawPanel(); ready();
      };
      board.append(b);
    }));
    box.replaceChildren(board);
    if (had) board.querySelector(`[data-sq=${had}]`)?.focus();
  } else if (ctx.kind === "custom" && needsLog()) {
    const area = el("textarea", { placeholder: "Alice: are you coming tonight?\nBob: maybe, depends on the cat\nAlice: what does the cat have to do with it", ariaLabel: "Chat log" });
    const who = optionMenu({ label: "gzip plays", onpick: () => count() }), note = el("span", { className: "tally" });
    const file = el("input", { type: "file", accept: ".txt,.log,.md,text/*", tabIndex: -1, ariaHidden: "true" });
    const load = el("button", { type: "button", textContent: "Open File…", onclick: () => file.click() });
    const go = el("button", { textContent: "Start chatting", disabled: true });
    let log, pairs = [];
    const count = () => { pairs = log ? pairsFrom(log, who.value || null) : []; go.disabled = !pairs.length; note.textContent = area.value.trim() ? `${num(pairs.length)} exchanges found` : ""; };
    const read = () => {
      log = area.value.trim() ? parseLog(area.value.slice(-2e6)) : null;
      who.choices = (log?.names ?? []).slice(0, 40).map((n) => ({ value: n, label: `gzip plays ${n}` }));
      who.hidden = !log?.names.length; count();
    };
    area.oninput = read; who.hidden = true;
    file.onchange = async () => { if (file.files[0]) { area.value = (await file.files[0].text()).slice(-2e6); read(); } };
    go.onclick = () => {
      corpora.set("custom", pairs.slice(-6000).map(([u, a]) => { const b = exchange(u, a); return { u, a: text(b).split("\x02")[1], bytes: b }; }));
      ch.used = fillWindow(corpora.get("custom").map((e) => ({ e }))).reduce((n, r) => n + r.e.bytes.length, 0); meter(ch.used);
      $("#hello").hidden = true; drawPanel(); ready(); status(`gzip has read ${num(pairs.length)} exchanges${who.value ? ` and will answer as ${who.value}` : ""}. Say something.`); $("#input").focus();
    };
    box.replaceChildren(el("div", { className: "paste" }, area, el("div", { className: "ctl" }, load, file, who, go, note)));
  } else box.replaceChildren();
}

/* ---------- composer ---------- */
const input = $("#input");
function grow() { input.style.height = "auto"; input.style.height = `${input.scrollHeight}px`; input.style.overflowY = input.scrollHeight > 160 ? "auto" : "hidden"; }
input.oninput = grow;
input.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!busy) send(input.value); } };
$("#form").onsubmit = (e) => { e.preventDefault(); if (busy) busy.abort(); else send(input.value); };

/* ---------- go ---------- */
open(CONTEXTS[0]);
status("Starting the compressor…");
try {
  const cores = navigator.hardwareConcurrency || 2;
  engine = await Pool.create(new URL("../gzipt.wasm", import.meta.url), Math.max(1, Math.min(6, cores - 1)));
  status(); ready();
} catch (e) { status(`The compressor didn’t start: ${e.message}`, true); }
