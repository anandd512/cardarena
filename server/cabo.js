'use strict';

/**
 * Cabo engine (the Yaniv family of games).
 *
 * 2–6 players, a 52-card deck plus two jokers, five cards each. Cards count A = 1,
 * 2–10 face value, J/Q/K = 10, jokers 0. On your turn either:
 *   - call "Cabo!" if your hand totals 9 or less: everyone shows their hand, or
 *   - discard, then draw. You may discard one card, a set (two or more of a rank), or a
 *     run (three or more in a row in one suit; A is low). Jokers are wild in sets and
 *     runs. Then draw one card: the top of the deck, or one of the cards the previous
 *     player just discarded (any card of a set, an end card of a run).
 *
 * When someone calls: if every other hand is higher, the caller scores 0 and everyone
 * else scores their hand. If anyone ties or beats the caller, the caller scores their
 * hand plus 30, the lowest other hand(s) score 0, and the rest score their hands.
 * The game ends when someone reaches the target score; the lowest total wins.
 */

const { createDeck, shuffle } = require('./deck');

const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
const ORD = { A: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13 };
const PLAYER_COUNTS = [2, 3, 4, 5, 6];
const DEFAULT_PLAYERS = 4;
const TARGET_OPTIONS = [50, 100, 200];
const DEFAULT_TARGET = 100;
const HAND_SIZE = 5;
const CALL_LIMIT = 9; // call Cabo with 9 or less
const PENALTY = 30;
const MAX_ROUNDS = 60;

const GAME_PHASES = {
  WAITING: 'waiting',
  PLAYING: 'playing',
  ROUND_END: 'round_end',
  GAME_OVER: 'game_over',
};
const ACTION_PHASES = [GAME_PHASES.PLAYING];

const id = (c) => `${c.rank}_${c.suit}`;
const isJoker = (c) => c.rank === 'JK';
/** What a card counts in your hand. */
const pointsOf = (c) => (isJoker(c) ? 0 : Math.min(10, ORD[c.rank]));
const handTotal = (hand) => hand.reduce((sum, c) => sum + pointsOf(c), 0);

const JOKERS = [{ rank: 'JK', suit: 'red', value: 0 }, { rank: 'JK', suit: 'black', value: 0 }];
const DECK = [...createDeck(), ...JOKERS];

function clamp(value, options, fallback) {
  const n = Number(value);
  return options.includes(n) ? n : fallback;
}

function createGame(roomId, options = {}) {
  const n = clamp(options.playerCount, PLAYER_COUNTS, DEFAULT_PLAYERS);
  return {
    roomId,
    gameType: 'cabo',
    phase: GAME_PHASES.WAITING,
    players: new Array(n).fill(null),
    hands: Array.from({ length: n }, () => []),
    deck: [],
    discard: null, // the last discard, which the next player may draw from: { cards, kind, by }
    buried: [], // older discards, shuffled back in when the deck runs out
    knownHeld: Array.from({ length: n }, () => []), // cards everyone saw a player take from the pile
    turns: new Array(n).fill(0),
    lastMove: null,
    scores: new Array(n).fill(0),
    targetScore: clamp(options.targetScore, TARGET_OPTIONS, DEFAULT_TARGET),
    currentSeat: null,
    dealerSeat: n - 1,
    roundNumber: 0,
    lastRoundSummary: null,
    roundSummaries: [],
    turnDeadlineTs: null,
    turnDurationMs: 30000,
    log: [],
  };
}

function sortHand(hand) {
  hand.sort((a, b) => (isJoker(a) ? -1 : 0) - (isJoker(b) ? -1 : 0) || ORD[a.rank] - ORD[b.rank] || SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit));
}

function name(game, seat) {
  const p = game.players[seat];
  return p ? p.name : `Player ${seat + 1}`;
}

function dealRound(game) {
  const n = game.players.length;
  game.roundNumber++;
  game.dealerSeat = (game.dealerSeat + 1) % n;
  game.lastRoundSummary = null;
  game.lastMove = null;
  game.knownHeld = Array.from({ length: n }, () => []);
  game.turns = new Array(n).fill(0);
  const deck = shuffle(DECK.map((c) => ({ ...c })));
  game.hands = Array.from({ length: n }, () => []);
  for (let i = 0; i < HAND_SIZE * n; i++) game.hands[(game.dealerSeat + 1 + i) % n].push(deck.pop());
  for (const h of game.hands) sortHand(h);
  game.discard = { cards: [deck.pop()], kind: 'single', by: null };
  game.buried = [];
  game.deck = deck;
  game.currentSeat = (game.dealerSeat + 1) % n;
  game.phase = GAME_PHASES.PLAYING;
  _log(game, `Deal ${game.roundNumber}. ${name(game, game.currentSeat)} goes first.`);
}

