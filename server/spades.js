'use strict';

/**
 * Spades Game Engine
 * 4 players, 2 teams: South/North (Team 0) vs West/East (Team 1).
 * Spades are always trump. Each player bids the tricks they expect to take (or Nil);
 * partners' bids add up to the team's contract.
 * Seat positions: 0=South, 1=West, 2=North, 3=East
 */

const { createDeck, shuffle } = require('./deck');

const SEATS = ['South', 'West', 'North', 'East'];
const TEAM_OF = [0, 1, 0, 1];
const SUITS = ['clubs', 'diamonds', 'hearts', 'spades'];
const TARGETS = [200, 300, 500];
const DEFAULT_TARGET = 300;
const MERCY = -200; // a team this far down loses
const MAX_HANDS = 40;

const GAME_PHASES = {
  WAITING: 'waiting',
  BIDDING: 'bidding',
  PLAYING: 'playing',
  TRICK_PAUSE: 'trick_pause',
  ROUND_END: 'round_end',
  GAME_OVER: 'game_over',
};
const ACTION_PHASES = [GAME_PHASES.BIDDING, GAME_PHASES.PLAYING];

const id = (c) => `${c.rank}_${c.suit}`;

function createGame(roomId, options = {}) {
  return {
    roomId,
    gameType: 'spades',
    phase: GAME_PHASES.WAITING,
    players: [null, null, null, null],
    hands: [[], [], [], []],
    bids: [null, null, null, null],
    tricks: [0, 0, 0, 0],
    teamScore: [0, 0],
    teamBags: [0, 0], // bags since the last 10-bag penalty
    spadesBroken: false,
    currentTrick: [],
    trickHistory: [],
    currentSeat: 0,
    dealerSeat: 0,
    roundNumber: 0,
    targetScore: clampTarget(options.targetScore),
    lastTrickWinner: null,
    lastBidWinnerSeat: null,
    roundSummaries: [],
    lastRoundSummary: null,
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
  game.bids = [null, null, null, null];
  game.tricks = [0, 0, 0, 0];
  game.spadesBroken = false;
  game.currentTrick = [];
  game.trickHistory = [];
  game.lastTrickWinner = null;
  game.lastBidWinnerSeat = null;
  game.lastRoundSummary = null;
  game.roundNumber++;

  for (let i = 0; i < 52; i++) game.hands[i % 4].push(deck[i]);
  for (const hand of game.hands) {
    hand.sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || a.value - b.value);
  }

  game.currentSeat = (game.dealerSeat + 1) % 4;
  game.phase = GAME_PHASES.BIDDING;
  _log(game, `Hand ${game.roundNumber} dealt. Bidding starts with ${SEATS[game.currentSeat]}.`);
}

function placeBid(game, seat, bid) {
  if (game.phase !== GAME_PHASES.BIDDING) return { error: 'Not in bidding phase' };
  if (game.currentSeat !== seat) return { error: 'Not your turn to bid' };
  if (!Number.isInteger(bid) || bid < 0 || bid > 13) return { error: 'Invalid bid (Nil or 1–13)' };

  game.bids[seat] = bid;
  _log(game, `${SEATS[seat]} bids ${bid === 0 ? 'Nil' : bid}.`);
  game.currentSeat = (seat + 1) % 4;

  if (game.bids.every((b) => b !== null)) {
    game.phase = GAME_PHASES.PLAYING;
    game.currentSeat = (game.dealerSeat + 1) % 4;
    _log(game, `Team bids: ${teamBid(game, 0)} and ${teamBid(game, 1)}. ${SEATS[game.currentSeat]} leads.`);
  }
  return { ok: true };
}

/** The team's contract: the sum of its non-Nil bids. */
function teamBid(game, team) {
  return [team, team + 2].reduce((sum, s) => sum + (game.bids[s] || 0), 0);
}

function getLegalCards(game, seat) {
  return legalFor(game.hands[seat], game.currentTrick, game.spadesBroken);
}

/** Follow suit if you can; spades can't be led until broken (unless that's all you have). */
function legalFor(hand, trick, spadesBroken) {
  if (!trick.length) {
    if (spadesBroken) return hand;
    const nonSpades = hand.filter((c) => c.suit !== 'spades');
    return nonSpades.length ? nonSpades : hand;
  }
  const led = trick[0].card.suit;
  const follow = hand.filter((c) => c.suit === led);
  return follow.length ? follow : hand;
}

function playCard(game, seat, cardId) {
  if (game.phase !== GAME_PHASES.PLAYING) return { error: 'Not in playing phase' };
  if (game.currentSeat !== seat) return { error: 'Not your turn' };

  const handIdx = game.hands[seat].findIndex((c) => id(c) === cardId);
  if (handIdx === -1) return { error: 'Card not in hand' };
  if (!getLegalCards(game, seat).some((c) => id(c) === cardId)) {
    const card = game.hands[seat][handIdx];
    if (!game.currentTrick.length && card.suit === 'spades') return { error: "Spades haven't been broken yet, so you can't lead one." };
    return { error: 'Illegal card play' };
  }

  const card = game.hands[seat].splice(handIdx, 1)[0];
  if (card.suit === 'spades' && !game.spadesBroken) {
    game.spadesBroken = true;
    _log(game, 'Spades have been broken!');
  }
  game.currentTrick.push({ seat, card });
  _log(game, `${SEATS[seat]} plays ${card.rank} of ${card.suit}.`);

  if (game.currentTrick.length === 4) return _completeTrick(game);
  game.currentSeat = (seat + 1) % 4;
  return { ok: true };
}

