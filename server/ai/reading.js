'use strict';

/**
 * Card-reading inferences shared by the trick-taking games. Each returns a list of
 * { ids, weight }: cards the player probably doesn't hold, and how strongly to believe
 * it (the chance multiplier used when dealing them that card; lower = surer).
 * `c` is the context readPlays passes: { seat, card, before, led, played }.
 */

const { trickWinner, idsAbove, partnerOf } = require('./core');

/** Last to play, followed suit, and let the opponents keep a trick they won in the led
 * suit: they have nothing higher in that suit. */
function lastHandDidNotWin(c, trump, weight) {
  if (c.before.length !== 3 || c.card.suit !== c.led) return [];
  const win = trickWinner(c.before, trump);
  if (win.seat === partnerOf(c.seat) || win.card.suit !== c.led || c.card.value > win.card.value) return [];
  return [{ ids: idsAbove(c.led, win.card.value, c.played), weight }];
}

/** Couldn't follow, an opponent was winning in the led suit, and they discarded instead
 * of trumping: they're probably out of trumps. */
function didNotRuff(c, trump, weight) {
  if (!trump || !c.before.length || c.card.suit === c.led || c.card.suit === trump || c.led === trump) return [];
  const win = trickWinner(c.before, trump);
  if (win.seat === partnerOf(c.seat) || win.card.suit === trump) return [];
  return [{ ids: idsAbove(trump, 1, c.played), weight }];
}

/** True if every card so far followed the led suit (so trump can't have mattered). */
function allFollowed(c) {
  return c.before.every((t) => t.card.suit === c.led);
}

module.exports = { lastHandDidNotWin, didNotRuff, allFollowed };
