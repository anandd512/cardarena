'use strict';

/** Judgement: bid 6–13, the higher team calls trump and must reach its higher bid. */

const core = require('../core');
const play = require('../play');
const reading = require('../reading');

const { SUITS, teamOf, suitCount } = core;

function legalFollow(hand, trick) {
  if (!trick.length) return hand;
  const led = trick[0].card.suit;
  const follow = hand.filter((c) => c.suit === led);
  return follow.length ? follow : hand;
}

const teamTricks = (sim, team) => sim.tricks[team] + sim.tricks[team + 2];

const rules = {
  name: 'judgement',
  team: true,
  solveAt: 8,
  legal: (sim, seat) => legalFollow(sim.hands[seat], sim.trick),
  trump: (sim) => sim.trumpSuit,
  observe(game, k) {
    k.trumpSuit = game.trumpSuit || null;
    k.contractTeam = game.contractTeam ?? null;
    k.contractTarget = game.contractTarget ?? null;
    k.defenderTarget = game.defenderTarget ?? null;
    k.trumpChooserSeat = game.trumpChooserSeat ?? null;
  },
  simFields: (k) => ({
    trumpSuit: k.trumpSuit,
    contractTeam: k.contractTeam,
    contractTarget: k.contractTarget,
    defenderTarget: k.defenderTarget,
  }),
  afterTrick(sim) {
    const c = sim.contractTeam;
    if (c === null || c === undefined) return;
    if (teamTricks(sim, c) >= sim.contractTarget || teamTricks(sim, 1 - c) >= sim.defenderTarget) sim.done = true;
  },
  /** 1 = round won, 0 = lost, plus a small margin for extra tricks. */
  utility(sim, seat) {
    const team = teamOf(seat);
    const c = sim.contractTeam;
    if (c === null || c === undefined) return teamTricks(sim, team);
    const winner = teamTricks(sim, c) >= sim.contractTarget ? c : 1 - c;
    return (winner === team ? 1 : 0) + 0.01 * teamTricks(sim, team);
  },
  policy(sim, seat, legal) {
    if (!sim.trick.length) return play.leadToWin(sim, seat, legal, { declaring: teamOf(seat) === sim.contractTeam });
    return play.followToWin(sim, seat, legal);
  },
  /** Every trick counts in Judgement, so a player who could cheaply win or trump an
   * opponent's trick and didn't, probably couldn't. */
  readTrick(c) {
    const trump = c.k.trumpSuit;
    return [...reading.lastHandDidNotWin(c, trump, 0.15), ...reading.didNotRuff(c, trump, 0.4)];
  },
  /** Soft beliefs: big bidders likely hold high cards; the trump caller holds trumps. */
  weight(k, s, card) {
    let w = 1;
    const bid = k.bids[s];
    if (typeof bid === 'number' && card.value >= 12) w *= 1 + (bid - 6) * 0.12;
    if (k.trumpSuit && card.suit === k.trumpSuit && s === k.trumpChooserSeat) w *= 2;
    return w;
  },
};

/** Average tricks this seat's team takes per trump suit if this seat calls trump and leads. */
function estimateTricksBySuit(k, rng, samples) {
  const totals = Object.fromEntries(SUITS.map((s) => [s, 0]));
  const team = teamOf(k.seat);
  for (let n = 0; n < samples; n++) {
    const hidden = core.sampleHidden(k, rules, rng);
    for (const suit of SUITS) {
      const sim = core.makeSim(k, rules, hidden, { trumpSuit: suit, contractTeam: team, contractTarget: 99, defenderTarget: 99 });
      core.rollout(sim);
      totals[suit] += teamTricks(sim, team);
    }
  }
  return Object.fromEntries(SUITS.map((s) => [s, totals[s] / samples]));
}

/**
 * Bid (6–13). The team with the higher total calls trump, then must take as many
 * tricks as its higher bid; the other team needs the rest. So: bid what we expect to
 * make, support a strong partner without raising the target, and don't chase a bid we
 * can't make (defending a big bid is easy).
 */
function chooseBid(game, seat, opts = {}) {
  const k = core.observe(game, seat, rules);
  const rng = opts.rng || core.makeRng(opts.seed);
  const bySuit = estimateTricksBySuit(k, rng, opts.bidSamples ?? 32);
  let expected = Math.max(...Object.values(bySuit));

  const partner = (seat + 2) % 4;
  const partnerBid = k.bids[partner];
  if (typeof partnerBid === 'number') expected += Math.max(0, partnerBid - 7) * 0.5; // partner showed strength

  let bid = Math.max(6, Math.min(13, Math.floor(expected - 0.3)));
  if (typeof partnerBid === 'number' && partnerBid >= bid) {
    // Add to the team total without raising the target (target = higher of the two bids).
    bid = Math.max(6, Math.min(partnerBid, Math.round(expected)));
  }

  const opp = [(seat + 1) % 4, (seat + 3) % 4].map((s) => k.bids[s]);
  if (opp.every((b) => typeof b === 'number') && typeof partnerBid === 'number') {
    return lastBid(k, rng, opts.lastBidSamples ?? 40);
  }
  return Math.max(6, Math.min(13, bid));
}

