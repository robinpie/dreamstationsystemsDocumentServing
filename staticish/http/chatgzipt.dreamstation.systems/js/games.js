import { Chess } from "../vendor/chess.js";
import { bytes, concat, choose } from "./generate.js";

const pickMin = (costs) => {
  const best = Math.min(...costs), ties = [...costs.keys()].filter((i) => costs[i] - best < 1e-9);
  return ties[Math.floor(Math.random() * ties.length)];
};

/* ---- Rock paper scissors ----
 * Your past moves are the context; the cheapest next move is the prediction.
 * Four letters each, so no move is cheaper just for being shorter. */
export const MOVES = ["rock", "paper", "scissors"];
const TOKENS = ["rock", "papr", "scis"].map(bytes);
export const beats = (m) => (m + 1) % 3;
export async function predictRps(engine, past, level) {
  const costs = await choose(engine, concat(...past.slice(-8000).map((m) => TOKENS[m])), TOKENS, level);
  return { guess: pickMin(Array.from(costs)), costs };
}
export function parseRps(s) {
  const t = s.trim().toLowerCase();
  return { r: 0, rock: 0, p: 1, paper: 1, s: 2, scissors: 2 }[t.replace(/[^a-z]/g, "")] ?? null;
}

/* ---- Chess ----
 * Fill the window with the games whose openings make this one cheapest, then
 * score each legal move. The small per-letter credit stops it from preferring
 * moves with short names (measured in test/games.js). */
const CREDIT = 4;
export function moveText(chess) {
  return chess.history().map((m, i) => (i % 2 ? " " : `${i ? " " : ""}${i / 2 + 1}. `) + m).join("");
}
export const encodeGame = (g) => bytes("\n" + g);
export function packGames(games) {             // as many as fit, best first
  const used = [];
  let size = 0;
  for (const g of games) { if (size + g.length > 29000) break; used.push(g); size += g.length; }
  return used;
}
async function chessWindow(engine, games, chess, level) {
  const n = chess.history().length;
  // Start-of-line and trailing space included, so "1. e4" only counts as a match
  // for games that really begin that way.
  const now = bytes("\n" + moveText(chess) + (n % 2 ? " " : `${n ? " " : ""}${n / 2 + 1}. `));
  await engine.prime(new Uint8Array(0), level);
  const bits = await engine.rank(games.map((g) => g.subarray(0, now.length)), now);
  const order = Array.from(bits.keys()).sort((a, b) => bits[a] - bits[b]);
  return concat(...packGames(order.map((i) => games[i])).reverse(), now);
}
export async function chessReply(engine, games, chess, level) {
  const before = await chessWindow(engine, games, chess, level);
  const legal = chess.moves();
  const costs = await choose(engine, before, legal.map((m) => bytes(m + " ")), level);
  const ranked = legal.map((san, i) => ({ san, bits: costs[i] - CREDIT * (san.length + 1) }));
  const move = ranked[pickMin(ranked.map((r) => r.bits))];
  ranked.sort((a, b) => a.bits - b.bits);
  return { move: move.san, ranked, window: before.length, before };
}
export { Chess };
