'use strict';

/**
 * Game-agnostic Monte Carlo engine for trick-taking card games.
 *
 * Plays fair: a decision only uses what that player could know at the table (their own
 * hand, any hand that is face up, every card played so far, the bids, and which suits
 * each player has shown they're out of). Other players' cards are never read.
 *
 * How a card is chosen ("perfect-information Monte Carlo"):
 *   1. Deal the unseen cards to the other players many times, in ways that fit
 *      everything known: hand sizes, revealed voids, cards we passed them, and what
 *      their bids said (bridge auctions narrow down points and suit lengths).
 *   2. Card reading: every play is checked for what it says about the cards a player
 *      doesn't hold ("couldn't follow and didn't dump the Queen, so they probably
 *      haven't got it"); deals that contradict that are made much less likely.
 *   3. For each card we could play, play every deal out to the end with sensible,
 *      game-specific play for every seat; the last few tricks are searched exactly.
 *   4. Play the card with the best average result for us (or our team).
 *
 * Each game supplies a `rules` object (see ./games/*): legality, scoring, the playout
 * heuristics, and what bids reveal. The number of seats comes from the game (four for
 * most games, three for Teen Do Paanch), and a game with a short deck lists its cards
 * in `rules.deck`.
 */

const SUITS = ['clubs', 'diamonds', 'hearts', 'spades'];
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const VALUE = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14 };
const DECK = SUITS.flatMap((suit) => RANKS.map((rank) => ({ rank, suit, value: VALUE[rank] })));
const RANK_BY_VALUE = Object.fromEntries(RANKS.map((r) => [VALUE[r], r]));
const SUIT_BIT = { clubs: 1, diamonds: 2, hearts: 4, spades: 8 };

const cardId = (c) => `${c.rank}_${c.suit}`;
const teamOf = (seat) => seat % 2;
const partnerOf = (seat) => (seat + 2) % 4;

