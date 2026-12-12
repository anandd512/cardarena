'use strict';

/**
 * Hearts Game Engine
 * 4 players, every player for themselves. Avoid taking hearts (1 point each) and the
 * Queen of Spades (13). Lowest score when someone reaches the target wins.
 * Seat positions: 0=South, 1=West, 2=North, 3=East. Play goes 0 → 1 → 2 → 3, so a
 * player's left-hand neighbour is seat + 1.
 */

const { createDeck, shuffle } = require('./deck');

const SEATS = ['South', 'West', 'North', 'East'];
const SUITS = ['clubs', 'diamonds', 'hearts', 'spades'];
const TARGETS = [50, 100];
const DEFAULT_TARGET = 100;
const MAX_HANDS = 40; // safety net if the lowest score stays tied for ever

// Passing cycles left, right, across, then a hand with no passing.
const PASS_CYCLE = ['left', 'right', 'across', 'hold'];
const PASS_OFFSET = { left: 1, right: 3, across: 2, hold: 0 };

const GAME_PHASES = {
  WAITING: 'waiting',
  PASSING: 'passing',
  PLAYING: 'playing',
  TRICK_PAUSE: 'trick_pause',
  ROUND_END: 'round_end',
  GAME_OVER: 'game_over',
};
const ACTION_PHASES = [GAME_PHASES.PASSING, GAME_PHASES.PLAYING];

const QUEEN = 'Q_spades';
const TWO_CLUBS = '2_clubs';
const id = (c) => `${c.rank}_${c.suit}`;
const pointsOf = (c) => (c.suit === 'hearts' ? 1 : id(c) === QUEEN ? 13 : 0);

function createGame(roomId, options = {}) {
  return {
    roomId,
    gameType: 'hearts',
    phase: GAME_PHASES.WAITING,
    players: [null, null, null, null],
    hands: [[], [], [], []],
    tricks: [0, 0, 0, 0],
    handPoints: [0, 0, 0, 0], // points taken this hand
    scores: [0, 0, 0, 0], // match totals (lower is better)
    passDirection: 'left',
    passes: [null, null, null, null], // cards each seat chose to pass (hidden from others)
    received: [[], [], [], []], // cards each seat received (shown only to them)
    heartsBroken: false,
    currentTrick: [],
    trickHistory: [],
    currentSeat: null,
    dealerSeat: 0,
    roundNumber: 0,
    targetScore: clampTarget(options.targetScore),
    lastTrickWinner: null,
    lastRoundSummary: null,
    roundSummaries: [],
    turnDeadlineTs: null,
    turnDurationMs: 30000,
    log: [],
  };
}

function clampTarget(value) {
  const n = Number(value);
  return TARGETS.includes(n) ? n : DEFAULT_TARGET;
}

function dealRound(game) {
  const deck = shuffle(createDeck());
  game.hands = [[], [], [], []];
  game.tricks = [0, 0, 0, 0];
  game.handPoints = [0, 0, 0, 0];
  game.passes = [null, null, null, null];
  game.received = [[], [], [], []];
  game.heartsBroken = false;
  game.currentTrick = [];
  game.trickHistory = [];
  game.lastTrickWinner = null;
  game.lastRoundSummary = null;
  game.roundNumber++;
  game.passDirection = PASS_CYCLE[(game.roundNumber - 1) % PASS_CYCLE.length];

  for (let i = 0; i < 52; i++) game.hands[i % 4].push(deck[i]);
  sortHands(game);

  if (game.passDirection === 'hold') {
    startPlay(game);
    _log(game, `Hand ${game.roundNumber} dealt. No passing this hand.`);
  } else {
    game.phase = GAME_PHASES.PASSING;
    game.currentSeat = null;
    _log(game, `Hand ${game.roundNumber} dealt. Pass three cards ${game.passDirection === 'across' ? 'across' : `to the ${game.passDirection}`}.`);
  }
}

function sortHands(game) {
  for (const hand of game.hands) {
    hand.sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || a.value - b.value);
  }
}

function passTarget(game, seat) {
  return (seat + PASS_OFFSET[game.passDirection]) % 4;
}

/** Seats that still have to choose their pass. */
function pendingSeats(game) {
  if (game.phase !== GAME_PHASES.PASSING) return [];
  return [0, 1, 2, 3].filter((s) => !game.passes[s]);
}

