'use strict';

/** Dehla Pakad: capture three of the four 10s. Trump is set by the first player who
 * can't follow suit. */

const core = require('../core');
const play = require('../play');
const reading = require('../reading');

const {
  SUITS, teamOf, partnerOf, lowest, highest, suitCount, isVoid, beats, trickWinner, isMaster,
  higherOutstanding, bottomOfSequence,
} = core;

const isTen = (c) => c.value === 10;

function lowestAvoidingTens(cards) {
  const safe = cards.filter((c) => !isTen(c));
  return lowest(safe.length ? safe : cards);
}

const rules = {
  name: 'dehla',
  team: true,
  solveAt: 8,
  special: isTen,
  legal(sim, seat) {
    const hand = sim.hands[seat];
    if (!sim.trick.length) return hand;
    const led = sim.trick[0].card.suit;
    const follow = hand.filter((c) => c.suit === led);
    return follow.length ? follow : hand;
  },
  trump: (sim) => sim.trump || sim.potential,
  observe(game, k) {
    k.trump = game.trumpSuit || null;
    k.potential = game.potentialTrumpSuit || null;
    k.tens = [...(game.teamTensCaptured || [0, 0])];
  },
  simFields: (k) => ({ trump: k.trump, potential: k.potential, tens: k.tens.slice() }),
  cloneFields(from, to) {
    to.tens = from.tens.slice();
  },
  afterPlay(sim, seat, card, led) {
    // The first off-suit card sets trump; a later different off-suit in the same trick overrules it.
    if (led && !sim.trump && card.suit !== led) sim.potential = card.suit;
  },
  afterTrick(sim, winSeat, trick) {
    let tens = 0;
    for (const t of trick) if (isTen(t.card)) tens++;
    sim.tens[teamOf(winSeat)] += tens;
    if (!sim.trump && sim.potential) sim.trump = sim.potential;
    sim.potential = null;
    if (sim.tens[0] >= 3 || sim.tens[1] >= 3) sim.done = true; // three tens decides the round
  },
  /** 1 = round won, 0 = lost, 0.5 for a 2–2 draw; small margins break ties. */
  utility(sim, seat) {
    const team = teamOf(seat);
    const mine = sim.tens[team];
    const theirs = sim.tens[1 - team];
    const base = mine >= 3 ? 1 : theirs >= 3 ? 0 : 0.5;
    return base + 0.02 * (mine - theirs) + 0.002 * (sim.tricks[team] + sim.tricks[team + 2]);
  },
  policy,
  readTrick,
};

/**
 * Card reading for tens: a player last to play on a trick their partner has won
 * would drop a 10 on it, and one who could take a trick holding a 10 would.
 */
function readTrick(c) {
  const out = [];
  if (c.before.length !== 3 || !reading.allFollowed(c)) return out;
  const win = core.trickWinner(c.before, null);
  const partnerWon = win.seat === partnerOf(c.seat);
  if (partnerWon) {
    if (c.card.suit === c.led && !isTen(c.card)) out.push({ ids: [`10_${c.led}`], weight: 0.2 });
    if (c.card.suit !== c.led && !isTen(c.card)) out.push({ ids: SUITS.map((s) => `10_${s}`), weight: 0.35 });
  } else if (c.before.some((t) => isTen(t.card))) {
    out.push(...reading.lastHandDidNotWin(c, null, 0.15));
  }
  return out;
}

/** With no trump set yet, any opponent who can't follow could cut in and win. */
function partnerSafe(sim, seat, win) {
  if (!win || win.seat !== partnerOf(seat)) return false;
  if (sim.trick.length === 3) return true;
  if (!sim.trump) {
    const led = sim.trick[0].card.suit;
    for (const p of play.seatsAfter(sim, seat)) {
      if (p !== partnerOf(seat) && isVoid(sim.voids, p, led)) return false;
    }
    if (win.card.suit !== led) return false;
  }
  return !play.opponentsCanBeat(sim, seat, win.card);
}

