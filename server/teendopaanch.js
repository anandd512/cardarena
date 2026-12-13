'use strict';

/**
 * Teen Do Paanch (3-2-5) engine.
 *
 * Three players, a 30-card deck (7 to A in spades and hearts, 8 to A in clubs and
 * diamonds), ten cards each. Every deal each player has a trick target: the player
 * after the dealer needs 5 (and calls trump after seeing their first five cards), the
 * next player 3, and the dealer 2. Follow suit if you can; trump wins.
 *
 * From the second deal, a player who beat their target "pulls" from a player who fell
 * short, once per trick: they draw one card blind from the other player's hand (pure
 * luck: the cards are shuffled and face down), then give back any card they choose.
 *
 * Score: each deal adds (tricks taken − target). The highest total after the agreed
 * number of deals wins.
 */

const { shuffle } = require('./deck');

const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
const VALUES = { 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14 };
const PLAYERS = 3;
const HAND = 10;
const FIRST_DEAL = 5;
const ROUND_OPTIONS = [3, 6, 9];
const DEFAULT_ROUNDS = 6;
const PLAYER_COUNTS = [3];

const GAME_PHASES = {
  WAITING: 'waiting',
  TRUMP_SELECTION: 'trump_selection',
  PULLING: 'pulling',
  PLAYING: 'playing',
  TRICK_PAUSE: 'trick_pause',
  ROUND_END: 'round_end',
  GAME_OVER: 'game_over',
};
const ACTION_PHASES = [GAME_PHASES.TRUMP_SELECTION, GAME_PHASES.PULLING, GAME_PHASES.PLAYING];

const id = (c) => `${c.rank}_${c.suit}`;

/** The 30 cards: 7–A in the majors, 8–A in the minors. */
function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (const rank of Object.keys(VALUES)) {
      if (rank === '7' && (suit === 'clubs' || suit === 'diamonds')) continue;
      deck.push({ rank, suit, value: VALUES[rank] });
    }
  }
  return deck;
}
const DECK = createDeck();

/** Trick targets for a deal: 5 after the dealer, then 3, and 2 for the dealer. */
function targetsFor(dealer) {
  const t = [0, 0, 0];
  t[(dealer + 1) % PLAYERS] = 5;
  t[(dealer + 2) % PLAYERS] = 3;
  t[dealer] = 2;
  return t;
}

function clampRounds(value) {
  const n = Number(value);
  return ROUND_OPTIONS.includes(n) ? n : DEFAULT_ROUNDS;
}

function createGame(roomId, options = {}) {
  return {
    roomId,
    gameType: 'teendopaanch',
    phase: GAME_PHASES.WAITING,
    players: [null, null, null],
    hands: [[], [], []],
    stock: [],
    tricks: [0, 0, 0],
    targets: [0, 0, 0],
    scores: [0, 0, 0],
    trumpSuit: null,
    currentTrick: [],
    trickHistory: [],
    currentSeat: null,
    dealerSeat: PLAYERS - 1, // so the first deal is dealt by seat 0 after rotating
    roundNumber: 0,
    totalRounds: clampRounds(options.totalRounds),
    owed: [], // pulls due this deal: [{ from, to }], one per trick
    pullStep: null, // 'take' (draw blind from the other player) then 'give' (hand one back)
    pullOrder: [], // the other player's cards, shuffled, for the blind draw
    pullTaken: null,
    pullLog: [],
    lastTrickWinner: null,
    lastRoundSummary: null,
    roundSummaries: [],
    turnDeadlineTs: null,
    turnDurationMs: 30000,
    log: [],
  };
}

function sortHand(hand, trump) {
  const order = trump ? [trump, ...SUITS.filter((s) => s !== trump)] : SUITS;
  hand.sort((a, b) => order.indexOf(a.suit) - order.indexOf(b.suit) || b.value - a.value);
}

function name(game, seat) {
  const p = game.players[seat];
  return p ? p.name : `Player ${seat + 1}`;
}

