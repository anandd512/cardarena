'use strict';

/**
 * Badam Satti (sevens) AI.
 *
 * Plays fair: it knows its own hand, the layout, every move so far and everyone's card
 * count. Card reading comes from passes: a player who passed held no card that fitted
 * at that moment, so none of those cards can be in their hand.
 *
 * Each candidate card is judged by Monte Carlo: deal the unseen cards to the others in
 * ways that fit what's known, play the deal out with sensible play for everyone, and
 * keep the card that leaves us the fewest penalty points compared with the others.
 *
 * The playout style (and the tie-breaker) follows how good players think about sevens:
 *   - play cards that open the way for more of your own cards;
 *   - hold back a card that would open a run for opponents (a blocker), as long as you
 *     have other moves, but don't get stuck holding it at the end;
 *   - shed expensive cards (K, Q, J) when it costs nothing.
 */

const core = require('../core');
const engine = require('../../badam');

const { cardId, makeRng, shuffleInPlace } = core;
const { ORD, SUITS } = engine;
const RANK_OF = Object.fromEntries(Object.entries(ORD).map(([r, v]) => [v, r]));
const FULL = SUITS.flatMap((suit) => Object.keys(ORD).map((rank) => ({ rank, suit, value: ORD[rank] })));
const idOf = (suit, v) => `${RANK_OF[v]}_${suit}`;

const cloneLayout = (layout) => Object.fromEntries(SUITS.map((s) => [s, layout[s] ? { ...layout[s] } : null]));

/** Cards that fit the layout right now (ids). */
function openIds(layout) {
  const out = [];
  for (const suit of SUITS) {
    const row = layout[suit];
    if (!row) out.push(idOf(suit, 7));
    else {
      if (row.lo > 1) out.push(idOf(suit, row.lo - 1));
      if (row.hi < 13) out.push(idOf(suit, row.hi + 1));
    }
  }
  return out;
}

/** What `seat` can know: hands it can't see, and what passes ruled out for each player. */
function observe(game, seat) {
  const n = game.players.length;
  const played = new Set();
  const cannot = Array.from({ length: n }, () => new Set());
  const layout = Object.fromEntries(SUITS.map((s) => [s, null]));
  for (const m of game.history) {
    if (m.type === 'pass') {
      for (const cid of openIds(layout)) cannot[m.seat].add(cid);
    } else {
      engine.place(layout, m.card);
    }
  }
  // Everything on the table is out of play.
  for (const suit of SUITS) {
    const row = game.layout[suit];
    if (row) for (let v = row.lo; v <= row.hi; v++) played.add(idOf(suit, v));
  }
  return {
    n,
    seat,
    hand: game.hands[seat].map((c) => ({ ...c })),
    counts: game.hands.map((h) => h.length),
    layout: cloneLayout(game.layout),
    played,
    cannot,
    first: !SUITS.some((suit) => game.layout[suit]),
  };
}

/** Deals the unseen cards to the other players, respecting counts and passes. */
function sampleHands(k, rng) {
  const mine = new Set(k.hand.map(cardId));
  const unseen = FULL.filter((c) => !k.played.has(cardId(c)) && !mine.has(cardId(c)));
  const others = [];
  for (let s = 0; s < k.n; s++) if (s !== k.seat) others.push(s);
  for (let attempt = 0; attempt < 8; attempt++) {
    const strict = attempt < 6;
    const need = {};
    const hands = {};
    for (const s of others) { hands[s] = []; need[s] = k.counts[s]; }
    const allowed = (s, c) => !strict || !k.cannot[s].has(cardId(c));
    const order = shuffleInPlace(unseen.slice(), rng)
      .map((c) => ({ c, m: others.filter((s) => allowed(s, c)).length }))
      .sort((a, b) => a.m - b.m)
      .map((x) => x.c);
    let ok = true;
    for (const c of order) {
      const eligible = others.filter((s) => need[s] > 0 && allowed(s, c));
      if (!eligible.length) { ok = false; break; }
      const total = eligible.reduce((a, s) => a + need[s], 0);
      let r = rng() * total;
      let pick = eligible[eligible.length - 1];
      for (const s of eligible) { r -= need[s]; if (r <= 0) { pick = s; break; } }
      hands[pick].push(c);
      need[pick]--;
    }
    if (ok) return hands;
  }
  return null;
}

