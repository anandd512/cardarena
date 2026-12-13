'use strict';

/**
 * Badam Satti engine (sevens).
 *
 * 2–6 players share the whole deck (some may hold one card more). The player with the
 * 7 of Hearts starts by playing it. After that, on your turn you play one card that
 * fits the layout:
 *   - any 7, which opens that suit's row, or
 *   - the next card up (8, 9 … K) or down (6, 5 … A) from a suit's row.
 * If you can play, you must; if you can't, you pass.
 *
 * The first player out of cards wins the deal. Everyone else scores the cards left in
 * their hand (A = 1, 2–10 at face value, J = 11, Q = 12, K = 13). After the agreed
 * number of deals, the lowest total wins.
 */

const { createDeck, shuffle } = require('./deck');

const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
const ORD = { A: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13 };
const PLAYER_COUNTS = [2, 3, 4, 5, 6];
const DEFAULT_PLAYERS = 4;
const ROUND_OPTIONS = [3, 5, 7];
const DEFAULT_ROUNDS = 5;
const START = '7_hearts';

const GAME_PHASES = {
  WAITING: 'waiting',
  PLAYING: 'playing',
  ROUND_END: 'round_end',
  GAME_OVER: 'game_over',
};
const ACTION_PHASES = [GAME_PHASES.PLAYING];

const id = (c) => `${c.rank}_${c.suit}`;
const ord = (c) => ORD[c.rank];
/** Penalty for a card left in hand. */
const penaltyOf = (c) => ORD[c.rank];

function clampPlayers(value) {
  const n = Number(value);
  return PLAYER_COUNTS.includes(n) ? n : DEFAULT_PLAYERS;
}

function clampRounds(value) {
  const n = Number(value);
  return ROUND_OPTIONS.includes(n) ? n : DEFAULT_ROUNDS;
}

function emptyLayout() {
  return Object.fromEntries(SUITS.map((s) => [s, null]));
}

function createGame(roomId, options = {}) {
  const n = clampPlayers(options.playerCount);
  return {
    roomId,
    gameType: 'badam',
    phase: GAME_PHASES.WAITING,
    players: new Array(n).fill(null),
    hands: Array.from({ length: n }, () => []),
    layout: emptyLayout(), // suit → { lo, hi } once its 7 is down
    history: [], // this deal's moves, in order: { seat, type: 'play', card } | { seat, type: 'pass' }
    scores: new Array(n).fill(0),
    currentSeat: null,
    dealerSeat: n - 1,
    roundNumber: 0,
    totalRounds: clampRounds(options.totalRounds),
    lastRoundSummary: null,
    roundSummaries: [],
    turnDeadlineTs: null,
    turnDurationMs: 30000,
    log: [],
  };
}

function sortHand(hand) {
  hand.sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || ord(a) - ord(b));
}

function name(game, seat) {
  const p = game.players[seat];
  return p ? p.name : `Player ${seat + 1}`;
}

function dealRound(game) {
  const n = game.players.length;
  game.roundNumber++;
  game.dealerSeat = (game.dealerSeat + 1) % n;
  game.layout = emptyLayout();
  game.history = [];
  game.lastRoundSummary = null;
  game.hands = Array.from({ length: n }, () => []);
  const deck = shuffle(createDeck());
  deck.forEach((card, i) => game.hands[(game.dealerSeat + 1 + i) % n].push(card));
  for (const h of game.hands) sortHand(h);
  game.currentSeat = game.hands.findIndex((h) => h.some((c) => id(c) === START));
  game.phase = GAME_PHASES.PLAYING;
  _log(game, `Deal ${game.roundNumber}. ${name(game, game.currentSeat)} has the 7 of Hearts and starts.`);
}

/** Can `card` go on the layout now? */
function fits(card, layout) {
  if (card.rank === '7') return true;
  const row = layout[card.suit];
  if (!row) return false;
  const v = ord(card);
  return v === row.lo - 1 || v === row.hi + 1;
}

/** The cards in `hand` that can be played; the first move of a deal must be the 7♥. */
function legalFor(hand, layout, firstMove) {
  if (firstMove) return hand.filter((c) => id(c) === START);
  return hand.filter((c) => fits(c, layout));
}

const isFirstMove = (game) => !game.history.some((m) => m.type === 'play');

function getLegalCards(game, seat) {
  return legalFor(game.hands[seat], game.layout, isFirstMove(game));
}

function place(layout, card) {
  const v = ord(card);
  const row = layout[card.suit];
  if (!row) layout[card.suit] = { lo: v, hi: v };
  else if (v < row.lo) row.lo = v;
  else row.hi = v;
}

