'use strict';

/**
 * Teen Do Paanch (3-2-5): three players, each for themselves, each with a trick target.
 * Card play uses the shared Monte Carlo search (three seats, a 30-card deck). Every
 * trick is worth the same to everyone, so each seat simply maximises its own tricks.
 *
 * What the AI knows beyond the cards played: which cards changed hands in pulls it took
 * part in (the card it drew blind and the card it gave, or the card drawn from it).
 */

const core = require('../core');
const engine = require('../../teendopaanch');

const { lowest, highest, isMaster, outstanding, trickWinner, beats, cardId, idsAbove, suitCount } = core;

const val = (c, trump) => c.value + (c.suit === trump ? 20 : 0);
const cheapest = (cards, trump) => cards.reduce((m, c) => (val(c, trump) < val(m, trump) ? c : m), cards[0]);

const rules = {
  name: 'teendopaanch',
  team: false,
  solveAt: 9,
  deck: engine.DECK,
  legal: (sim, seat) => engine.legalFor(sim.hands[seat], sim.trick),
  trump: (sim) => sim.trumpSuit,
  observe(game, k) {
    k.trumpSuit = game.trumpSuit;
    k.targets = [...game.targets];
    const mine = new Set(game.hands[k.seat].map(cardId));
    for (const p of game.pullLog || []) {
      if (!p.gave) continue; // a pull between the other two: cards unseen
      // We gave them a card: they hold it (unless it came back to us later).
      if (p.from === k.seat && !mine.has(cardId(p.gave))) (k.pinned[p.to] = k.pinned[p.to] || []).push({ ...p.gave });
      // They drew a card from us: they hold it.
      if (p.to === k.seat && !mine.has(cardId(p.took))) (k.pinned[p.from] = k.pinned[p.from] || []).push({ ...p.took });
    }
  },
  simFields: (k) => ({ trumpSuit: k.trumpSuit, targets: k.targets }),
  afterTrick() {},
  utility: (sim, seat) => sim.tricks[seat] - sim.targets[seat],
  policy,
  readTrick,
};

/** Last to play, followed suit, and let a beatable trick go: nothing higher in that suit.
 * Couldn't follow and didn't trump a trick won in the led suit: probably no trumps. */
function readTrick(c) {
  const trump = c.k.trumpSuit;
  if (!c.before.length) return [];
  const win = trickWinner(c.before, trump);
  const out = [];
  if (c.before.length === c.k.n - 1 && c.card.suit === c.led && win.card.suit === c.led && c.card.value < win.card.value) {
    out.push({ ids: idsAbove(c.led, win.card.value, c.played), weight: 0.25 });
  }
  if (trump && c.card.suit !== c.led && c.card.suit !== trump && c.led !== trump && win.card.suit !== trump) {
    out.push({ ids: idsAbove(trump, 1, c.played), weight: 0.35 });
  }
  return out;
}

function policy(sim, seat, legal) {
  const hand = sim.hands[seat];
  const trump = sim.trumpSuit;
  const played = sim.played;
  if (!sim.trick.length) {
    const side = legal.filter((c) => c.suit !== trump);
    const masters = side.filter((c) => isMaster(c, hand, played) && outstanding(c.suit, hand, played) > 0);
    if (masters.length) return highest(masters);
    const trumps = legal.filter((c) => c.suit === trump);
    if (trumps.length >= 3 && isMaster(highest(trumps), hand, played)) return highest(trumps);
    if (side.length) {
      const longest = side.reduce((m, c) => (suitCount(hand, c.suit) > suitCount(hand, m.suit) ? c : m), side[0]);
      return lowest(side.filter((c) => c.suit === longest.suit));
    }
    return lowest(legal);
  }
  const led = sim.trick[0].card.suit;
  const win = trickWinner(sim.trick, trump);
  const last = sim.trick.length === sim.n - 1;
  const beaters = legal.filter((c) => beats(c, win.card, led, trump));
  if (beaters.length) {
    if (last) return cheapest(beaters, trump);
    const sure = beaters.filter((c) => isMaster(c, hand, played) && (c.suit === trump || !trump || outstanding(led, hand, played) > 1));
    if (sure.length) return cheapest(sure, trump);
    if (legal[0].suit !== led || !legal.some((c) => c.suit === led)) return cheapest(beaters, trump); // ruff
  }
  return cheapest(legal, trump);
}

// ─── Calling trump from the first five cards ─────────────────────────────────
function chooseTrump(game, seat, opts = {}) {
  const rng = opts.rng || core.makeRng(opts.seed);
  const samples = opts.trumpSamples ?? 40;
  const mine = game.hands[seat].map((c) => ({ ...c }));
  const seen = new Set(mine.map(cardId));
  const unseen = engine.DECK.filter((c) => !seen.has(cardId(c)));
  const absent = new Set(core.DECK.map(cardId).filter((cid) => !engine.DECK.some((c) => cardId(c) === cid)));
  const totals = Object.fromEntries(engine.SUITS.map((s) => [s, 0]));
  for (let n = 0; n < samples; n++) {
    const pool = core.shuffleInPlace(unseen.map((c) => ({ ...c })), rng);
    const hands = [[], [], []];
    hands[seat] = mine.concat(pool.splice(0, 5));
    for (const s of [0, 1, 2]) if (s !== seat) hands[s] = pool.splice(0, 10);
    for (const suit of engine.SUITS) {
      const sim = {
        rules, n: 3, hands: hands.map((h) => h.slice()), trick: [], turn: seat, played: new Set(absent),
        voids: [0, 0, 0], tricks: [0, 0, 0], trickCount: 0, done: false, trumpSuit: suit, targets: [...game.targets],
      };
      core.rollout(sim);
      totals[suit] += sim.tricks[seat];
    }
  }
  const count = (s) => mine.filter((c) => c.suit === s).length;
  return engine.SUITS.slice().sort((a, b) => totals[b] - totals[a] || count(b) - count(a))[0];
}

// ─── Pulling: draw blind, then give back the least useful card ──────────────
/** The draw is blind (the other hand is shuffled face down), so any card will do. */
function choosePullIndex(game, rng) {
  const n = game.pullOrder.length;
  return Math.floor(rng() * n);
}

/**
 * Give back the card we'll miss least: a low card, not a trump, ideally the last of
 * a short suit (so we can trump that suit later) and never a sure winner.
 */
function chooseGift(game, seat) {
  const hand = game.hands[seat];
  const trump = game.trumpSuit;
  const played = new Set();
  let best = hand[0];
  let bestScore = Infinity;
  for (const c of hand) {
    let score = val(c, trump);
    const count = suitCount(hand, c.suit);
    if (c.suit !== trump && count === 1) score -= 4; // giving it makes a void
    if (isMaster(c, hand, played)) score += 8;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return cardId(best);
}

/** Whatever this seat must do now. */
function chooseAction(game, seat, opts = {}) {
  if (game.phase === engine.GAME_PHASES.TRUMP_SELECTION) return { type: 'trump', suit: chooseTrump(game, seat, opts) };
  if (game.phase === engine.GAME_PHASES.PULLING) {
    if (game.pullStep === 'take') return { type: 'pull', index: choosePullIndex(game, opts.rng || core.makeRng(opts.seed)) };
    return { type: 'give', cardId: chooseGift(game, seat) };
  }
  return { type: 'play', cardId: cardId(core.chooseCard(game, seat, rules, opts)) };
}

module.exports = { rules, chooseTrump, chooseGift, chooseAction, policy };