function _beats(challenger, current, led) {
  if (challenger.suit === 'spades' && current.suit !== 'spades') return true;
  if (current.suit === 'spades' && challenger.suit !== 'spades') return false;
  if (challenger.suit === current.suit) return challenger.value > current.value;
  return challenger.suit === led && current.suit !== led;
}

function _completeTrick(game) {
  const trick = game.currentTrick;
  const led = trick[0].card.suit;
  let winner = trick[0];
  for (let i = 1; i < 4; i++) if (_beats(trick[i].card, winner.card, led)) winner = trick[i];

  game.tricks[winner.seat]++;
  game.trickHistory.push({ trick: [...trick], winner: winner.seat });
  game.lastTrickWinner = winner.seat;
  game.phase = GAME_PHASES.TRICK_PAUSE;
  game.currentSeat = winner.seat;
  _log(game, `${SEATS[winner.seat]} wins the trick.`);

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

/**
 * One team's result for a hand (shared with the AI).
 *  - Contract made: 10 per bid trick, +1 per overtrick ("bag"). Set: −10 per bid trick.
 *  - Nil: +100 if that player takes no tricks, −100 if they take any. A Nil bidder's
 *    tricks don't count toward their partner's bid; they count as bags.
 *  - Every 10 bags costs 100 points.
 */
function scoreTeam(bids, tricks, team, bagsBefore) {
  const seats = [team, team + 2];
  let points = 0;
  let bags = 0;
  const nils = [];
  let contract = 0;
  let made = 0;
  for (const s of seats) {
    if (bids[s] === 0) {
      const ok = tricks[s] === 0;
      points += ok ? 100 : -100;
      bags += tricks[s];
      nils.push({ seat: s, made: ok });
    } else {
      contract += bids[s] || 0;
      made += tricks[s];
    }
  }
  const set = contract > 0 && made < contract;
  if (contract > 0) {
    if (set) points -= contract * 10;
    else {
      points += contract * 10;
      bags += made - contract;
    }
  } else {
    bags += made;
  }
  points += bags;
  let bagTotal = bagsBefore + bags;
  let bagPenalty = false;
  if (bagTotal >= 10) {
    points -= 100;
    bagTotal -= 10;
    bagPenalty = true;
  }
  return { points, bags, bagTotal, bagPenalty, contract, made, set, nils };
}

function _scoreRound(game) {
  const teams = [0, 1].map((t) => scoreTeam(game.bids, game.tricks, t, game.teamBags[t]));
  for (const t of [0, 1]) {
    const r = teams[t];
    game.teamScore[t] += r.points;
    game.teamBags[t] = r.bagTotal;
    for (const n of r.nils) _log(game, `${SEATS[n.seat]} ${n.made ? 'made' : 'failed'} Nil.`);
    if (r.set) _log(game, `Team ${t + 1} was set (${r.made} of ${r.contract}).`);
    if (r.bagPenalty) _log(game, `Team ${t + 1} hit 10 bags: −100.`);
  }
  const teamRoundPoints = teams.map((r) => r.points);
  game.lastRoundSummary = {
    roundNumber: game.roundNumber,
    teamRoundPoints,
    teams,
    roundWinnerTeam: teamRoundPoints[0] === teamRoundPoints[1] ? null : (teamRoundPoints[0] > teamRoundPoints[1] ? 0 : 1),
    teamScores: [...game.teamScore],
    bids: [...game.bids],
    tricks: [...game.tricks],
  };
  game.roundSummaries.push(game.lastRoundSummary);
  game.phase = GAME_PHASES.ROUND_END;

  const [a, b] = game.teamScore;
  let winner = null;
  const someoneReached = a >= game.targetScore || b >= game.targetScore;
  if (a <= MERCY && b > MERCY) winner = 1;
  else if (b <= MERCY && a > MERCY) winner = 0;
  else if (someoneReached && a !== b) winner = a > b ? 0 : 1;

  if (winner !== null || game.roundNumber >= MAX_HANDS) {
    game.phase = GAME_PHASES.GAME_OVER;
    _log(game, winner === null ? 'GAME OVER! Match tied.' : `GAME OVER! Team ${winner + 1} wins ${game.teamScore[winner]}–${game.teamScore[1 - winner]}.`);
    return { ok: true, roundEnd: true, gameOver: true, winningTeam: winner, scores: [...game.teamScore] };
  }
  game.dealerSeat = (game.dealerSeat + 1) % 4;
  return { ok: true, roundEnd: true, gameOver: false, scores: [...game.teamScore] };
}

function getPublicState(game, viewerSeat) {
  const seated = viewerSeat !== null && viewerSeat !== undefined;
  const over = game.phase === GAME_PHASES.ROUND_END || game.phase === GAME_PHASES.GAME_OVER;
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
    bids: game.bids,
    tricks: game.tricks,
    teamScore: game.teamScore,
    teamBags: game.teamBags,
    teamBids: [teamBid(game, 0), teamBid(game, 1)],
    spadesBroken: game.spadesBroken,
    trumpSuit: 'spades',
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
  SEATS,
  TEAM_OF,
  SUITS,
  TARGETS,
  MERCY,
  createGame,
  dealRound,
  placeBid,
  playCard,
  advanceAfterTrickPause,
  getLegalCards,
  legalFor,
  scoreTeam,
  teamBid,
  getPublicState,
};
