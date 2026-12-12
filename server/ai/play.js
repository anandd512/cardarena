'use strict';

/**
 * Shared playing technique for "take tricks" games (Judgement, Spades, Bridge),
 * used by every seat inside the Monte Carlo playouts. It only looks at what that
 * seat could know: its own hand, cards already played, and revealed voids.
 */

const {
  SUITS, partnerOf, lowest, highest, ofSuit, suitCount, isVoid, beats, trickWinner,
  isMaster, outstanding, higherOutstanding, bottomOfSequence,
} = require('./core');

/** The trick as `seat` sees it. */
function situation(sim, seat, legal) {
  const trick = sim.trick;
  const trump = sim.rules.trump(sim);
  const led = trick.length ? trick[0].card.suit : null;
  const win = trick.length ? trickWinner(trick, trump) : null;
  const hand = sim.hands[seat];
  return {
    hand,
    trick,
    trump,
    led,
    win,
    pos: trick.length,
    partner: partnerOf(seat),
    partnerWinning: Boolean(win && win.seat === partnerOf(seat)),
    canFollow: led ? legal.some((c) => c.suit === led) : true,
  };
}

/** Seats still to play in this trick after `seat`. */
function seatsAfter(sim, seat) {
  const out = [];
  for (let p = sim.trick.length + 1; p < 4; p++) out.push((seat + p - sim.trick.length) % 4);
  return out;
}

/** Could an opponent still to play beat `card`, as far as `seat` can tell? */
function opponentsCanBeat(sim, seat, card) {
  const s = situation(sim, seat, []);
  const { hand, trump, led } = s;
  for (const p of seatsAfter(sim, seat)) {
    if (p === partnerOf(seat)) continue;
    const voidLed = isVoid(sim.voids, p, led);
    if (card.suit === led && (!trump || card.suit !== trump)) {
      if (!voidLed && higherOutstanding(card, hand, sim.played) > 0) return true;
      if (trump && trump !== led && !isVoid(sim.voids, p, trump) && outstanding(trump, hand, sim.played) > 0
        && (voidLed || outstanding(led, hand, sim.played) <= 2)) return true;
    } else if (trump && card.suit === trump) {
      if ((voidLed || led === trump) && !isVoid(sim.voids, p, trump) && higherOutstanding(card, hand, sim.played) > 0) return true;
    }
  }
  return false;
}

/** Throw away the least useful card: keep trumps, winners and long suits; shed from
 * short suits (to make voids for ruffing). `keep(card)` adds game-specific value. */