// ─── Randomness (seedable, so decisions can be reproduced in tests) ──────────
function makeRng(seed = Math.floor(Math.random() * 2 ** 32)) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace(list, rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// ─── Card helpers ────────────────────────────────────────────────────────────
const byValue = (a, b) => a.value - b.value;
const lowest = (cards) => cards.reduce((m, c) => (c.value < m.value ? c : m), cards[0]);
const highest = (cards) => cards.reduce((m, c) => (c.value >= m.value ? c : m), cards[0]);
const ofSuit = (cards, suit) => cards.filter((c) => c.suit === suit);
const suitCount = (hand, suit) => {
  let n = 0;
  for (const c of hand) if (c.suit === suit) n++;
  return n;
};
const holds = (hand, suit, value) => hand.some((c) => c.suit === suit && c.value === value);
const isVoid = (voids, seat, suit) => (voids[seat] & SUIT_BIT[suit]) !== 0;

function beats(challenger, current, led, trump) {
  if (trump) {
    if (challenger.suit === trump && current.suit !== trump) return true;
    if (current.suit === trump && challenger.suit !== trump) return false;
  }
  if (challenger.suit === current.suit) return challenger.value > current.value;
  return challenger.suit === led && current.suit !== led;
}

function trickWinner(trick, trump) {
  const led = trick[0].card.suit;
  let best = trick[0];
  for (let i = 1; i < trick.length; i++) if (beats(trick[i].card, best.card, led, trump)) best = trick[i];
  return best;
}

/** True if no unplayed card outside `hand` outranks `card` in its suit. */
function isMaster(card, hand, played) {
  for (let v = card.value + 1; v <= 14; v++) {
    if (played.has(`${RANK_BY_VALUE[v]}_${card.suit}`)) continue;
    if (holds(hand, card.suit, v)) continue;
    return false;
  }
  return true;
}

/** Unplayed cards of `suit` that are not in `hand` (i.e. held by someone else). */
function outstanding(suit, hand, played) {
  let n = 0;
  for (let v = 2; v <= 14; v++) {
    if (!played.has(`${RANK_BY_VALUE[v]}_${suit}`) && !holds(hand, suit, v)) n++;
  }
  return n;
}

/** Count of unplayed cards outside `hand` that outrank `card` in its suit. */
function higherOutstanding(card, hand, played) {
  let n = 0;
  for (let v = card.value + 1; v <= 14; v++) {
    if (!played.has(`${RANK_BY_VALUE[v]}_${card.suit}`) && !holds(hand, card.suit, v)) n++;
  }
  return n;
}

/** Two cards of a suit in one hand are interchangeable if every rank between them is
 * either in that hand or gone from earlier tricks. A card on the table in the current
 * trick still counts: holding K and J with their Q on the table, only the K wins it. */
function equivalent(a, b, hand, played, trick) {
  if (a.suit !== b.suit) return false;
  const lo = Math.min(a.value, b.value);
  const hi = Math.max(a.value, b.value);
  for (let v = lo + 1; v < hi; v++) {
    if (holds(hand, a.suit, v)) continue;
    if (!played.has(`${RANK_BY_VALUE[v]}_${a.suit}`)) return false;
    if (trick && trick.some((t) => t.card.suit === a.suit && t.card.value === v)) return false;
  }
  return true;
}

/** The lowest card in `hand` interchangeable with `card` (play the cheapest of a sequence). */
function bottomOfSequence(card, hand, played, trick) {
  let best = card;
  for (const c of hand) if (c.suit === card.suit && c.value < best.value && equivalent(c, card, hand, played, trick)) best = c;
  return best;
}

/** The highest card in `hand` interchangeable with `card`. */
function topOfSequence(card, hand, played, trick) {
  let best = card;
  for (const c of hand) if (c.suit === card.suit && c.value > best.value && equivalent(c, card, hand, played, trick)) best = c;
  return best;
}

// ─── What a seat can legitimately know ───────────────────────────────────────
function observe(game, seat, rules) {
  const n = game.hands.length;
  const voids = new Array(n).fill(0);
  const played = new Set();
  const plays = []; // every card played this hand, in order: { seat, card }
  const tricks = (game.trickHistory || []).map((h) => h.trick);
  if (game.currentTrick && game.currentTrick.length) tricks.push(game.currentTrick);
  for (const trick of tricks) {
    const led = trick[0].card.suit;
    for (const { seat: s, card } of trick) {
      played.add(cardId(card));
      plays.push({ seat: s, card: { ...card } });
      if (card.suit !== led) voids[s] |= SUIT_BIT[led];
    }
  }
  // Cards a short deck doesn't use count as gone, so "is this the top card left?" works.
  const absent = new Set();
  if (rules.deck) {
    const inDeck = new Set(rules.deck.map(cardId));
    for (const c of DECK) if (!inDeck.has(cardId(c))) absent.add(cardId(c));
  }
  for (const id of absent) played.add(id);
  const viewer = rules.viewerOf ? rules.viewerOf(game, seat) : seat;
  const k = {
    gameType: game.gameType,
    n,
    seat,
    viewer,
    hand: game.hands[seat].map((c) => ({ ...c })),
    known: { [seat]: game.hands[seat].map((c) => ({ ...c })) }, // hands we can see in full
    pinned: {}, // seat → cards we know they hold (e.g. cards we passed them)
    counts: game.hands.map((h) => h.length), // hand sizes are public
    played,
    absent,
    plays,
    voids,
    trick: (game.currentTrick || []).map((t) => ({ seat: t.seat, card: { ...t.card } })),
    tricks: [...(game.tricks || new Array(n).fill(0))],
    trickCount: (game.trickHistory || []).length,
    bids: [...(game.bids || new Array(n).fill(null))],
    dealerSeat: game.dealerSeat ?? 0,
  };
  if (rules.observe) rules.observe(game, k);
  readPlays(k, rules);
  return k;
}

/** Deals the unseen cards to the seats we can't see, consistent with what `k` knows. */
function sampleHidden(k, rules, rng) {
  const knownIds = new Set();
  for (const s of Object.keys(k.known)) for (const c of k.known[s]) knownIds.add(cardId(c));
  const fill = seatsOf(k.n).filter((s) => !k.known[s]);
  const pinned = {};
  for (const s of fill) {
    pinned[s] = (k.pinned[s] || []).filter((c) => !k.played.has(cardId(c)));
    for (const c of pinned[s]) knownIds.add(cardId(c));
  }
  const unknown = DECK.filter((c) => !k.played.has(cardId(c)) && !knownIds.has(cardId(c)));
  const tries = rules.violation ? (rules.sampleTries || 24) : 1;

  let best = null;
  let bestPenalty = Infinity;
  for (let t = 0; t < tries && bestPenalty > 0; t++) {
    const hands = dealOnce(k, rules, rng, fill, pinned, unknown);
    if (!hands) continue;
    const penalty = rules.violation ? rules.violation(k, hands) : 0;
    if (penalty < bestPenalty) {
      best = hands;
      bestPenalty = penalty;
    }
  }
  if (best) return best;
  // Practically unreachable; fall back to an unconstrained deal.
  const pool = shuffleInPlace(unknown.slice(), rng);
  const hands = {};
  for (const s of fill) hands[s] = pinned[s].concat(pool.splice(0, k.counts[s] - pinned[s].length));
  return hands;
}

function dealOnce(k, rules, rng, fill, pinned, unknown) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const respectVoids = attempt < 10;
    const need = {};
    const hands = {};
    for (const s of fill) {
      hands[s] = pinned[s].slice();
      need[s] = k.counts[s] - pinned[s].length;
    }
    const allowed = (s, card) => !(respectVoids && isVoid(k.voids, s, card.suit));
    // Most-constrained cards first (fewest seats can take them), random order within that.
    const order = shuffleInPlace(unknown.slice(), rng)
      .map((c) => ({ c, n: fill.filter((s) => allowed(s, c)).length, p: rules.sampleFirst ? rules.sampleFirst(c) : 0 }))
      .sort((a, b) => a.n - b.n || b.p - a.p)
      .map((x) => x.c);
    let ok = true;
    for (const card of order) {
      const eligible = fill.filter((s) => need[s] > 0 && allowed(s, card));
      if (!eligible.length) { ok = false; break; }
      const id = cardId(card);
      const ws = eligible.map((s) => need[s]
        * (rules.weight ? rules.weight(k, s, card, hands[s], need[s]) : 1)
        * ((k.unlikely && k.unlikely[s].get(id)) ?? 1));
      let r = rng() * ws.reduce((a, b) => a + b, 0);
      let pick = eligible[eligible.length - 1];
      for (let i = 0; i < eligible.length; i++) {
        r -= ws[i];
        if (r <= 0) { pick = eligible[i]; break; }
      }
      hands[pick].push(card);
      need[pick]--;
    }
    if (ok) return hands;
  }
  return null;
}