function passCards(game, seat, cardIds) {
  if (game.phase !== GAME_PHASES.PASSING) return { error: 'Not the passing phase' };
  if (!Number.isInteger(seat) || seat < 0 || seat > 3) return { error: 'Not a player' };
  if (game.passes[seat]) return { error: 'You have already passed' };
  if (!Array.isArray(cardIds) || cardIds.length !== 3 || new Set(cardIds).size !== 3) {
    return { error: 'Choose exactly three cards to pass' };
  }
  const hand = game.hands[seat];
  const cards = cardIds.map((cid) => hand.find((c) => id(c) === cid));
  if (cards.some((c) => !c)) return { error: 'You can only pass cards from your hand' };

  game.passes[seat] = cards;
  _log(game, `${SEATS[seat]} has passed.`);
  if (game.passes.some((p) => !p)) return { ok: true };

  // Everyone has chosen: exchange all at once.
  for (let s = 0; s < 4; s++) {
    const out = new Set(game.passes[s].map(id));
    game.hands[s] = game.hands[s].filter((c) => !out.has(id(c)));
  }
  for (let s = 0; s < 4; s++) {
    const to = passTarget(game, s);
    game.hands[to].push(...game.passes[s]);
    game.received[to] = game.passes[s].slice();
  }
  sortHands(game);
  startPlay(game);
  return { ok: true, passingComplete: true };
}

function startPlay(game) {
  game.phase = GAME_PHASES.PLAYING;
  game.currentSeat = game.hands.findIndex((h) => h.some((c) => id(c) === TWO_CLUBS));
  _log(game, `${SEATS[game.currentSeat]} leads the 2 of clubs.`);
}

function getLegalCards(game, seat) {
  return legalFor(game.hands[seat], game.currentTrick, game.trickHistory.length === 0, game.heartsBroken);
}

/** Rules of play (shared with the AI): 2♣ opens; no points on the first trick unless
 * there's no choice; hearts can't be led until one has been played. */
function legalFor(hand, trick, firstTrick, heartsBroken) {
  if (!trick.length) {
    if (firstTrick) {
      const two = hand.filter((c) => id(c) === TWO_CLUBS);
      if (two.length) return two;
    }
    if (!heartsBroken) {
      const nonHearts = hand.filter((c) => c.suit !== 'hearts');
      if (nonHearts.length) return nonHearts;
    }
    return hand;
  }
  const led = trick[0].card.suit;
  const follow = hand.filter((c) => c.suit === led);
  if (follow.length) return follow;
  if (firstTrick) {
    const clean = hand.filter((c) => pointsOf(c) === 0);
    if (clean.length) return clean;
  }
  return hand;
}

function playCard(game, seat, cardId) {
  if (game.phase !== GAME_PHASES.PLAYING) return { error: 'Not in playing phase' };
  if (game.currentSeat !== seat) return { error: 'Not your turn' };

  const handIdx = game.hands[seat].findIndex((c) => id(c) === cardId);
  if (handIdx === -1) return { error: 'Card not in hand' };
  if (!getLegalCards(game, seat).some((c) => id(c) === cardId)) {
    const card = game.hands[seat][handIdx];
    if (!game.currentTrick.length && card.suit === 'hearts' && !game.heartsBroken) {
      return { error: "Hearts haven't been broken yet, so you can't lead one." };
    }
    if (game.trickHistory.length === 0 && pointsOf(card) > 0) {
      return { error: 'No hearts or Queen of Spades on the first trick.' };
    }
    return { error: 'Illegal card play' };
  }

  const card = game.hands[seat].splice(handIdx, 1)[0];
  game.currentTrick.push({ seat, card });
  if (card.suit === 'hearts' && !game.heartsBroken) {
    game.heartsBroken = true;
    _log(game, 'Hearts have been broken!');
  }
  _log(game, `${SEATS[seat]} plays ${card.rank} of ${card.suit}.`);

  if (game.currentTrick.length === 4) return _completeTrick(game);
  game.currentSeat = (seat + 1) % 4;
  return { ok: true };
}

function _completeTrick(game) {
  const trick = game.currentTrick;
  const led = trick[0].card.suit;
  let winner = trick[0];
  for (const entry of trick) {
    if (entry.card.suit === led && entry.card.value > winner.card.value) winner = entry;
  }
  const points = trick.reduce((sum, t) => sum + pointsOf(t.card), 0);
  game.tricks[winner.seat]++;
  game.handPoints[winner.seat] += points;
  game.trickHistory.push({ trick: [...trick], winner: winner.seat, points });
  game.lastTrickWinner = winner.seat;
  game.phase = GAME_PHASES.TRICK_PAUSE;
  game.currentSeat = winner.seat;
  _log(game, `${SEATS[winner.seat]} takes the trick${points ? ` (${points} point${points === 1 ? '' : 's'})` : ''}.`);
  const roundWillEnd = game.hands.every((h) => h.length === 0);
  return { ok: true, trickComplete: true, trickWinner: winner.seat, roundWillEnd };
}

function advanceAfterTrickPause(game) {
  if (game.phase !== GAME_PHASES.TRICK_PAUSE) return { error: 'No trick pause to advance' };
  game.currentTrick = [];
  if (game.hands.every((h) => h.length === 0)) return _scoreRound(game);
  game.phase = GAME_PHASES.PLAYING;
  game.currentSeat = game.lastTrickWinner;
  return { ok: true, trickWinner: game.lastTrickWinner };
}