function playCard(game, seat, cardId) {
  if (game.phase !== GAME_PHASES.PLAYING) return { error: 'Not in playing phase' };
  if (seat !== game.currentSeat) return { error: 'Not your turn' };
  const hand = game.hands[seat];
  const idx = hand.findIndex((c) => id(c) === cardId);
  if (idx === -1) return { error: 'Card not in hand' };
  if (!getLegalCards(game, seat).some((c) => id(c) === cardId)) {
    if (isFirstMove(game)) return { error: 'The 7 of Hearts starts the deal.' };
    return { error: 'That card doesn\'t fit: play a 7, or the next card up or down from a row.' };
  }
  const [card] = hand.splice(idx, 1);
  place(game.layout, card);
  game.history.push({ seat, type: 'play', card: { ...card } });
  if (!hand.length) return scoreRound(game, seat);
  game.currentSeat = (seat + 1) % game.players.length;
  return { ok: true };
}

function pass(game, seat) {
  if (game.phase !== GAME_PHASES.PLAYING) return { error: 'Not in playing phase' };
  if (seat !== game.currentSeat) return { error: 'Not your turn' };
  if (getLegalCards(game, seat).length) return { error: 'You have a card you can play, so you can\'t pass.' };
  game.history.push({ seat, type: 'pass' });
  game.currentSeat = (seat + 1) % game.players.length;
  return { ok: true };
}

function scoreRound(game, winner) {
  const n = game.players.length;
  const penalties = game.hands.map((h) => h.reduce((sum, c) => sum + penaltyOf(c), 0));
  for (let s = 0; s < n; s++) game.scores[s] += penalties[s];
  game.lastRoundSummary = {
    roundNumber: game.roundNumber,
    winner,
    penalties,
    cardsLeft: game.hands.map((h) => h.length),
    hands: game.hands.map((h) => h.map((c) => ({ ...c }))),
    scores: [...game.scores],
  };
  game.roundSummaries.push(game.lastRoundSummary);
  game.phase = GAME_PHASES.ROUND_END;
  game.currentSeat = null;
  _log(game, `${name(game, winner)} is out of cards and wins deal ${game.roundNumber}.`);
  if (game.roundNumber < game.totalRounds) return { ok: true, roundEnd: true, gameOver: false, scores: [...game.scores] };
  const best = Math.min(...game.scores);
  const winningSeats = game.scores.map((s, i) => (s === best ? i : null)).filter((s) => s !== null);
  game.phase = GAME_PHASES.GAME_OVER;
  return { ok: true, roundEnd: true, gameOver: true, winningTeam: null, winningSeats, scores: [...game.scores] };
}

/** { type: 'play', cardId } or { type: 'pass' }. */
function applyAction(game, seat, action = {}) {
  if (action.type === 'play') return playCard(game, seat, action.cardId);
  if (action.type === 'pass') return pass(game, seat);
  return { error: 'Unknown move' };
}

function getPublicState(game, viewerSeat) {
  const seated = viewerSeat !== null && viewerSeat !== undefined;
  const over = game.phase === GAME_PHASES.ROUND_END || game.phase === GAME_PHASES.GAME_OVER;
  const myTurn = seated && game.phase === GAME_PHASES.PLAYING && game.currentSeat === viewerSeat;
  const legal = myTurn ? getLegalCards(game, viewerSeat) : [];
  return {
    roomId: game.roomId,
    gameType: game.gameType,
    phase: game.phase,
    players: game.players,
    playerCount: game.players.length,
    hands: game.hands.map((hand, s) => (over || (seated ? s === viewerSeat : s === 0) ? hand : hand.map(() => ({ hidden: true })))),
    handCounts: game.hands.map((h) => h.length),
    layout: game.layout,
    history: game.history.slice(-24),
    moveCount: game.history.length, // the history above is only the latest moves
    lastMove: game.history[game.history.length - 1] || null,
    scores: game.scores,
    currentSeat: game.currentSeat,
    actorSeat: game.currentSeat,
    dealerSeat: game.dealerSeat,
    roundNumber: game.roundNumber,
    totalRounds: game.totalRounds,
    lastRoundSummary: game.lastRoundSummary,
    turnDeadlineTs: game.turnDeadlineTs,
    turnDurationMs: game.turnDurationMs,
    legalCards: legal.map(id),
    canPass: myTurn && legal.length === 0,
    log: game.log.slice(-20),
  };
}

function _log(game, msg) {
  game.log.push({ time: Date.now(), msg });
  if (game.log.length > 200) game.log.shift();
}

module.exports = {
  GAME_PHASES,
  ACTION_PHASES,
  PLAYER_COUNTS,
  ROUND_OPTIONS,
  SCORE_ORDER: 'low',
  SUITS,
  ORD,
  START,
  createGame,
  dealRound,
  fits,
  legalFor,
  getLegalCards,
  place,
  penaltyOf,
  playCard,
  pass,
  applyAction,
  getPublicState,
};
