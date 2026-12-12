'use strict';

/**
 * AI players. The decisions themselves live in ./ai (fair-information Monte Carlo
 * playouts per game); this keeps the small interface the game server uses for AI
 * seats, for timed-out turns, and for practice-mode hints.
 */

const ai = require('./ai');

/** Judgement 6–13, Spades 0 (Nil)–13, Bridge a call such as '1S', 'P' or 'X'. */
function botBid(game, seat) {
  return ai.chooseBid(game, seat);
}

/** Card id ("Q_hearts") to play from `seat` (in Bridge, possibly the dummy). */
function botChooseCard(game, seat) {
  return ai.cardId(ai.chooseCard(game, seat));
}

/** Trump suit (Judgement, Teen Do Paanch). */
function botChooseTrump(game, seat) {
  return ai.chooseTrump(game, seat);
}

/** Hearts: the three card ids to pass. */
function botPass(game, seat) {
  return ai.choosePass(game, seat);
}

/** Badam Satti, Cabo, Teen Do Paanch: the whole move as an action object. */
function botAction(game, seat) {
  return ai.chooseAction(game, seat);
}

module.exports = { botBid, botChooseCard, botChooseTrump, botPass, botAction };
