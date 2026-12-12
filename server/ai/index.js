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
  teendopaanch: require('./games/teendopaanch'),
  badam: require('./games/badam'),
  cabo: require('./games/cabo'),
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

/** Trump suit: Judgement (after the bidding) or Teen Do Paanch (from five cards). */
function chooseTrump(game, seat, opts = {}) {
  const mod = game.gameType === 'teendopaanch' ? GAMES.teendopaanch : GAMES.judgement;
  return mod.chooseTrump(game, seat, opts);
}

/**
 * The whole move, for games played through actions: Badam Satti ({ type: 'play' |
 * 'pass' }), Cabo ({ type: 'discard', cardIds, take } | { type: 'cabo' }) and Teen Do
 * Paanch ({ type: 'trump' | 'pull' | 'play' }).
 */
function chooseAction(game, seat, opts = {}) {
  const mod = gameModule(game);
  if (!mod.chooseAction) throw new Error(`${game.gameType} has no action AI`);
  return mod.chooseAction(game, seat, opts);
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
  chooseAction,
  cardId: core.cardId,
  makeRng: core.makeRng,
  core,
  GAMES,
};