function dealRound(game) {
  game.roundNumber++;
  game.dealerSeat = (game.dealerSeat + 1) % PLAYERS;
  game.targets = targetsFor(game.dealerSeat);
  game.tricks = [0, 0, 0];
  game.trumpSuit = null;
  game.currentTrick = [];
  game.trickHistory = [];
  game.lastTrickWinner = null;
  game.lastRoundSummary = null;
  game.pullLog = [];
  const deck = shuffle(DECK.map((c) => ({ ...c })));
  game.hands = [[], [], []];
  for (let i = 0; i < FIRST_DEAL * PLAYERS; i++) game.hands[(game.dealerSeat + 1 + i) % PLAYERS].push(deck[i]);
  game.stock = deck.slice(FIRST_DEAL * PLAYERS);
  for (const h of game.hands) sortHand(h, null);
  game.phase = GAME_PHASES.TRUMP_SELECTION;
  game.currentSeat = (game.dealerSeat + 1) % PLAYERS;
  _log(game, `Deal ${game.roundNumber}. ${name(game, game.currentSeat)} needs 5 and calls trump.`);
}

function chooseTrump(game, seat, suit) {
  if (game.phase !== GAME_PHASES.TRUMP_SELECTION) return { error: 'Not the time to call trump' };
  if (seat !== game.currentSeat) return { error: 'The player who needs five calls trump' };
  if (!SUITS.includes(suit)) return { error: 'Pick a suit' };
  game.trumpSuit = suit;
  // Deal the rest: five more each.
  for (let i = 0; i < game.stock.length; i++) game.hands[(game.dealerSeat + 1 + i) % PLAYERS].push(game.stock[i]);
  game.stock = [];
  for (const h of game.hands) sortHand(h, suit);
  _log(game, `${name(game, seat)} calls ${suit} trump.`);
  if (game.owed.length) {
    game.phase = GAME_PHASES.PULLING;
    beginPull(game);
  } else {
    startPlay(game);
  }
  return { ok: true };
}

function startPlay(game) {
  game.phase = GAME_PHASES.PLAYING;
  game.currentSeat = (game.dealerSeat + 1) % PLAYERS; // the trump caller leads
}

/** Sets up the next pull: the puller draws blind from a shuffled copy of the other hand. */
function beginPull(game) {
  const { from, to } = game.owed[0];
  game.currentSeat = from;
  game.pullStep = 'take';
  game.pullTaken = null;
  game.pullOrder = shuffle(game.hands[to].map(id));
}

/** Step 1: draw the card at `index` (blind) from the other player's hand. */
function takeCard(game, seat, index) {
  if (game.phase !== GAME_PHASES.PULLING || game.pullStep !== 'take') return { error: 'No card to draw now' };
  if (seat !== game.currentSeat) return { error: 'Not your pull' };
  const n = game.pullOrder.length;
  if (!Number.isInteger(index) || index < 0 || index >= n) return { error: 'Pick one of their cards' };
  const { to } = game.owed[0];
  const cardId = game.pullOrder[index];
  const hand = game.hands[to];
  const taken = hand.splice(hand.findIndex((c) => id(c) === cardId), 1)[0];
  game.hands[seat].push(taken);
  sortHand(game.hands[seat], game.trumpSuit);
  game.pullTaken = { ...taken };
  game.pullStep = 'give';
  return { ok: true };
}

/** Step 2: give the other player any card from your hand. */
function giveCard(game, seat, cardId) {
  if (game.phase !== GAME_PHASES.PULLING || game.pullStep !== 'give') return { error: 'Draw a card first' };
  if (seat !== game.currentSeat) return { error: 'Not your pull' };
  const hand = game.hands[seat];
  const idx = hand.findIndex((c) => id(c) === cardId);
  if (idx === -1) return { error: 'Card not in hand' };
  const { to } = game.owed[0];
  const [gave] = hand.splice(idx, 1);
  game.hands[to].push(gave);
  sortHand(game.hands[to], game.trumpSuit);
  game.pullLog.push({ from: seat, to, took: game.pullTaken, gave: { ...gave } });
  game.owed.shift();
  game.pullStep = null;
  game.pullTaken = null;
  game.pullOrder = [];
  _log(game, `${name(game, seat)} pulls a card from ${name(game, to)} and gives one back.`);
  if (game.owed.length) beginPull(game);
  else startPlay(game);
  return { ok: true, pulled: true };
}