function discard(sim, seat, legal, trump, keep) {
  const hand = sim.hands[seat];
  let best = null;
  let bestScore = Infinity;
  for (const c of legal) {
    let score = c.value;
    if (trump && c.suit === trump) score += 30;
    if (isMaster(c, hand, sim.played)) score += 20;
    const len = suitCount(hand, c.suit);
    score += len * 0.8;
    // Keep a guard for a king (K x) or queen (Q x x).
    if (c.value < 12 && len <= 3 && hand.some((h) => h.suit === c.suit && h.value >= 12 && !isMaster(h, hand, sim.played))) score += 6;
    if (keep) score += keep(c);
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

/** Lead to take tricks. */
function leadToWin(sim, seat, legal, { declaring = false } = {}) {
  const hand = sim.hands[seat];
  const trump = sim.rules.trump(sim);
  const played = sim.played;
  const opps = [(seat + 1) % 4, (seat + 3) % 4];
  const partner = partnerOf(seat);
  const nonTrump = legal.filter((c) => c.suit !== trump);
  const trumps = trump ? legal.filter((c) => c.suit === trump) : [];
  const oppsHoldTrump = trump && outstanding(trump, hand, played) > 0 && opps.some((p) => !isVoid(sim.voids, p, trump));
  const ruffable = (suit) => trump && suit !== trump && opps.some((p) => isVoid(sim.voids, p, suit) && !isVoid(sim.voids, p, trump));

  // Declarers with control draw the opponents' trumps first.
  if (declaring && trumps.length && oppsHoldTrump) {
    const top = highest(trumps);
    if (isMaster(top, hand, played)) return top;
  }
  // Give partner a ruff.
  if (trump) {
    for (const suit of SUITS) {
      if (suit === trump || !isVoid(sim.voids, partner, suit) || isVoid(sim.voids, partner, trump)) continue;
      if (opps.some((p) => isVoid(sim.voids, p, suit))) continue;
      const pool = nonTrump.filter((c) => c.suit === suit);
      if (pool.length) return lowest(pool);
    }
  }
  // Cash winners that won't be ruffed.
  const masters = nonTrump.filter((c) => isMaster(c, hand, played) && !ruffable(c.suit) && outstanding(c.suit, hand, played) > 0);
  if (masters.length) return highest(masters);
  if (nonTrump.length) {
    // Longest side suit that won't be ruffed; lead the top of a sequence (KQ, QJ) to
    // knock out their winner, else low.
    const suits = [...new Set(nonTrump.map((c) => c.suit))]
      .sort((a, b) => (ruffable(a) - ruffable(b)) || suitCount(hand, b) - suitCount(hand, a));
    const pool = nonTrump.filter((c) => c.suit === suits[0]);
    const top = highest(pool);
    if (top.value >= 11 && higherOutstanding(top, hand, played) <= 1 && pool.length >= 2) {
      const below = pool.find((c) => c.value === top.value - 1);
      if (below) return top;
    }
    return lowest(pool);
  }
  return lowest(legal);
}

/** Follow (or discard) aiming to take the trick when it's worth it. */
function followToWin(sim, seat, legal, { keep } = {}) {
  const s = situation(sim, seat, legal);
  const { hand, trump, led, win, pos } = s;
  const played = sim.played;

  if (s.canFollow) {
    const partnerSafe = s.partnerWinning && !opponentsCanBeat(sim, seat, win.card);
    if (partnerSafe) return lowest(legal);
    const beaters = legal.filter((c) => beats(c, win.card, led, trump));
    if (!beaters.length) return lowest(legal);
    const masterBeaters = beaters.filter((c) => isMaster(c, hand, played));
    if (pos === 3) return s.partnerWinning ? lowest(legal) : bottomOfSequence(lowest(beaters), hand, played, sim.trick);
    if (pos === 1) {
      // Second hand low, but cover an honour, and take a sure trick before it gets ruffed.
      if (win.card.value >= 11 && win.card.suit === led) return bottomOfSequence(lowest(beaters), hand, played, sim.trick);
      if (masterBeaters.length && trump && outstanding(led, hand, played) <= 3) return bottomOfSequence(lowest(masterBeaters), hand, played, sim.trick);
      return lowest(legal);
    }
    // Third hand high (the cheapest of equal cards), unless partner already has it won.
    if (s.partnerWinning && isMaster(win.card, hand, played)) return lowest(legal);
    if (masterBeaters.length) return bottomOfSequence(lowest(masterBeaters), hand, played, sim.trick);
    if (s.partnerWinning) return lowest(legal);
    return bottomOfSequence(highest(beaters), hand, played, sim.trick);
  }

  // Can't follow.
  if (s.partnerWinning && (pos === 3 || !opponentsCanBeat(sim, seat, win.card))) return discard(sim, seat, legal, trump, keep);
  const ruffs = trump ? legal.filter((c) => c.suit === trump && beats(c, win.card, led, trump)) : [];
  if (ruffs.length) {
    // If someone after us may over-ruff, ruff high enough to beat what they could hold.
    if (pos < 3) {
      const after = seatsAfter(sim, seat).filter((p) => p !== s.partner);
      const overruff = after.some((p) => isVoid(sim.voids, p, led) && !isVoid(sim.voids, p, trump));
      if (overruff) {
        const safe = ruffs.filter((c) => isMaster(c, hand, played));
        if (safe.length) return lowest(safe);
      }
    }
    return lowest(ruffs);
  }
  return discard(sim, seat, legal, trump, keep);
}

/** Play to lose the trick (Nil bids, avoiding bags, Hearts-style ducking). */
function playToLose(sim, seat, legal, { avoidSuit = null } = {}) {
  const s = situation(sim, seat, legal);
  const { hand, trump, led, win } = s;
  const played = sim.played;
  if (!s.trick.length) {
    // Lead the card most likely to be beaten: many higher cards still out.
    let best = null;
    let bestScore = -Infinity;
    for (const c of legal) {
      let score = higherOutstanding(c, hand, played) * 3 - c.value;
      if (c.suit === trump || c.suit === avoidSuit) score -= 20;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }
  const losers = legal.filter((c) => !beats(c, win.card, led, trump));
  if (losers.length) {
    // Duck with the highest card that still loses, keeping trumps back.
    const side = losers.filter((c) => c.suit !== trump);
    return highest(side.length ? side : losers);
  }
  // Every card wins: if we're last, win with the highest; otherwise play low and hope.
  return s.pos === 3 ? highest(legal) : lowest(legal);
}

module.exports = {
  situation,
  seatsAfter,
  opponentsCanBeat,
  discard,
  leadToWin,
  followToWin,
  playToLose,
};
