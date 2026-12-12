'use strict';

/**
 * Contract Bridge Game Engine (rubber-free: every deal is scored like duplicate)
 * 4 players, 2 teams: South/North (Team 0) vs West/East (Team 1).
 * Seat positions: 0=South, 1=West, 2=North, 3=East; calls and play go 0 → 1 → 2 → 3.
 *
 * Calls are strings: 'P' (pass), 'X' (double), 'XX' (redouble), or a bid such as
 * '1C' … '7N' (level + C/D/H/S/N, N = no trump).
 * Vulnerability follows the 4-deal Chicago cycle: none, dealer's side, dealer's side, both.
 */

const { createDeck, shuffle } = require('./deck');

const SEATS = ['South', 'West', 'North', 'East'];
const TEAM_OF = [0, 1, 0, 1];
const SUITS = ['clubs', 'diamonds', 'hearts', 'spades'];
const STRAINS = ['C', 'D', 'H', 'S', 'N'];
const STRAIN_SUIT = { C: 'clubs', D: 'diamonds', H: 'hearts', S: 'spades', N: null };
const DEAL_OPTIONS = [4, 8, 12];
const DEFAULT_DEALS = 8;

const GAME_PHASES = {
  WAITING: 'waiting',
  BIDDING: 'bidding',
  BIDDING_PAUSE: 'bidding_pause',
  PLAYING: 'playing',
  TRICK_PAUSE: 'trick_pause',
  ROUND_END: 'round_end',
  GAME_OVER: 'game_over',
};
const ACTION_PHASES = [GAME_PHASES.BIDDING, GAME_PHASES.PLAYING];

const id = (c) => `${c.rank}_${c.suit}`;
const sameSide = (a, b) => a % 2 === b % 2;

function createGame(roomId, options = {}) {
  return {
    roomId,
    gameType: 'bridge',
    phase: GAME_PHASES.WAITING,
    players: [null, null, null, null],
    hands: [[], [], [], []],
    auction: [], // [{ seat, call }]
    contract: null, // { level, strain, doubled: 0|1|2, declarer, dummy }
    vulnerable: [false, false],
    dummyRevealed: false,
    tricks: [0, 0, 0, 0],
    teamScore: [0, 0],
    currentTrick: [],
    trickHistory: [],
    currentSeat: 0,
    dealerSeat: 0,
    roundNumber: 0,
    totalRounds: clampDeals(options.totalRounds),
    lastTrickWinner: null,
    lastRoundSummary: null,
    roundSummaries: [],
    turnDeadlineTs: null,
    turnDurationMs: 30000,
    log: [],
  };
}

function clampDeals(value) {
  const n = Number(value);
  return DEAL_OPTIONS.includes(n) ? n : DEFAULT_DEALS;
}

/** Chicago: deal 1 none, deals 2–3 the dealer's side, deal 4 both. */
function vulnerabilityFor(dealNumber, dealer) {
  const step = (dealNumber - 1) % 4;
  if (step === 0) return [false, false];
  if (step === 3) return [true, true];
  const v = [false, false];
  v[TEAM_OF[dealer]] = true;
  return v;
}

function dealRound(game) {
  const deck = shuffle(createDeck());
  game.hands = [[], [], [], []];
  game.auction = [];
  game.contract = null;
  game.dummyRevealed = false;
  game.tricks = [0, 0, 0, 0];
  game.currentTrick = [];
  game.trickHistory = [];
  game.lastTrickWinner = null;
  game.lastRoundSummary = null;
  game.roundNumber++;
  if (game.roundNumber > 1) game.dealerSeat = (game.dealerSeat + 1) % 4;
  game.vulnerable = vulnerabilityFor(game.roundNumber, game.dealerSeat);

  for (let i = 0; i < 52; i++) game.hands[i % 4].push(deck[i]);
  for (const hand of game.hands) {
    hand.sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || a.value - b.value);
  }
  game.currentSeat = game.dealerSeat; // the dealer calls first
  game.phase = GAME_PHASES.BIDDING;
  _log(game, `Deal ${game.roundNumber}. ${SEATS[game.dealerSeat]} deals and calls first.`);
}

// ─── Auction ─────────────────────────────────────────────────────────────────
const bidRank = (call) => (Number(call[0]) - 1) * 5 + STRAINS.indexOf(call.slice(1));
const isBid = (call) => /^[1-7][CDHSN]$/.test(call);