function legalFor(hand, trick) {
  if (!trick.length) return hand;
  const led = trick[0].card.suit;
  const follow = hand.filter((c) => c.suit === led);
  return follow.length ? follow : hand;
}

function getLegalCards(game, seat) {
  return legalFor(game.hands[seat], game.currentTrick);
}

function beats(a, b, led, trump) {
  if (a.suit === b.suit) return a.value > b.value;
  if (a.suit === trump) return true;
  if (b.suit === trump) return false;
  return a.suit === led;
}

function trickWinner(trick, trump) {
  const led = trick[0].card.suit;
  let best = trick[0];
  for (const t of trick.slice(1)) if (beats(t.card, best.card, led, trump)) best = t;
  return best;
}

function playCard(game, seat, cardId) {
  if (game.phase !== GAME_PHASES.PLAYING) return { error: 'Not in playing phase' };
  if (seat !== game.currentSeat) return { error: 'Not your turn' };
  const hand = game.hands[seat];
  const idx = hand.findIndex((c) => id(c) === cardId);
  if (idx === -1) return { error: 'Card not in hand' };
  if (!getLegalCards(game, seat).some((c) => id(c) === cardId)) return { error: 'You must follow suit' };
  const [card] = hand.splice(idx, 1);
  game.currentTrick.push({ seat, card });
  if (game.currentTrick.length < PLAYERS) {
    game.currentSeat = (seat + 1) % PLAYERS;
    return { ok: true };
  }
  const winner = trickWinner(game.currentTrick, game.trumpSuit);
  game.lastTrickWinner = winner.seat;
  game.phase = GAME_PHASES.TRICK_PAUSE;
  return { ok: true, trickComplete: true, winnerSeat: winner.seat };
}

function advanceAfterTrickPause(game) {
  if (game.phase !== GAME_PHASES.TRICK_PAUSE) return { error: 'Not in trick pause' };
  const winner = game.lastTrickWinner;
  game.tricks[winner]++;
  game.trickHistory.push({ trick: [...game.currentTrick], winner });
  game.currentTrick = [];
  if (game.trickHistory.length < HAND) {
    game.phase = GAME_PHASES.PLAYING;
    game.currentSeat = winner;
    return { ok: true };
  }
  return scoreRound(game);
}

/** Who pulls from whom next deal: each trick over target takes one from a player under. */
function owedFrom(diffs) {
  const ups = [0, 1, 2].filter((s) => diffs[s] > 0).sort((a, b) => diffs[b] - diffs[a]);
  const short = diffs.map((d) => Math.max(0, -d));
  const owed = [];
  for (const up of ups) {
    for (let k = 0; k < diffs[up]; k++) {
      const down = [0, 1, 2].filter((s) => short[s] > 0).sort((a, b) => short[b] - short[a])[0];
      if (down === undefined) break;
      short[down]--;
      owed.push({ from: up, to: down });
    }
  }
  return owed;
}