// ─── Simulation (a light-weight copy of the rules, for playouts) ─────────────
const seatsOf = (n) => Array.from({ length: n }, (_, s) => s);

function makeSim(k, rules, hidden, fields = null) {
  const hands = seatsOf(k.n).map(() => []);
  for (let s = 0; s < k.n; s++) {
    if (k.known[s]) hands[s] = k.known[s].slice();
    else if (hidden && hidden[s]) hands[s] = hidden[s].slice();
  }
  return {
    rules,
    n: k.n,
    hands,
    trick: k.trick.slice(),
    turn: k.trick.length ? (k.trick[k.trick.length - 1].seat + 1) % k.n : k.seat,
    played: new Set(k.played),
    voids: k.voids.slice(),
    tricks: k.tricks.slice(),
    trickCount: k.trickCount,
    done: false,
    ...(fields || rules.simFields(k)),
  };
}

function cloneSim(sim) {
  const copy = { ...sim };
  copy.hands = sim.hands.map((h) => h.slice());
  copy.trick = sim.trick.slice();
  copy.played = new Set(sim.played);
  copy.voids = sim.voids.slice();
  copy.tricks = sim.tricks.slice();
  if (sim.rules.cloneFields) sim.rules.cloneFields(sim, copy);
  return copy;
}

