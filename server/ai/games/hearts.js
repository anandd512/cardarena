'use strict';

/** Hearts: avoid hearts (1 each) and the Queen of Spades (13); or take all 26. */

const core = require('../core');
const engine = require('../../hearts');

const {
  lowest, highest, suitCount, isVoid, trickWinner, higherOutstanding, outstanding, cardId,
} = core;

const isQueen = (c) => c.suit === 'spades' && c.value === 12;
const pointsOf = engine.pointsOf;

const rules = {
  name: 'hearts',
  team: false,
  solveAt: 8,
  special: isQueen,
  legal: (sim, seat) => engine.legalFor(sim.hands[seat], sim.trick, sim.trickCount === 0, sim.broken),
  trump: () => null,
  observe(game, k) {
    k.broken = Boolean(game.heartsBroken);
    k.points = [...(game.handPoints || [0, 0, 0, 0])];
    // We know exactly which cards we passed, and to whom.
    const mine = game.passes && game.passes[k.seat];
    if (mine && game.passDirection && game.passDirection !== 'hold' && game.phase !== 'passing') {
      k.pinned[engine.passTarget(game, k.seat)] = mine.map((c) => ({ ...c }));
    }
  },
  simFields: (k) => ({ broken: k.broken, points: k.points.slice() }),
  cloneFields(from, to) {
    to.points = from.points.slice();
  },
  afterPlay(sim, seat, card) {
    if (card.suit === 'hearts') sim.broken = true;
  },
  afterTrick(sim, winSeat, trick) {
    let pts = 0;
    for (const t of trick) pts += pointsOf(t.card);
    sim.points[winSeat] += pts;
  },
  /** Everyone else's points minus ours (moon shots included), in moons. */
  utility(sim, seat) {
    const { added } = engine.handScores(sim.points);
    const others = added.reduce((a, b) => a + b, 0) - added[seat];
    return (others / 3 - added[seat]) / 26;
  },
  policy,
  readTrick,
};

/**
 * Where's the Queen? A player who can't follow nearly always dumps the Queen of Spades
 * if they have it, and anyone following under the Ace or King of Spades drops it there.
 */
function readTrick(c) {
  const QS = 'Q_spades';
  if (c.played.has(QS) || isQueen(c.card) || c.trickNo === 0) return [];
  if (c.card.suit !== c.led) return [{ ids: [QS], weight: 0.1 }];
  if (c.led === 'spades' && c.before.length) {
    const win = trickWinner(c.before, null);
    if (win.card.value > 12) return [{ ids: [QS], weight: 0.15 }];
  }
  return [];
}

function moonThreat(sim, seat) {
  let total = 0;
  let holder = -1;
  let holders = 0;
  for (let s = 0; s < 4; s++) {
    if (sim.points[s] > 0) {
      holders++;
      holder = s;
    }
    total += sim.points[s];
  }
  return total >= 10 && holders === 1 && holder !== seat ? holder : -1;
}