/** Where the auction stands: last bid, who made it, and whether it's doubled. */
function auctionState(auction) {
  let last = null;
  let doubled = 0;
  for (const entry of auction) {
    if (isBid(entry.call)) {
      last = entry;
      doubled = 0;
    } else if (entry.call === 'X') doubled = 1;
    else if (entry.call === 'XX') doubled = 2;
  }
  return { last, doubled };
}

function legalCalls(auction, seat) {
  const { last, doubled } = auctionState(auction);
  const calls = ['P'];
  if (last && !sameSide(last.seat, seat) && doubled === 0) calls.push('X');
  if (last && sameSide(last.seat, seat) && doubled === 1) calls.push('XX');
  const from = last ? bidRank(last.call) + 1 : 0;
  for (let r = from; r < 35; r++) calls.push(`${Math.floor(r / 5) + 1}${STRAINS[r % 5]}`);
  return calls;
}

function auctionOver(auction) {
  if (auction.length < 4) return false;
  const tail = auction.slice(-3);
  if (!tail.every((e) => e.call === 'P')) return false;
  return auction.length > 3 ? true : false;
}

function placeBid(game, seat, call) {
  if (game.phase !== GAME_PHASES.BIDDING) return { error: 'Not in the auction' };
  if (game.currentSeat !== seat) return { error: 'Not your turn to call' };
  if (typeof call !== 'string' || !legalCalls(game.auction, seat).includes(call)) return { error: 'That call is not allowed now' };

  game.auction.push({ seat, call });
  _log(game, `${SEATS[seat]}: ${callText(call)}.`);
  game.currentSeat = (seat + 1) % 4;

  if (!auctionOver(game.auction)) return { ok: true };
  const { last, doubled } = auctionState(game.auction);
  if (!last) return _passedOut(game);

  const strain = last.call.slice(1);
  const declarer = game.auction.find((e) => sameSide(e.seat, last.seat) && isBid(e.call) && e.call.slice(1) === strain).seat;
  game.contract = { level: Number(last.call[0]), strain, doubled, declarer, dummy: (declarer + 2) % 4 };
  game.phase = GAME_PHASES.BIDDING_PAUSE;
  game.currentSeat = (declarer + 1) % 4;
  _log(game, `Contract: ${contractText(game.contract)} by ${SEATS[declarer]}.`);
  return { ok: true, biddingComplete: true };
}

function advanceAfterBiddingPause(game) {
  if (game.phase !== GAME_PHASES.BIDDING_PAUSE) return { error: 'Not in bidding pause' };
  game.phase = GAME_PHASES.PLAYING;
  game.currentSeat = (game.contract.declarer + 1) % 4;
  return { ok: true };
}

function _passedOut(game) {
  game.phase = GAME_PHASES.ROUND_END;
  game.lastRoundSummary = {
    roundNumber: game.roundNumber,
    passedOut: true,
    contract: null,
    teamRoundPoints: [0, 0],
    roundWinnerTeam: null,
    teamScores: [...game.teamScore],
  };
  game.roundSummaries.push(game.lastRoundSummary);
  _log(game, 'Passed out. No score.');
  return _maybeGameOver(game);
}

// ─── Play ────────────────────────────────────────────────────────────────────
/** Who decides for `seat`: the declarer plays the dummy's cards. */
function controllerOf(game, seat) {
  return game.contract && seat === game.contract.dummy ? game.contract.declarer : seat;
}

function actorSeat(game) {
  if (game.currentSeat === null || game.currentSeat === undefined) return null;
  return game.phase === GAME_PHASES.PLAYING ? controllerOf(game, game.currentSeat) : game.currentSeat;
}

/** The seat whose card a player is choosing (their own, or the dummy's). */
function playSeatFor(game, actor) {
  if (game.phase === GAME_PHASES.PLAYING && controllerOf(game, game.currentSeat) === actor) return game.currentSeat;
  return actor;
}

function getLegalCards(game, seat) {
  const hand = game.hands[seat];
  if (!game.currentTrick.length) return hand;
  const led = game.currentTrick[0].card.suit;
  const follow = hand.filter((c) => c.suit === led);
  return follow.length ? follow : hand;
}

