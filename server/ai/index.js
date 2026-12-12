'use strict';

/**
 * Card-playing AI for every game. See ./core.js for how decisions are made; each game
 * module supplies its rules, playout technique, and bidding.
 */

const core = require('./core');

const GAMES = {
  judgement: require('./games/judgement'),
  dehla: require('./games/dehla'),
  spades: require('./games/spades'),
  hearts: require('./games/hearts'),
  bridge: require('./games/bridge'),
};

function gameModule(game) {
  const mod = GAMES[game.gameType];
  if (!mod) throw new Error(`No AI for game type ${game.gameType}`);
  return mod;
}

/** The card (object) to play for `seat` (in Bridge, the dummy's seat when declaring). */
function chooseCard(game, seat, opts = {}) {
  const mod = gameModule(game);
  return core.chooseCard(game, seat, mod.rules, opts);
}

/** A bid: Judgement 6–13, Spades 0 (Nil)–13, Bridge a call such as '1S', 'P', 'X'. */
function chooseBid(game, seat, opts = {}) {
  const mod = gameModule(game);
  if (!mod.chooseBid) throw new Error(`${game.gameType} has no bidding`);
  return mod.chooseBid(game, seat, opts);
}

/** Judgement trump suit. */
function chooseTrump(game, seat, opts = {}) {
  return GAMES.judgement.chooseTrump(game, seat, opts);
}

/** Hearts: the three card ids to pass. */
function choosePass(game, seat, opts = {}) {
  return GAMES.hearts.choosePass(game, seat, opts);
}

module.exports = {
  chooseCard,
  chooseBid,
  chooseTrump,
  choosePass,
  cardId: core.cardId,
  makeRng: core.makeRng,
  core,
  GAMES,
};