/** Hand points → match points, with shooting the moon (all 26: you score 0, others 26). */
function handScores(handPoints) {
  const shooter = handPoints.findIndex((p) => p === 26);
  if (shooter === -1) return { added: handPoints.slice(), shooter: null };
  return { added: handPoints.map((_, s) => (s === shooter ? 0 : 26)), shooter };
}

function _scoreRound(game) {
  const { added, shooter } = handScores(game.handPoints);
  for (let s = 0; s < 4; s++) game.scores[s] += added[s];
  if (shooter !== null) _log(game, `${SEATS[shooter]} shot the moon! Everyone else takes 26.`);

  game.lastRoundSummary = {
    roundNumber: game.roundNumber,
    handPoints: game.handPoints.slice(),
    added,
    shooter,
    scores: game.scores.slice(),
  };
  game.roundSummaries.push(game.lastRoundSummary);
  game.phase = GAME_PHASES.ROUND_END;

  const low = Math.min(...game.scores);
  const leaders = [0, 1, 2, 3].filter((s) => game.scores[s] === low);
  const reached = game.scores.some((s) => s >= game.targetScore);
  if ((reached && leaders.length === 1) || game.roundNumber >= MAX_HANDS) {
    game.phase = GAME_PHASES.GAME_OVER;
    _log(game, leaders.length === 1 ? `GAME OVER! ${SEATS[leaders[0]]} wins with ${low}.` : 'GAME OVER! Tied for the lowest score.');
    return { ok: true, roundEnd: true, gameOver: true, winningSeats: leaders, winningTeam: null, scores: game.scores.slice() };
  }
  if (reached) _log(game, 'Tied for the lowest score: one more hand.');
  game.dealerSeat = (game.dealerSeat + 1) % 4;
  return { ok: true, roundEnd: true, gameOver: false, scores: game.scores.slice() };
}

function getPublicState(game, viewerSeat) {
  const seated = viewerSeat !== null && viewerSeat !== undefined;
  const over = game.phase === GAME_PHASES.ROUND_END || game.phase === GAME_PHASES.GAME_OVER;
  const low = Math.min(...game.scores);
  return {
    roomId: game.roomId,
    gameType: game.gameType,
    phase: game.phase,
    players: game.players,
    hands: game.hands.map((hand, s) => {
      if (seated ? s === viewerSeat : (s === 0 || over)) return hand;
      return hand.map(() => ({ hidden: true }));
    }),
    handCounts: game.hands.map((h) => h.length),
    tricks: game.tricks,
    handPoints: game.handPoints,
    scores: game.scores,
    teamScore: [0, 0],
    passDirection: game.passDirection,
    passTargetSeat: seated && game.passDirection !== 'hold' ? passTarget(game, viewerSeat) : null,
    passedSeats: [0, 1, 2, 3].filter((s) => game.passes[s]),
    myPass: seated && game.passes[viewerSeat] ? game.passes[viewerSeat].map(id) : null,
    receivedCards: seated && game.trickHistory.length === 0 ? game.received[viewerSeat].map(id) : [],
    heartsBroken: game.heartsBroken,
    currentTrick: game.currentTrick,
    trickHistory: game.trickHistory.slice(-5),
    currentSeat: game.currentSeat,
    actorSeat: game.currentSeat,
    dealerSeat: game.dealerSeat,
    roundNumber: game.roundNumber,
    targetScore: game.targetScore,
    lastTrickWinner: game.lastTrickWinner,
    lastBidWinnerSeat: null,
    lastRoundSummary: game.lastRoundSummary,
    competition: { leaders: [0, 1, 2, 3].filter((s) => game.scores[s] === low), low },
    turnDeadlineTs: game.turnDeadlineTs,
    turnDurationMs: game.turnDurationMs,
    legalCards: seated && game.phase === GAME_PHASES.PLAYING && game.currentSeat === viewerSeat
      ? getLegalCards(game, viewerSeat).map(id)
      : [],
    log: game.log.slice(-20),
  };
}

function placeBid() {
  return { error: 'Hearts has no bidding' };
}

function _log(game, msg) {
  game.log.push({ time: Date.now(), msg });
  if (game.log.length > 200) game.log.shift();
}

module.exports = {
  GAME_PHASES,
  ACTION_PHASES,
  SEATS,
  SUITS,
  TARGETS,
  PASS_OFFSET,
  QUEEN,
  pointsOf,
  legalFor,
  handScores,
  createGame,
  dealRound,
  passCards,
  pendingSeats,
  passTarget,
  placeBid,
  playCard,
  advanceAfterTrickPause,
  getLegalCards,
  getPublicState,
};
