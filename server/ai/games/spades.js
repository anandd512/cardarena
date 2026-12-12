'use strict';

/** Spades: spades are trump; bid tricks (or Nil); 10 bags cost 100. */

const core = require('../core');
const play = require('../play');
const engine = require('../../spades');

const {
  teamOf, partnerOf, lowest, highest, beats, trickWinner, isMaster, isVoid, bottomOfSequence,
} = core;

const TRUMP = 'spades';

const nilAlive = (sim, s) => sim.bids[s] === 0 && sim.tricks[s] === 0;

/** Tricks a team still needs for its (non-Nil) contract. */
function contractNeed(sim, team) {
  let contract = 0;
  let made = 0;
  for (const s of [team, team + 2]) {
    if (sim.bids[s] === 0) continue;
    contract += sim.bids[s] || 0;
    made += sim.tricks[s];
  }
  return contract - made;
}

const rules = {
  name: 'spades',
  team: true,
  solveAt: 8,
  legal: (sim, seat) => engine.legalFor(sim.hands[seat], sim.trick, sim.broken),
  trump: () => TRUMP,
  observe(game, k) {
    k.broken = Boolean(game.spadesBroken);
    k.bags = [...(game.teamBags || [0, 0])];
  },
  simFields: (k) => ({ broken: k.broken, bags: k.bags, bids: k.bids }),
  afterPlay(sim, seat, card) {
    if (card.suit === TRUMP) sim.broken = true;
  },
  afterTrick() {},
  /** Our hand score minus theirs, in hundreds (Nil, sets and bag penalties included). */
  utility(sim, seat) {
    const t = teamOf(seat);
    const ours = engine.scoreTeam(sim.bids, sim.tricks, t, sim.bags[t]).points;
    const theirs = engine.scoreTeam(sim.bids, sim.tricks, 1 - t, sim.bags[1 - t]).points;
    return (ours - theirs) / 100;
  },
  policy,
  /** Soft beliefs from the bids: big bidders hold high cards and spades; Nil bidders don't. */
  weight(k, s, card) {
    const bid = k.bids[s];
    if (typeof bid !== 'number') return 1;
    const strong = card.value >= 12 || (card.suit === TRUMP && card.value >= 10);
    if (bid === 0) return strong ? 0.3 : 1.1;
    if (strong) return 1 + Math.max(-0.4, (bid - 3) * 0.15);
    return 1;
  },
};

function policy(sim, seat, legal) {
  if (nilAlive(sim, seat)) return play.playToLose(sim, seat, legal, { avoidSuit: TRUMP });
  const partner = partnerOf(seat);
  if (nilAlive(sim, partner)) return cover(sim, seat, legal);
  const opps = [(seat + 1) % 4, (seat + 3) % 4].filter((s) => nilAlive(sim, s));
  if (opps.length) {
    const card = bustNil(sim, seat, legal, opps[0]);
    if (card) return card;
  }
  const team = teamOf(seat);
  const need = contractNeed(sim, team);
  const oppNeed = contractNeed(sim, 1 - team);
  const left = sim.hands[seat].length + (sim.trick.length ? 1 : 0);
  const fight = need > 0 || (oppNeed > 0 && oppNeed <= left);
  if (!fight) return play.playToLose(sim, seat, legal, { avoidSuit: TRUMP }); // dodge bags
  if (!sim.trick.length) return play.leadToWin(sim, seat, legal, { declaring: need >= 3 });
  return play.followToWin(sim, seat, legal);
}

/** Partner bid Nil: take the tricks they're in danger of winning. */
function cover(sim, seat, legal) {
  const hand = sim.hands[seat];
  const partner = partnerOf(seat);
  if (!sim.trick.length) {
    // Lead winners (or high cards) so partner can play under them.
    const masters = legal.filter((c) => isMaster(c, hand, sim.played) && c.suit !== TRUMP);
    if (masters.length) return highest(masters);
    const side = legal.filter((c) => c.suit !== TRUMP);
    return highest(side.length ? side : legal);
  }
  const led = sim.trick[0].card.suit;
  const win = trickWinner(sim.trick, TRUMP);
  const partnerPlayed = sim.trick.some((t) => t.seat === partner);
  if (partnerPlayed) {
    if (win.seat === partner) {
      const beaters = legal.filter((c) => beats(c, win.card, led, TRUMP));
      if (beaters.length) return bottomOfSequence(lowest(beaters), hand, sim.played, sim.trick);
    }
    return legal.some((c) => c.suit === led) ? lowest(legal) : play.discard(sim, seat, legal, TRUMP);
  }
  // Partner plays after us: go high so they can duck.
  const beaters = legal.filter((c) => beats(c, win.card, led, TRUMP));
  if (beaters.length) return highest(beaters);
  return highest(legal);
}