/** Rough trump choice for a hand we can only imagine: long suits with high cards. */
function likelyTrump(hand) {
  let best = SUITS[0];
  let bestScore = -1;
  for (const suit of SUITS) {
    let score = 0;
    for (const c of hand) if (c.suit === suit) score += 1 + (c.value >= 11 ? 0.5 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = suit;
    }
  }
  return best;
}

/**
 * Last to bid, every other bid known: play out each real option and take the one
 * that wins the round most often. The options are: let the opponents have it and
 * defend; win it and let partner (the higher bidder) call trump; win it and call trump
 * ourselves (bidding level with partner hands us the call, since ties go to the later
 * bidder). Winning the bid is worth a lot (the side that calls trump usually wins), so
 * this is often worth a stretch.
 */
function lastBid(k, rng, samples) {
  const seat = k.seat;
  const team = teamOf(seat);
  const partner = (seat + 2) % 4;
  const partnerBid = k.bids[partner];
  const [first, third] = [(k.dealerSeat + 1) % 4, (k.dealerSeat + 3) % 4];
  const oppSeats = [(seat + 1) % 4, (seat + 3) % 4];
  const oppSum = k.bids[oppSeats[0]] + k.bids[oppSeats[1]];
  const firstBidderTeam = teamOf(first);
  const needed = Math.max(6, oppSum - partnerBid + (firstBidderTeam === team ? 0 : 1));

  const options = [];
  if (needed > 6) options.push({ bid: 6, wins: false });
  if (needed <= 13) {
    if (needed < partnerBid) options.push({ bid: needed, wins: true, caller: partner, target: partnerBid });
    if (needed <= partnerBid) options.push({ bid: partnerBid, wins: true, caller: seat, target: partnerBid });
    const above = Math.max(needed, partnerBid + 1);
    if (above <= 13) options.push({ bid: above, wins: true, caller: seat, target: above });
  }
  if (options.length === 1) return options[0].bid;

  // Their caller: the higher bidder, ties to the later bidder.
  const oppBids = oppSeats.map((s) => k.bids[s]);
  const oppTarget = Math.max(...oppBids);
  const oppCaller = oppBids[0] === oppBids[1] ? (oppSeats.includes(third) ? third : oppSeats[1]) : oppSeats[oppBids[0] > oppBids[1] ? 0 : 1];

  const sums = options.map((o) => (o.wins && o.caller === seat ? Object.fromEntries(SUITS.map((s) => [s, 0])) : 0));
  for (let n = 0; n < samples; n++) {
    const hidden = core.sampleHidden(k, rules, rng);
    const playOut = (trumpSuit, contractTeam, target, caller) => {
      const sim = core.makeSim(k, rules, hidden, { trumpSuit, contractTeam, contractTarget: target, defenderTarget: 14 - target });
      sim.turn = caller;
      core.rollout(sim);
      return rules.utility(sim, seat);
    };
    options.forEach((o, i) => {
      if (!o.wins) sums[i] += playOut(likelyTrump(hidden[oppCaller]), 1 - team, oppTarget, oppCaller);
      else if (o.caller === partner) sums[i] += playOut(likelyTrump(hidden[partner]), team, o.target, partner);
      else for (const suit of SUITS) sums[i][suit] += playOut(suit, team, o.target, seat);
    });
  }
  const value = (i) => (typeof sums[i] === 'number' ? sums[i] : Math.max(...Object.values(sums[i]))) / samples;
  let best = 0;
  for (let i = 1; i < options.length; i++) if (value(i) > value(best) + 1e-9) best = i;
  return options[best].bid;
}

/** Calls the trump suit that wins the round most often in playouts. */
function chooseTrump(game, seat, opts = {}) {
  const k = core.observe(game, seat, rules);
  const rng = opts.rng || core.makeRng(opts.seed);
  const team = teamOf(seat);
  const target = Math.max(k.bids[seat] || 6, k.bids[(seat + 2) % 4] || 6);
  const samples = opts.trumpSamples ?? 48;
  const scores = Object.fromEntries(SUITS.map((s) => [s, 0]));
  for (let n = 0; n < samples; n++) {
    const hidden = core.sampleHidden(k, rules, rng);
    for (const suit of SUITS) {
      const sim = core.makeSim(k, rules, hidden, { trumpSuit: suit, contractTeam: team, contractTarget: target, defenderTarget: 14 - target });
      core.rollout(sim);
      scores[suit] += rules.utility(sim, seat);
    }
  }
  return SUITS.slice().sort((a, b) => scores[b] - scores[a] || suitCount(k.hand, b) - suitCount(k.hand, a))[0];
}

module.exports = { rules, chooseBid, chooseTrump, legalFollow };