function simPlay(sim, seat, card) {
  const R = sim.rules;
  const hand = sim.hands[seat];
  const idx = hand.findIndex((c) => c.rank === card.rank && c.suit === card.suit);
  hand.splice(idx, 1);
  const led = sim.trick.length ? sim.trick[0].card.suit : null;
  if (led && card.suit !== led) sim.voids[seat] |= SUIT_BIT[led];
  if (R.afterPlay) R.afterPlay(sim, seat, card, led);
  sim.trick.push({ seat, card });
  sim.played.add(cardId(card));
  if (sim.trick.length < sim.n) {
    sim.turn = (seat + 1) % sim.n;
    return;
  }
  const win = trickWinner(sim.trick, R.trump(sim));
  sim.tricks[win.seat]++;
  sim.trickCount++;
  R.afterTrick(sim, win.seat, sim.trick);
  sim.trick = [];
  sim.turn = win.seat;
  if (!sim.done && cardsLeft(sim) === 0) sim.done = true;
}

function rollout(sim) {
  let guard = 60;
  while (!sim.done && guard-- > 0) {
    const seat = sim.turn;
    const hand = sim.hands[seat];
    if (!hand.length) break;
    const legal = sim.rules.legal(sim, seat);
    simPlay(sim, seat, legal.length === 1 ? legal[0] : sim.rules.policy(sim, seat, legal));
  }
  return sim;
}

function cardsLeft(sim) {
  let n = 0;
  for (const h of sim.hands) n += h.length;
  return n;
}

/** Distinct choices: drop cards interchangeable with a lower one already kept. */
function distinctChoices(sim, seat, legal) {
  const R = sim.rules;
  const hand = sim.hands[seat];
  const sorted = legal.slice().sort((a, b) => (a.suit < b.suit ? -1 : a.suit > b.suit ? 1 : a.value - b.value));
  const out = [];
  for (const c of sorted) {
    const prev = out[out.length - 1];
    if (prev && !(R.special && (R.special(c) || R.special(prev))) && equivalent(prev, c, hand, sim.played, sim.trick)) continue;
    out.push(c);
  }
  return out;
}

/**
 * Exact search of the last few tricks on a fully dealt position. Team games are
 * zero-sum between the partnerships (alpha-beta); others use max-n (each seat
 * maximises its own result).
 */
function solve(sim, rootSeat, alpha = -Infinity, beta = Infinity) {
  const R = sim.rules;
  if (sim.done || cardsLeft(sim) === 0) return R.team ? R.utility(sim, rootSeat) : seatUtilities(sim);
  const seat = sim.turn;
  const moves = distinctChoices(sim, seat, R.legal(sim, seat));
  if (R.team) {
    const maximizing = teamOf(seat) === teamOf(rootSeat);
    let best = maximizing ? -Infinity : Infinity;
    for (const card of moves) {
      const next = cloneSim(sim);
      simPlay(next, seat, card);
      const v = solve(next, rootSeat, alpha, beta);
      if (maximizing) {
        if (v > best) best = v;
        if (best > alpha) alpha = best;
      } else {
        if (v < best) best = v;
        if (best < beta) beta = best;
      }
      if (alpha >= beta) break;
    }
    return best;
  }
  let bestVec = null;
  for (const card of moves) {
    const next = cloneSim(sim);
    simPlay(next, seat, card);
    const vec = solve(next, rootSeat);
    if (!bestVec || vec[seat] > bestVec[seat]) bestVec = vec;
  }
  return bestVec;
}

function seatUtilities(sim) {
  return seatsOf(sim.n).map((s) => sim.rules.utility(sim, s));
}

/** Plays a position to the end and returns the result for `seat`. */
function finish(sim, seat, solveAt) {
  if (cardsLeft(sim) <= solveAt) {
    const v = solve(sim, seat);
    return sim.rules.team ? v : v[seat];
  }
  rollout(sim);
  return sim.rules.utility(sim, seat);
}

// ─── Card reading: what each play says about the cards a player doesn't hold ─
/**
 * Walks the hand so far and collects the game's inferences, such as "last to play,
 * didn't take the opponents' trick, so has nothing higher in that suit" or "couldn't
 * follow and didn't dump the Queen of Spades, so doesn't hold it". Each inference
 * lowers the chance of dealing those cards to that player (it doesn't rule them out:
 * people make mistakes and sometimes hold back on purpose).
 */