/** An opponent bid Nil: try to force a trick on them. */
function bustNil(sim, seat, legal, nilSeat) {
  if (!sim.trick.length) {
    // Lead low in a suit they still hold, so they can't slip under it.
    const pool = legal.filter((c) => c.suit !== TRUMP && !isVoid(sim.voids, nilSeat, c.suit));
    return pool.length ? lowest(pool) : null;
  }
  const led = sim.trick[0].card.suit;
  const win = trickWinner(sim.trick, TRUMP);
  const nilPlayed = sim.trick.some((t) => t.seat === nilSeat);
  if (nilPlayed && win.seat === nilSeat) {
    // They're winning: don't take it off them.
    const losers = legal.filter((c) => !beats(c, win.card, led, TRUMP));
    if (losers.length) {
      const side = losers.filter((c) => c.suit !== TRUMP);
      return highest(side.length ? side : losers);
    }
    return null;
  }
  if (!nilPlayed && legal.some((c) => c.suit === led)) return lowest(legal); // keep the bar low for them
  return null;
}

// ─── Bidding ─────────────────────────────────────────────────────────────────
/** Expected hand score for a team contract, with each bag priced at its long-run cost. */
function contractValue(bid, taken, bags) {
  if (taken < bid) return -10 * bid;
  const over = taken - bid;
  const bagCost = bags >= 7 ? 12 : bags >= 4 ? 7 : 4;
  return 10 * bid + over - over * bagCost;
}

/**
 * Bid what we expect to take, judged by playing sampled deals out. Bid Nil when the
 * playouts say we'd usually take no tricks with partner covering. The last bidder of
 * a team sizes the team's contract to what the two hands should make together.
 */
function chooseBid(game, seat, opts = {}) {
  const k = core.observe(game, seat, rules);
  const rng = opts.rng || core.makeRng(opts.seed);
  const samples = opts.bidSamples ?? 40;
  const partner = partnerOf(seat);
  const partnerBid = k.bids[partner];
  const team = teamOf(seat);
  const leader = (k.dealerSeat + 1) % 4;
  const guess = (s) => (k.bids[s] === null || k.bids[s] === undefined ? 3 : k.bids[s]);

  const mine = [];
  const ours = [];
  let nilMade = 0;
  for (let n = 0; n < samples; n++) {
    const hidden = core.sampleHidden(k, rules, rng);
    const bids = [0, 1, 2, 3].map(guess);
    bids[seat] = 4;
    const sim = core.makeSim(k, rules, hidden, { broken: false, bags: k.bags, bids });
    sim.turn = leader;
    core.rollout(sim);
    mine.push(sim.tricks[seat]);
    ours.push(sim.tricks[seat] + sim.tricks[partner]);

    if (partnerBid !== 0) {
      const nilBids = bids.slice();
      nilBids[seat] = 0;
      if (nilBids[partner] === 0) nilBids[partner] = 3;
      const nilSim = core.makeSim(k, rules, hidden, { broken: false, bags: k.bags, bids: nilBids });
      nilSim.turn = leader;
      core.rollout(nilSim);
      if (nilSim.tricks[seat] === 0) nilMade++;
    }
  }

  const bags = k.bags[team];
  const evFor = (b) => {
    let total = 0;
    for (let i = 0; i < samples; i++) {
      total += typeof partnerBid === 'number' && partnerBid > 0
        ? contractValue(b + partnerBid, ours[i], bags)
        : contractValue(b, mine[i], bags);
    }
    return total / samples;
  };
  let best = 1;
  let bestEv = -Infinity;
  for (let b = 1; b <= 13; b++) {
    const ev = evFor(b);
    if (ev > bestEv) {
      bestEv = ev;
      best = b;
    }
  }

  if (partnerBid !== 0) {
    const pNil = nilMade / samples;
    const myExpected = mine.reduce((a, b) => a + b, 0) / samples;
    // Nil swaps our share of the contract for ±100.
    const nilEv = 200 * pNil - 100;
    const ownEv = 10 * Math.min(best, myExpected);
    if (pNil >= 0.6 && nilEv > ownEv + 15) return 0;
  }
  return Math.max(1, Math.min(13, best));
}

module.exports = { rules, chooseBid, contractNeed };