// ─── Playout style ───────────────────────────────────────────────────────────
/** How attractive playing `card` is for a player holding `hand` (higher = better). */
function moveScore(card, hand, layout) {
  const mine = new Set(hand.map(cardId));
  const v = ORD[card.rank];
  const dirs = card.rank === '7' ? [-1, 1] : [layout[card.suit] && v < layout[card.suit].lo ? -1 : 1];
  let ownChain = 0;
  let theirs = 0;
  for (const d of dirs) {
    // Walk outward: our own cards we can follow up with, then the cards this frees for others.
    let x = v + d;
    let run = true;
    while (x >= 1 && x <= 13) {
      if (mine.has(idOf(card.suit, x))) {
        if (run) ownChain++;
        else break;
      } else {
        run = false;
        theirs++;
      }
      x += d;
    }
  }
  // The nearest cards we still need in this suit beyond the run: opening is how we reach them.
  const holdingFurther = hand.some((c) => c.suit === card.suit && c !== card);
  return 2.2 * ownChain + (holdingFurther ? 1.2 : 0) - 0.55 * theirs + 0.18 * ORD[card.rank];
}

function pickMove(hand, layout, first, rng) {
  const legal = engine.legalFor(hand, layout, first);
  if (legal.length <= 1) return legal[0] || null;
  let best = null;
  let bestScore = -Infinity;
  for (const c of legal) {
    const s = moveScore(c, hand, layout) + (rng ? rng() * 0.3 : 0);
    if (s > bestScore) { bestScore = s; best = c; }
  }
  return best;
}

/** Plays to the end of the deal; returns everyone's penalty points. */
function playout(hands, layout, turn, first, rng) {
  const n = hands.length;
  let guard = 400;
  while (guard-- > 0) {
    const card = pickMove(hands[turn], layout, first, rng);
    if (card) {
      hands[turn].splice(hands[turn].indexOf(card), 1);
      engine.place(layout, card);
      first = false;
      if (!hands[turn].length) break;
    }
    turn = (turn + 1) % n;
  }
  return hands.map((h) => h.reduce((sum, c) => sum + engine.penaltyOf(c), 0));
}

const BUDGET_MS = Number(process.env.AI_BUDGET_MS) || 120;

/** Our penalty against the average of the others: lower for us is better. */
function chooseCard(game, seat, opts = {}) {
  const legal = engine.getLegalCards(game, seat);
  if (legal.length <= 1) return legal[0] || null;
  const k = observe(game, seat);
  const rng = opts.rng || makeRng(opts.seed);
  const samples = opts.samples ?? 120;
  const minSamples = opts.minSamples ?? 20;
  const budget = opts.budgetMs ?? BUDGET_MS;
  const totals = new Array(legal.length).fill(0);
  const started = Date.now();
  let n = 0;
  while (n < samples && (n < minSamples || budget === Infinity || Date.now() - started < budget)) {
    const hidden = sampleHands(k, rng);
    if (!hidden) break;
    n++;
    legal.forEach((card, i) => {
      const hands = [];
      for (let s = 0; s < k.n; s++) hands[s] = s === seat ? k.hand.filter((c) => cardId(c) !== cardId(card)) : hidden[s].slice();
      const layout = cloneLayout(k.layout);
      engine.place(layout, card);
      const pen = hands[seat].length ? playout(hands, layout, (seat + 1) % k.n, false, rng) : hands.map((h) => h.reduce((a, c) => a + engine.penaltyOf(c), 0));
      const others = pen.reduce((a, b) => a + b, 0) - pen[seat];
      totals[i] += others / (k.n - 1) - pen[seat];
    });
  }
  let best = 0;
  for (let i = 1; i < legal.length; i++) {
    const d = totals[i] - totals[best];
    if (d > 1e-9 || (Math.abs(d) <= 1e-9 && moveScore(legal[i], k.hand, k.layout) > moveScore(legal[best], k.hand, k.layout))) best = i;
  }
  if (!n) return pickMove(k.hand, k.layout, k.first, null);
  return legal[best];
}

function chooseAction(game, seat, opts = {}) {
  const card = chooseCard(game, seat, opts);
  return card ? { type: 'play', cardId: cardId(card) } : { type: 'pass' };
}

module.exports = { chooseAction, chooseCard, observe, sampleHands, moveScore, openIds };