function playCard(game, seat, cardId) {
  if (game.phase !== GAME_PHASES.PLAYING) return { error: 'Not in playing phase' };
  if (game.currentSeat !== seat) return { error: 'Not your turn' };
  const handIdx = game.hands[seat].findIndex((c) => id(c) === cardId);
  if (handIdx === -1) return { error: 'Card not in hand' };
  if (!getLegalCards(game, seat).some((c) => id(c) === cardId)) return { error: 'Illegal card play' };

  const card = game.hands[seat].splice(handIdx, 1)[0];
  game.currentTrick.push({ seat, card });
  if (!game.dummyRevealed) {
    game.dummyRevealed = true;
    _log(game, `Opening lead. ${SEATS[game.contract.dummy]} lays down the dummy.`);
  }
  _log(game, `${SEATS[seat]} plays ${card.rank} of ${card.suit}.`);
  if (game.currentTrick.length === 4) return _completeTrick(game);
  game.currentSeat = (seat + 1) % 4;
  return { ok: true };
}

function _beats(challenger, current, led, trump) {
  if (trump) {
    if (challenger.suit === trump && current.suit !== trump) return true;
    if (current.suit === trump && challenger.suit !== trump) return false;
  }
  if (challenger.suit === current.suit) return challenger.value > current.value;
  return challenger.suit === led && current.suit !== led;
}

function _completeTrick(game) {
  const trick = game.currentTrick;
  const trump = STRAIN_SUIT[game.contract.strain];
  const led = trick[0].card.suit;
  let winner = trick[0];
  for (let i = 1; i < 4; i++) if (_beats(trick[i].card, winner.card, led, trump)) winner = trick[i];
  game.tricks[winner.seat]++;
  game.trickHistory.push({ trick: [...trick], winner: winner.seat });
  game.lastTrickWinner = winner.seat;
  game.phase = GAME_PHASES.TRICK_PAUSE;
  game.currentSeat = winner.seat;
  _log(game, `${SEATS[winner.seat]} wins the trick.`);
  return { ok: true, trickComplete: true, trickWinner: winner.seat, roundWillEnd: game.hands.every((h) => h.length === 0) };
}

function advanceAfterTrickPause(game) {
  if (game.phase !== GAME_PHASES.TRICK_PAUSE) return { error: 'No trick pause to advance' };
  game.currentTrick = [];
  if (game.hands.every((h) => h.length === 0)) return _scoreRound(game);
  game.phase = GAME_PHASES.PLAYING;
  game.currentSeat = game.lastTrickWinner;
  return { ok: true, trickWinner: game.lastTrickWinner };
}

// ─── Scoring (duplicate) ─────────────────────────────────────────────────────
/** Score for the declaring side (negative when the contract fails). */
function scoreContract({ level, strain, doubled }, tricksTaken, vul) {
  const need = 6 + level;
  const mult = doubled === 2 ? 4 : doubled === 1 ? 2 : 1;
  if (tricksTaken >= need) {
    const per = strain === 'C' || strain === 'D' ? 20 : 30;
    const trickScore = (level * per + (strain === 'N' ? 10 : 0)) * mult;
    const over = tricksTaken - need;
    let score = trickScore;
    if (doubled === 0) score += over * per;
    else score += over * (vul ? 200 : 100) * (doubled === 2 ? 2 : 1);
    score += trickScore >= 100 ? (vul ? 500 : 300) : 50;
    if (level === 6) score += vul ? 750 : 500;
    if (level === 7) score += vul ? 1500 : 1000;
    if (doubled) score += doubled === 2 ? 100 : 50;
    return score;
  }
  const down = need - tricksTaken;
  if (doubled === 0) return -down * (vul ? 100 : 50);
  let pen = 0;
  for (let i = 1; i <= down; i++) {
    if (vul) pen += i === 1 ? 200 : 300;
    else pen += i === 1 ? 100 : i <= 3 ? 200 : 300;
  }
  return -pen * (doubled === 2 ? 2 : 1);
}

function _scoreRound(game) {
  const c = game.contract;
  const side = TEAM_OF[c.declarer];
  const taken = game.tricks[c.declarer] + game.tricks[c.dummy];
  const score = scoreContract(c, taken, game.vulnerable[side]);
  const teamRoundPoints = [0, 0];
  if (score > 0) teamRoundPoints[side] = score;
  else teamRoundPoints[1 - side] = -score;
  game.teamScore[0] += teamRoundPoints[0];
  game.teamScore[1] += teamRoundPoints[1];
  const need = 6 + c.level;
  _log(game, taken >= need
    ? `${contractText(c)} made${taken > need ? ` with ${taken - need} overtrick${taken - need === 1 ? '' : 's'}` : ''}: +${score}.`
    : `${contractText(c)} down ${need - taken}: ${-score} to the defenders.`);

  game.lastRoundSummary = {
    roundNumber: game.roundNumber,
    passedOut: false,
    contract: { ...c },
    declarerTricks: taken,
    need,
    made: taken >= need,
    score,
    teamRoundPoints,
    roundWinnerTeam: score > 0 ? side : 1 - side,
    teamScores: [...game.teamScore],
    vulnerable: [...game.vulnerable],
  };
  game.roundSummaries.push(game.lastRoundSummary);
  game.phase = GAME_PHASES.ROUND_END;
  return _maybeGameOver(game);
}