/**
 * What a group of cards makes as a discard, or null if it isn't allowed:
 * { kind: 'single' | 'set' | 'run', cards } with a run's cards in order (jokers placed).
 */
function comboOf(cards) {
  if (!cards.length) return null;
  if (cards.length === 1) return { kind: 'single', cards: cards.slice() };
  const naturals = cards.filter((c) => !isJoker(c));
  const jokers = cards.filter(isJoker);
  // A set: every natural card the same rank (jokers stand in for more of it).
  if (naturals.every((c) => c.rank === (naturals[0] || {}).rank)) {
    return { kind: 'set', cards: [...naturals, ...jokers] };
  }
  // A run: three or more in a row, one suit, jokers fill the gaps or extend it.
  if (cards.length < 3 || !naturals.every((c) => c.suit === naturals[0].suit)) return null;
  const sorted = naturals.slice().sort((a, b) => ORD[a.rank] - ORD[b.rank]);
  for (let i = 1; i < sorted.length; i++) if (ORD[sorted[i].rank] === ORD[sorted[i - 1].rank]) return null;
  const lo = ORD[sorted[0].rank];
  const hi = ORD[sorted[sorted.length - 1].rank];
  const gaps = hi - lo + 1 - sorted.length;
  if (gaps > jokers.length || cards.length > 13) return null;
  const ordered = [];
  const spare = jokers.slice();
  let next = 0;
  for (let v = lo; v <= hi; v++) {
    if (ORD[sorted[next].rank] === v) ordered.push(sorted[next++]);
    else ordered.push(spare.shift());
  }
  // Leftover jokers extend the run upward, or downward past the King.
  while (spare.length) {
    if (lo + ordered.length - 1 < 13) ordered.push(spare.shift());
    else ordered.unshift(spare.shift());
  }
  return { kind: 'run', cards: ordered };
}

/** Which cards of the last discard may be drawn: any of a set, an end of a run. */
function takeable(discard) {
  if (!discard || !discard.cards.length) return [];
  if (discard.kind === 'run') return [discard.cards[0], discard.cards[discard.cards.length - 1]];
  return discard.cards.slice();
}

/** Discard `cardIds` and draw from `take` ('deck' or a card id from the last discard). */
function discardAndDraw(game, seat, cardIds, take) {
  if (game.phase !== GAME_PHASES.PLAYING) return { error: 'Not in playing phase' };
  if (seat !== game.currentSeat) return { error: 'Not your turn' };
  const hand = game.hands[seat];
  if (!Array.isArray(cardIds) || !cardIds.length || new Set(cardIds).size !== cardIds.length) return { error: 'Pick the cards to discard' };
  const cards = cardIds.map((cid) => hand.find((c) => id(c) === cid));
  if (cards.some((c) => !c)) return { error: 'You can only discard cards from your hand' };
  const combo = comboOf(cards);
  if (!combo) return { error: 'Discard one card, a set of the same rank, or a run of three or more in one suit.' };
  if (cards.length === hand.length) return { error: 'Keep at least one card in your hand.' };

  let drawn;
  if (take === 'deck') {
    if (!game.deck.length) {
      game.deck = shuffle(game.buried);
      game.buried = [];
    }
    if (!game.deck.length) return { error: 'The deck is empty: take a card from the discards.' };
  } else if (!takeable(game.discard).some((c) => id(c) === take)) {
    return { error: 'You can take the top of the deck, or a card the last player discarded (an end of a run).' };
  }

  for (const c of cards) hand.splice(hand.indexOf(c), 1);
  game.knownHeld[seat] = game.knownHeld[seat].filter((cid) => !cardIds.includes(cid));
  if (take === 'deck') {
    drawn = game.deck.pop();
  } else {
    drawn = game.discard.cards.find((c) => id(c) === take);
    game.knownHeld[seat].push(take);
  }
  const rest = game.discard.cards.filter((c) => c !== drawn);
  game.buried.push(...rest);
  hand.push(drawn);
  sortHand(hand);
  game.discard = { cards: combo.cards, kind: combo.kind, by: seat };
  game.turns[seat]++;
  game.lastMove = { seat, type: 'discard', discarded: combo.cards.map((c) => ({ ...c })), kind: combo.kind, took: take === 'deck' ? 'deck' : { ...drawn }, drawnId: id(drawn) };
  game.currentSeat = (seat + 1) % game.players.length;
  return { ok: true };
}

/** Call Cabo: everyone shows their hand and the deal is scored. */
function callCabo(game, seat) {
  if (game.phase !== GAME_PHASES.PLAYING) return { error: 'Not in playing phase' };
  if (seat !== game.currentSeat) return { error: 'Not your turn' };
  const total = handTotal(game.hands[seat]);
  if (total > CALL_LIMIT) return { error: `You can call Cabo with ${CALL_LIMIT} or less. Your hand is ${total}.` };
  return scoreRound(game, seat);
}