function readPlays(k, rules) {
  k.unlikely = seatsOf(k.n).map(() => new Map());
  if (!rules.readTrick || rules.reading === false) return;
  const played = new Set(k.absent || []);
  const voids = new Array(k.n).fill(0);
  for (let start = 0; start < k.plays.length; start += k.n) {
    const trick = k.plays.slice(start, start + k.n);
    const led = trick[0].card.suit;
    for (let i = 0; i < trick.length; i++) {
      const { seat, card } = trick[i];
      if (seat !== k.viewer && seat !== k.seat && !k.known[seat]) {
        const found = rules.readTrick({ k, seat, card, before: trick.slice(0, i), led, played, voids, trickNo: start / k.n });
        for (const { ids, weight } of found || []) {
          for (const id of ids) {
            if (played.has(id) || id === cardId(card)) continue;
            const prev = k.unlikely[seat].get(id) ?? 1;
            k.unlikely[seat].set(id, Math.min(prev, weight));
          }
        }
      }
      played.add(cardId(card));
      if (card.suit !== led) voids[seat] |= SUIT_BIT[led];
    }
  }
}

/** Unplayed cards of `suit` above `value` (ids), as of `played`. */
function idsAbove(suit, value, played) {
  const out = [];
  for (let v = value + 1; v <= 14; v++) {
    const id = `${RANK_BY_VALUE[v]}_${suit}`;
    if (!played.has(id)) out.push(id);
  }
  return out;
}

// ─── Decisions ───────────────────────────────────────────────────────────────
const BUDGET_MS = Number(process.env.AI_BUDGET_MS) || 120;
const DEFAULTS = { samples: 160, minSamples: 24, budgetMs: BUDGET_MS };

/** Picks the card with the best average result over sampled deals. */
function chooseCard(game, seat, rules, opts = {}) {
  const { samples, minSamples, budgetMs } = { ...DEFAULTS, ...opts };
  const k = observe(game, seat, rules);
  const probe = makeSim(k, rules, null);
  const legal = rules.legal(probe, seat);
  if (legal.length === 1) return legal[0];
  const choices = distinctChoices(probe, seat, legal);
  if (choices.length === 1) return choices[0];

  const rng = opts.rng || makeRng(opts.seed);
  const solveAt = opts.solveAt ?? rules.solveAt ?? 8;
  if (opts.reading === false) k.unlikely = null;
  const totals = new Array(choices.length).fill(0);
  const started = Date.now();
  let n = 0;
  while (n < samples && (n < minSamples || budgetMs === Infinity || Date.now() - started < budgetMs)) {
    const hidden = sampleHidden(k, rules, rng);
    n++;
    choices.forEach((card, i) => {
      const sim = makeSim(k, rules, hidden);
      simPlay(sim, seat, card);
      totals[i] += finish(sim, seat, solveAt);
    });
  }
  // Best average; on a near-tie keep the cheaper card.
  let bestIdx = 0;
  const tol = 1e-9 * n;
  for (let i = 1; i < choices.length; i++) {
    const diff = totals[i] - totals[bestIdx];
    if (diff > tol || (Math.abs(diff) <= tol && choices[i].value < choices[bestIdx].value)) bestIdx = i;
  }
  return choices[bestIdx];
}

module.exports = {
  SUITS,
  RANKS,
  VALUE,
  DECK,
  RANK_BY_VALUE,
  SUIT_BIT,
  cardId,
  teamOf,
  partnerOf,
  makeRng,
  shuffleInPlace,
  byValue,
  lowest,
  highest,
  ofSuit,
  suitCount,
  holds,
  isVoid,
  beats,
  trickWinner,
  isMaster,
  outstanding,
  higherOutstanding,
  equivalent,
  bottomOfSequence,
  topOfSequence,
  observe,
  sampleHidden,
  makeSim,
  cloneSim,
  simPlay,
  rollout,
  finish,
  solve,
  distinctChoices,
  readPlays,
  idsAbove,
  seatsOf,
  cardsLeft,
  chooseCard,
  DEFAULTS,
};