function policy(sim, seat, legal) {
  const hand = sim.hands[seat];
  const played = sim.played;
  const trump = rules.trump(sim);

  if (!sim.trick.length) {
    const nonTrump = legal.filter((c) => c.suit !== trump);
    // A 10 that's the top card of its suit is a safe capture; cash other masters;
    // otherwise lead low from a long suit, keeping our tens back.
    const masterTen = nonTrump.find((c) => isTen(c) && isMaster(c, hand, played));
    if (masterTen) return masterTen;
    const masters = nonTrump.filter((c) => !isTen(c) && isMaster(c, hand, played));
    // Cashing an ace pulls out their 10 when it's short; prefer suits where a 10 is still out.
    if (masters.length) {
      const tenOut = (suit) => !played.has(`10_${suit}`) && !hand.some((c) => c.suit === suit && isTen(c));
      const withTen = masters.filter((c) => tenOut(c.suit));
      return highest(withTen.length ? withTen : masters);
    }
    // Don't lead away from a guarded 10 (10 x); lead low from the longest other suit.
    const pool = legal.filter((c) => !isTen(c) && c.suit !== trump
      && !(hand.some((h) => h.suit === c.suit && isTen(h)) && suitCount(hand, c.suit) <= 3));
    const fallback = legal.filter((c) => !isTen(c) && c.suit !== trump);
    const from = pool.length ? pool : fallback;
    if (from.length) {
      const longest = [...new Set(from.map((c) => c.suit))].sort((a, b) => suitCount(hand, b) - suitCount(hand, a))[0];
      return lowest(from.filter((c) => c.suit === longest));
    }
    return lowestAvoidingTens(legal);
  }

  const led = sim.trick[0].card.suit;
  const win = trickWinner(sim.trick, trump);
  const lastToPlay = sim.trick.length === 3;
  const tensOnTable = sim.trick.filter((t) => isTen(t.card)).length;
  const canFollow = legal.some((c) => c.suit === led);
  const safe = partnerSafe(sim, seat, win);

  if (canFollow) {
    const beaters = legal.filter((c) => beats(c, win.card, led, trump));
    if (win.seat === partnerOf(seat)) {
      if (safe) {
        const ten = legal.find(isTen);
        if (ten) return ten; // feed our partner a 10
        return lowest(legal);
      }
      // Partner might be beaten: protect a 10 on the table by overtaking with a master.
      if (tensOnTable) {
        const masterBeaters = beaters.filter((c) => isMaster(c, hand, played) && !isTen(c));
        if (masterBeaters.length) return lowest(masterBeaters);
      }
      return lowestAvoidingTens(legal);
    }
    if (beaters.length) {
      if (lastToPlay) {
        const winningTen = beaters.find(isTen);
        if (winningTen) return winningTen; // capture our own 10
        if (tensOnTable) return lowest(beaters);
        return lowest(beaters);
      }
      const masterBeaters = beaters.filter((c) => isMaster(c, hand, played));
      if (masterBeaters.length) {
        // A master 10 wins and banks itself.
        const ten = masterBeaters.find(isTen);
        if (ten) return ten;
        if (tensOnTable || sim.trick.length === 2 || higherOutstanding(win.card, hand, played) === 0) return bottomOfSequence(lowest(masterBeaters), hand, played, sim.trick);
      }
      if (tensOnTable) return highest(beaters.filter((c) => !isTen(c)).length ? beaters.filter((c) => !isTen(c)) : beaters);
      if (sim.trick.length === 2) {
        const nonTen = beaters.filter((c) => !isTen(c));
        if (nonTen.length) return bottomOfSequence(highest(nonTen), hand, played, sim.trick);
      }
    }
    return lowestAvoidingTens(legal);
  }

  // Out of the led suit.
  if (safe) {
    const ten = legal.find(isTen);
    if (ten) return ten;
    return play.discard(sim, seat, legal, trump, (c) => (isTen(c) ? 25 : 0));
  }
  if (!sim.trump) {
    // No trump yet: whatever we play becomes trump (overruling any earlier off-suit).
    // Make it our strongest suit, and play low from it.
    const strength = (suit) => hand.filter((c) => c.suit === suit).reduce((s, c) => s + 1 + Math.max(0, c.value - 9) * 0.5, 0);
    const suits = [...new Set(legal.map((c) => c.suit))].filter((s) => s !== led);
    const best = suits.sort((a, b) => strength(b) - strength(a))[0];
    const pool = legal.filter((c) => c.suit === best);
    return lowestAvoidingTens(pool.length ? pool : legal);
  }
  const trumps = trump ? legal.filter((c) => c.suit === trump) : [];
  const overs = trumps.filter((c) => beats(c, win.card, led, trump));
  const worthIt = tensOnTable > 0 || lastToPlay || legal.some(isTen) || hand.length <= 4;
  if (overs.length && worthIt) {
    const ten = overs.find((c) => isTen(c) && (lastToPlay || isMaster(c, hand, played)));
    if (ten) return ten;
    return lowestAvoidingTens(overs);
  }
  return play.discard(sim, seat, legal, trump, (c) => (isTen(c) ? 25 : 0));
}

module.exports = { rules };