/** Points each player adds when `caller` calls with these hand totals. */
function scoreCall(totals, caller) {
  const mine = totals[caller];
  const others = totals.map((t, s) => (s === caller ? Infinity : t));
  const success = others.every((t) => t > mine);
  if (success) return { success, added: totals.map((t, s) => (s === caller ? 0 : t)) };
  const low = Math.min(...others);
  return { success, added: totals.map((t, s) => (s === caller ? t + PENALTY : t === low ? 0 : t)) };
}

function scoreRound(game, caller) {
  const n = game.players.length;
  const totals = game.hands.map(handTotal);
  const { success, added } = scoreCall(totals, caller);
  for (let s = 0; s < n; s++) game.scores[s] += added[s];
  game.lastRoundSummary = {
    roundNumber: game.roundNumber,
    caller,
    success,
    totals,
    added,
    hands: game.hands.map((h) => h.map((c) => ({ ...c }))),
    scores: [...game.scores],
  };
  game.roundSummaries.push(game.lastRoundSummary);
  game.lastMove = { seat: caller, type: 'cabo' };
  game.phase = GAME_PHASES.ROUND_END;
  game.currentSeat = null;
  _log(game, `${name(game, caller)} calls Cabo with ${totals[caller]}${success ? ' and wins the deal' : ', but is caught'}.`);
  const reached = game.scores.some((s) => s >= game.targetScore);
  if (!reached && game.roundNumber < MAX_ROUNDS) return { ok: true, roundEnd: true, gameOver: false, scores: [...game.scores] };
  const best = Math.min(...game.scores);
  const winningSeats = game.scores.map((s, i) => (s === best ? i : null)).filter((s) => s !== null);
  game.phase = GAME_PHASES.GAME_OVER;
  return { ok: true, roundEnd: true, gameOver: true, winningTeam: null, winningSeats, scores: [...game.scores] };
}

/** { type: 'discard', cardIds, take } or { type: 'cabo' }. */
function applyAction(game, seat, action = {}) {
  if (action.type === 'cabo') return callCabo(game, seat);
  if (action.type === 'discard') return discardAndDraw(game, seat, action.cardIds, action.take);
  return { error: 'Unknown move' };
}

function getPublicState(game, viewerSeat) {
  const seated = viewerSeat !== null && viewerSeat !== undefined;
  const over = game.phase === GAME_PHASES.ROUND_END || game.phase === GAME_PHASES.GAME_OVER;
  const myTurn = seated && game.phase === GAME_PHASES.PLAYING && game.currentSeat === viewerSeat;
  const mine = seated ? game.hands[viewerSeat] : null;
  let lastMove = game.lastMove;
  // Only the player who drew from the deck sees what they got.
  if (lastMove && lastMove.took === 'deck' && lastMove.seat === viewerSeat) lastMove = { ...lastMove, drew: game.hands[viewerSeat].find((c) => id(c) === lastMove.drawnId) || null };
  if (lastMove) lastMove = { ...lastMove, drawnId: undefined };
  return {
    roomId: game.roomId,
    gameType: game.gameType,
    phase: game.phase,
    players: game.players,
    playerCount: game.players.length,
    hands: game.hands.map((hand, s) => (over || (seated ? s === viewerSeat : s === 0) ? hand : hand.map(() => ({ hidden: true })))),
    handCounts: game.hands.map((h) => h.length),
    deckCount: game.deck.length + (game.deck.length ? 0 : game.buried.length),
    discard: game.discard ? { cards: game.discard.cards, kind: game.discard.kind, by: game.discard.by, takeable: takeable(game.discard).map(id) } : null,
    knownHeld: game.knownHeld,
    turns: game.turns,
    lastMove,
    scores: game.scores,
    targetScore: game.targetScore,
    callLimit: CALL_LIMIT,
    penalty: PENALTY,
    myTotal: mine ? handTotal(mine) : null,
    canCabo: Boolean(myTurn && handTotal(mine) <= CALL_LIMIT),
    currentSeat: game.currentSeat,
    actorSeat: game.currentSeat,
    dealerSeat: game.dealerSeat,
    roundNumber: game.roundNumber,
    lastRoundSummary: game.lastRoundSummary,
    turnDeadlineTs: game.turnDeadlineTs,
    turnDurationMs: game.turnDurationMs,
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
  TARGET_OPTIONS,
  SCORE_ORDER: 'low',
  CALL_LIMIT,
  PENALTY,
  HAND_SIZE,
  DECK,
  ORD,
  isJoker,
  pointsOf,
  handTotal,
  comboOf,
  takeable,
  scoreCall,
  createGame,
  dealRound,
  discardAndDraw,
  callCabo,
  applyAction,
  getPublicState,
};