function scoreRound(game) {
  const diffs = game.tricks.map((t, s) => t - game.targets[s]);
  for (let s = 0; s < PLAYERS; s++) game.scores[s] += diffs[s];
  game.owed = owedFrom(diffs);
  game.lastRoundSummary = {
    roundNumber: game.roundNumber,
    trumpSuit: game.trumpSuit,
    targets: [...game.targets],
    tricks: [...game.tricks],
    diffs,
    scores: [...game.scores],
    owed: game.owed.map((o) => ({ ...o })),
  };
  game.roundSummaries.push(game.lastRoundSummary);
  game.phase = GAME_PHASES.ROUND_END;
  game.currentSeat = null;
  _log(game, `Deal ${game.roundNumber} over: ${diffs.map((d, s) => `${name(game, s)} ${d > 0 ? '+' : ''}${d}`).join(', ')}.`);
  if (game.roundNumber < game.totalRounds) return { ok: true, roundEnd: true, gameOver: false, scores: [...game.scores] };
  const best = Math.max(...game.scores);
  const winningSeats = [0, 1, 2].filter((s) => game.scores[s] === best);
  game.phase = GAME_PHASES.GAME_OVER;
  return { ok: true, roundEnd: true, gameOver: true, winningTeam: null, winningSeats, scores: [...game.scores] };
}

/** One entry point for every move: { type: 'trump', suit } | { type: 'pull', index } (draw
 * blind) | { type: 'give', cardId } | { type: 'play', cardId }. */
function applyAction(game, seat, action = {}) {
  if (action.type === 'trump') return chooseTrump(game, seat, action.suit);
  if (action.type === 'pull') return takeCard(game, seat, action.index);
  if (action.type === 'give') return giveCard(game, seat, action.cardId);
  if (action.type === 'play') return playCard(game, seat, action.cardId);
  return { error: 'Unknown move' };
}

function getPublicState(game, viewerSeat) {
  const seated = viewerSeat !== null && viewerSeat !== undefined;
  const pulling = game.phase === GAME_PHASES.PULLING ? game.owed[0] : null;
  return {
    roomId: game.roomId,
    gameType: game.gameType,
    phase: game.phase,
    players: game.players,
    playerCount: PLAYERS,
    hands: game.hands.map((hand, s) => ((seated ? s === viewerSeat : s === 0) ? hand : hand.map(() => ({ hidden: true })))),
    handCounts: game.hands.map((h) => h.length),
    tricks: game.tricks,
    targets: game.targets,
    scores: game.scores,
    trumpSuit: game.trumpSuit,
    trumpCallerSeat: (game.dealerSeat + 1) % PLAYERS,
    currentTrick: game.currentTrick,
    trickHistory: game.trickHistory.slice(-5),
    currentSeat: game.currentSeat,
    actorSeat: game.currentSeat,
    dealerSeat: game.dealerSeat,
    roundNumber: game.roundNumber,
    totalRounds: game.totalRounds,
    lastTrickWinner: game.lastTrickWinner,
    lastRoundSummary: game.lastRoundSummary,
    // Pulls: everyone sees who pulls from whom; only the two players see the cards.
    pull: pulling ? {
      from: pulling.from,
      to: pulling.to,
      left: game.owed.length,
      step: game.pullStep,
      choices: game.pullOrder.length,
      taken: seated && viewerSeat === pulling.from ? game.pullTaken : null,
    } : null,
    owedCounts: game.owed.reduce((acc, o) => { acc[`${o.from}>${o.to}`] = (acc[`${o.from}>${o.to}`] || 0) + 1; return acc; }, {}),
    pullLog: game.pullLog.map((p) => (seated && (p.from === viewerSeat || p.to === viewerSeat) ? p : { from: p.from, to: p.to })),
    turnDeadlineTs: game.turnDeadlineTs,
    turnDurationMs: game.turnDurationMs,
    legalCards: seated && game.phase === GAME_PHASES.PLAYING && game.currentSeat === viewerSeat
      ? getLegalCards(game, viewerSeat).map(id)
      : [],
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
  SCORE_ORDER: 'high',
  DECK,
  SUITS,
  createGame,
  dealRound,
  chooseTrump,
  takeCard,
  giveCard,
  playCard,
  applyAction,
  getLegalCards,
  legalFor,
  trickWinner,
  targetsFor,
  owedFrom,
  advanceAfterTrickPause,
  getPublicState,
};