function policy(sim, seat, legal) {
  const hand = sim.hands[seat];
  const played = sim.played;
  const queenLive = !played.has('Q_spades');
  const iHaveQueen = hand.some(isQueen);
  const first = sim.trickCount === 0;
  const shooter = moonThreat(sim, seat);

  if (!sim.trick.length) return lead(sim, seat, legal, { queenLive, iHaveQueen });

  const led = sim.trick[0].card.suit;
  const win = trickWinner(sim.trick, null);
  let trickPts = 0;
  for (const t of sim.trick) trickPts += pointsOf(t.card);
  const last = sim.trick.length === 3;
  const nonQueen = (cards) => {
    const pool = cards.filter((c) => !isQueen(c));
    return pool.length ? pool : cards;
  };

  if (legal[0].suit === led) {
    // Someone is running away with every point: take one off them.
    if (shooter !== -1 && win.seat === shooter && trickPts > 0) {
      const beaters = legal.filter((c) => c.value > win.card.value);
      if (beaters.length) return lowest(beaters);
    }
    if (first) return highest(legal); // no points can fall on the first trick: shed a high club
    const under = legal.filter((c) => c.value < win.card.value);
    if (last && trickPts === 0 && !(led === 'spades' && iHaveQueen && under.some(isQueen))) {
      return highest(nonQueen(legal)); // a free trick: win it with our highest card
    }
    if (under.length) return highest(under); // duck as high as we can (drops the Queen under A/K)
    if (last) return highest(nonQueen(legal));
    // We're winning for now; someone may still go over us.
    if ((led === 'spades' && queenLive && !iHaveQueen) || led === 'hearts') return lowest(legal);
    return highest(nonQueen(legal));
  }

  // Can't follow: dump trouble.
  if (shooter !== -1) {
    if (win.seat !== shooter) {
      const pts = legal.filter((c) => pointsOf(c) > 0);
      if (pts.length) return pts.find(isQueen) || highest(pts);
    } else {
      const clean = legal.filter((c) => pointsOf(c) === 0);
      if (clean.length) return highest(clean);
    }
  }
  if (first) return highest(legal);
  const queen = legal.find(isQueen);
  if (queen) return queen;
  if (queenLive && !iHaveQueen) {
    const big = legal.filter((c) => c.suit === 'spades' && c.value > 12);
    if (big.length) return highest(big);
  }
  let best = null;
  let bestDanger = -Infinity;
  for (const c of legal) {
    let danger = c.value + higherOutstanding(c, hand, played) * -1.5;
    if (c.suit === 'hearts') danger += 5;
    const len = suitCount(hand, c.suit);
    if (len <= 2) danger += 3; // make a void
    if (c.suit === 'spades' && iHaveQueen && c.value < 12) danger -= 8; // keep the Queen's guards
    if (danger > bestDanger) {
      bestDanger = danger;
      best = c;
    }
  }
  return best;
}

function lead(sim, seat, legal, { queenLive, iHaveQueen }) {
  const hand = sim.hands[seat];
  const played = sim.played;
  let best = null;
  let bestScore = -Infinity;
  for (const c of legal) {
    const higher = higherOutstanding(c, hand, played);
    const out = outstanding(c.suit, hand, played);
    let score = Math.min(higher, 4) * 3 - c.value * 0.5;
    if (out === 0) score -= 30; // nobody else has the suit: we'd win and eat whatever they dump
    else if (higher === 0) score -= 20; // we'd win it
    if (c.suit === 'spades') {
      if (isQueen(c)) score -= 40;
      else if (queenLive && !iHaveQueen) score += c.value > 12 ? -25 : 6; // smoke out the Queen
      else if (iHaveQueen) score -= 8;
    }
    if (c.suit === 'hearts') score -= 2;
    for (let s = 0; s < 4; s++) if (s !== seat && isVoid(sim.voids, s, c.suit)) score -= 6;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

/**
 * Pass the three most dangerous cards: the Queen (unless well guarded), A/K of spades
 * without the Queen, high hearts, and whole short suits (a void lets us dump points).
 */
function choosePass(game, seat) {
  const hand = game.hands[seat];
  const spades = hand.filter((c) => c.suit === 'spades');
  const hasQueen = spades.some(isQueen);
  const lowSpades = spades.filter((c) => c.value < 12).length;
  const shortSide = ['clubs', 'diamonds']
    .map((s) => ({ s, n: suitCount(hand, s) }))
    .filter((x) => x.n > 0 && x.n <= 3)
    .sort((a, b) => a.n - b.n)[0];
  const score = (c) => {
    if (isQueen(c)) return lowSpades >= 4 ? 8 : 60;
    if (c.suit === 'spades' && c.value > 12) return hasQueen || spades.length >= 5 ? 6 : 45 + c.value - 12;
    if (c.suit === 'spades') return c.value * 0.2;
    let s = c.value - 6;
    if (c.suit === 'hearts') s += c.value >= 11 ? 14 : 2;
    if (shortSide && c.suit === shortSide.s) s += 12 - shortSide.n * 2;
    if (cardId(c) === '2_clubs') s -= 10;
    return s;
  };
  return hand.slice().sort((a, b) => score(b) - score(a)).slice(0, 3).map(cardId);
}

module.exports = { rules, choosePass };