function _maybeGameOver(game) {
  if (game.roundNumber < game.totalRounds) return { ok: true, roundEnd: true, gameOver: false, scores: [...game.teamScore] };
  game.phase = GAME_PHASES.GAME_OVER;
  const [a, b] = game.teamScore;
  const winningTeam = a === b ? null : (a > b ? 0 : 1);
  _log(game, winningTeam === null ? 'GAME OVER! Match tied.' : `GAME OVER! Team ${winningTeam + 1} wins ${Math.max(a, b)}–${Math.min(a, b)}.`);
  return { ok: true, roundEnd: true, gameOver: true, winningTeam, scores: [...game.teamScore] };
}

// ─── Text helpers ────────────────────────────────────────────────────────────
const STRAIN_TEXT = { C: '♣', D: '♦', H: '♥', S: '♠', N: 'NT' };
function callText(call) {
  if (call === 'P') return 'Pass';
  if (call === 'X') return 'Double';
  if (call === 'XX') return 'Redouble';
  return `${call[0]}${STRAIN_TEXT[call.slice(1)]}`;
}
function contractText(c) {
  return `${c.level}${STRAIN_TEXT[c.strain]}${c.doubled === 2 ? ' redoubled' : c.doubled === 1 ? ' doubled' : ''}`;
}

function getPublicState(game, viewerSeat) {
  const seated = viewerSeat !== null && viewerSeat !== undefined;
  const over = game.phase === GAME_PHASES.ROUND_END || game.phase === GAME_PHASES.GAME_OVER;
  const dummy = game.contract && game.dummyRevealed ? game.contract.dummy : null;
  const actor = actorSeat(game);
  const myAction = seated && actor === viewerSeat;
  return {
    roomId: game.roomId,
    gameType: game.gameType,
    phase: game.phase,
    players: game.players,
    hands: game.hands.map((hand, s) => {
      if (s === dummy || over) return hand;
      if (seated ? s === viewerSeat : s === 0) return hand;
      return hand.map(() => ({ hidden: true }));
    }),
    handCounts: game.hands.map((h) => h.length),
    auction: game.auction,
    legalCalls: myAction && game.phase === GAME_PHASES.BIDDING ? legalCalls(game.auction, viewerSeat) : [],
    contract: game.contract,
    declarerSeat: game.contract ? game.contract.declarer : null,
    dummySeat: dummy,
    trumpSuit: game.contract ? STRAIN_SUIT[game.contract.strain] : null,
    vulnerable: game.vulnerable,
    tricks: game.tricks,
    teamScore: game.teamScore,
    currentTrick: game.currentTrick,
    trickHistory: game.trickHistory.slice(-5),
    currentSeat: game.currentSeat,
    actorSeat: actor,
    dealerSeat: game.dealerSeat,
    roundNumber: game.roundNumber,
    totalRounds: game.totalRounds,
    lastTrickWinner: game.lastTrickWinner,
    lastBidWinnerSeat: game.contract ? game.contract.declarer : null,
    lastRoundSummary: game.lastRoundSummary,
    turnDeadlineTs: game.turnDeadlineTs,
    turnDurationMs: game.turnDurationMs,
    legalCards: myAction && game.phase === GAME_PHASES.PLAYING
      ? getLegalCards(game, game.currentSeat).map(id)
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
  STRAINS,
  STRAIN_SUIT,
  DEAL_OPTIONS,
  createGame,
  dealRound,
  placeBid,
  advanceAfterBiddingPause,
  legalCalls,
  auctionState,
  isBid,
  bidRank,
  playCard,
  advanceAfterTrickPause,
  getLegalCards,
  controllerOf,
  actorSeat,
  playSeatFor,
  scoreContract,
  vulnerabilityFor,
  callText,
  contractText,
  getPublicState,
};
