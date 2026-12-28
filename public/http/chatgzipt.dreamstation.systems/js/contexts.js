// What gzip gets to read before you start typing.
// `fills` is how many bytes of the window the corpus takes up, for the meter to
// show before the corpus has downloaded. `node test/fills.js` checks them.
export const CONTEXTS = [
  { id: "assistant", name: "Assistant", file: "assistant", fills: 28487, blurb: "ChatGZIPT is not a neural network. It is what vanilla, unmodified gzip thinks will compress against an existing sliding window of 2,726 AI chats (or, for other contexts, other relevant datasets).",
    starters: ["How do I learn guitar?", "Can you help me fix my Python code?", "Help me write a poem about the sea", "Plan a trip to Japan"],
    opts: { mode: "bytes", key: 6, spanLen: 6, maxLen: 600 } },
  { id: "adventure", name: "Text adventure", file: "adventure", fills: 21691, blurb: "You are in a maze of twisty little back‐references, all alike.",
    starters: ["look", "go north", "attack troll", "open mailbox"], opts: { key: 5, spanLen: 6, maxLen: 320 } },
  { id: "shell", name: "Shell", file: "shell", fills: 27858, mono: true,
    starters: ["ls -la", "git push", "cat main.c", "sudo make me a sandwich"], opts: { key: 6, spanLen: 6, maxLen: 420 } },
  { id: "shakespeare", name: "Shakespeare", file: "shakespeare", fills: 28493,
    starters: ["What say you, my lord?", "I love thee", "Where is the crown?", "Who goes there?"], opts: { key: 6, spanLen: 6, maxLen: 400 } },
  { id: "chess-human", name: "Chess (human)", file: "chess-human", fills: 28945, kind: "chess", blurb: "You’re White. gzip plays whichever legal move compresses best after 1,600 rapid and classical games by strong Lichess players.", starters: [] },
  { id: "chess-stockfish", name: "Chess (Stockfish)", file: "chess-stockfish", fills: 28456, kind: "chess", blurb: "You’re White. gzip has read 1,199 games of Stockfish 19 playing itself.", starters: [] },
  { id: "rps", name: "Rock paper scissors", kind: "rps", blurb: "gzip predicts your next move from your last ones. Try to be incompressible. I recommend playing at least 50 games — it can get surprisingly hard to hold down to luck level!", starters: [] },
  { id: "blank", name: "Blank slate", blurb: "No corpus at all. It knows only what you’ve said in this chat.",
    starters: ["hello gzip how are you today", "what do you like to do"], opts: { mode: "bytes", horizon: 6, temperature: 1, maxLen: 60, key: 4, spanLen: 4 } },
  { id: "custom", name: "Bring your own", kind: "custom", blurb: "Paste a chat log and gzip will play one of the people in it.",
    starters: [], opts: { key: 6, spanLen: 6, maxLen: 300 } },
];
export const DEFAULTS = { mode: "spans", level: 9, temperature: 0.5, beam: 32, horizon: 24, key: 6, spanLen: 6, tail: 80, maxLen: 400 };

/* Turn pasted text into exchanges. Understands "Name: message" lines, with or
 * without a WhatsApp-style timestamp; otherwise treats each line as a reply to
 * the one before. */
export function parseLog(raw) {
  const lines = raw.replace(/\r/g, "").replace(/[\u200e\u200f]/g, "").split("\n");
  const stamp = /^\s*(?:\[[^\]]{4,30}\]|\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4},? [\d:.]+(?:\s?[ap]\.?m\.?)?\s+-)\s*/i;
  const parsed = lines.map((l) => { const m = l.replace(stamp, "").match(/^([^:]{1,32}):(?:\s+(.*))?$/); return m && { who: m[1].trim(), text: m[2] ?? "" }; });
  const count = new Map();
  for (const p of parsed) if (p) count.set(p.who, (count.get(p.who) || 0) + 1);
  const names = [...count].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).map(([n]) => n);
  if (names.length < 2) {
    const t = lines.map((l) => l.trim()).filter(Boolean);
    return { names: [], turns: t.map((text) => ({ who: null, text })) };
  }
  const known = new Set(names), turns = [];
  lines.forEach((l, i) => {
    const p = parsed[i] && known.has(parsed[i].who) ? parsed[i] : null;
    const last = turns.at(-1);
    if (p && last?.who !== p.who) turns.push({ ...p });
    else if (last && (p || l.trim())) last.text += "\n" + (p ? p.text : l);
  });
  return { names, turns: turns.map((t) => ({ who: t.who, text: t.text.trim() })).filter((t) => t.text) };
}
export function pairsFrom({ turns }, who) {
  const out = [];
  for (let i = 1; i < turns.length; i++)
    if (!who || (turns[i].who === who && turns[i - 1].who !== who)) out.push([turns[i - 1].text.slice(0, 1000), turns[i].text.slice(0, 2000)]);
  return out;
}
