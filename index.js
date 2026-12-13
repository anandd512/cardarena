'use strict';

const express = require('express');
const http    = require('http');
const { Server } = require('socket.io');
const path    = require('path');

const judgementEngine = require('./server/judgement');
const dehlaEngine = require('./server/dehla');
const spadesEngine = require('./server/spades');
const heartsEngine = require('./server/hearts');
const bridgeEngine = require('./server/bridge');
const badamEngine = require('./server/badam');
const caboEngine = require('./server/cabo');
const teenDoPaanchEngine = require('./server/teendopaanch');
const { botBid, botChooseCard, botChooseTrump, botPass, botAction } = require('./server/bot');
const { createAuth } = require('./server/auth');
const { isProduction } = require('./server/auth/config');

const ENGINES = {
  judgement: judgementEngine,
  dehla: dehlaEngine,
  spades: spadesEngine,
  hearts: heartsEngine,
  bridge: bridgeEngine,
  badam: badamEngine,
  cabo: caboEngine,
  teendopaanch: teenDoPaanchEngine,
};
// Every player for themselves (the rest are two teams of partners, seats 0+2 vs 1+3).
const SOLO_GAMES = new Set(['hearts', 'badam', 'cabo', 'teendopaanch']);

// ─── Server Setup ─────────────────────────────────────────────────────────────
const app    = express();
const server = http.createServer(app);
const io     = new Server(server, { cors: { origin: '*' } });

// Behind App Service's front end: trust its X-Forwarded-* headers for req.ip / req.protocol.
if (isProduction) app.set('trust proxy', 1);

app.use(express.static(path.join(__dirname, 'public')));

// ─── State ────────────────────────────────────────────────────────────────────
const rooms    = new Map(); // roomId → game
const clients  = new Map(); // socketId → { roomId, seat, name, isSpectator }
const turnTimers = new Map(); // roomId -> timeout

// ─── Timing ───────────────────────────────────────────────────────────────────
// AI players take a human-like moment over each move, so everyone can follow the play.
const BOT_BID_MS_MIN = 2600;
const BOT_BID_MS_MAX = 4200;
const BOT_PLAY_MS_MIN = 2200;
const BOT_PLAY_MS_MAX = 3600;
const TRICK_PAUSE_MS = 2600;
const BIDDING_PAUSE_MS = 2000;
// Long enough to read the round summary; everyone tapping "Ready" skips the rest.
const ROUND_PAUSE_MS = 12000;
const TURN_SECONDS_OPTIONS = [15, 30, 60];
const DEFAULT_TURN_SECONDS = 30;
// How long AI players take over a move, as a multiple of their normal pace. Chosen
// when the table is set up; practice tables default to relaxed.
const AI_SPEEDS = { relaxed: 1.4, normal: 1, quick: 0.55 };
const MIN_BIDDING_TURN_MS = 60000;

const ALLOWED_REACTIONS = new Set(['laugh', 'cry', 'well_played', 'angry', 'waiting', 'fire']);
const ALLOWED_PHRASES = new Set(['nice', 'sorry', 'hurry', 'gg', 'thanks', 'oops']);
// People avatars: a cast of friends around a card table (emoji, so no third-party
// character art). Keys are stored on accounts, so keep them stable.
const ALLOWED_AVATARS = {
  strategist: '👩🏽',
  bluffer: '🧔🏽',
  shark: '👩🏾‍🦱',
  veteran: '👨🏻‍🦳',
  rookie: '👱🏽‍♀️',
  joker: '🧑🏿',
  captain: '👳🏽‍♂️',
  calculator: '🧕🏽',
  closer: '👨🏾‍🦲',
  wildcard: '👩🏻‍🦰',
  lucky: '🧑🏽‍🦱',
  dealer: '👨🏽',
};
const DEFAULT_AVATAR = 'strategist';
const BOT_NAMES = ['Meera', 'Kabir', 'Zoya', 'Arjun', 'Isha', 'Rohan', 'Tara', 'Dev'];

// ─── Accounts (optional sign-in) ──────────────────────────────────────────────
// Guests play exactly as before. A signed-in player's seat is tied to their account,
// so reconnects find the right seat and finished matches count toward their record.
const auth = createAuth({ allowedAvatars: Object.keys(ALLOWED_AVATARS), presence: (userId) => presenceOf(userId) });
app.use(auth.router);

io.use((socket, next) => {
  socket.data.userId = auth.userIdForSocket(socket);
  next();
});

// ─── Presence (signed-in players only; shown to their accepted friends) ───────
const onlineSockets = new Map(); // userId → Set(socketId)
const INVITE_COOLDOWN_MS = 20 * 1000;

function trackPresence(socket) {
  const userId = socket.data.userId;
  if (!userId) return;
  if (!onlineSockets.has(userId)) onlineSockets.set(userId, new Set());
  onlineSockets.get(userId).add(socket.id);
  socket.on('disconnect', () => {
    const set = onlineSockets.get(userId);
    if (!set) return;
    set.delete(socket.id);
    if (!set.size) onlineSockets.delete(userId);
  });
}

/** What a friend may see: online or not, and roughly what they're doing. A table
 * code is shared only when they're in a lobby with open seats (so friends can join). */
function presenceOf(userId) {
  const sockets = onlineSockets.get(userId);
  if (!sockets || !sockets.size) return { online: false, activity: 'offline' };
  let best = { online: true, activity: 'idle' };
  for (const socketId of sockets) {
    const info = clients.get(socketId);
    const game = info && rooms.get(info.roomId);
    if (!game) continue;
    const phases = getPhases(game);
    if (info.isSpectator) {
      if (best.activity === 'idle') best = { online: true, activity: 'watching', gameType: game.gameType };
      continue;
    }
    if (game.phase === phases.WAITING) {
      const open = game.players.filter((p) => p === null).length;
      return { online: true, activity: 'lobby', gameType: game.gameType, table: open ? game.roomId : null, openSeats: open };
    }
    best = { online: true, activity: 'playing', gameType: game.gameType };
  }
  return best;
}

// ─── Invite links ─────────────────────────────────────────────────────────────
// /t/ABC123 serves the app, which shows a "join this table" screen for that code.
app.get('/t/:code', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

/** What an invite link shows before you join: whose table, which game, open seats. */
app.get('/api/rooms/:code', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const game = rooms.get(String(req.params.code || '').toUpperCase());
  if (!game) return res.status(404).json({ error: 'not_found' });
  const phases = getPhases(game);
  const host = game.players.find((p) => p && p.id === game._hostId);
  res.json({
    roomId: game.roomId,
    gameType: game.gameType,
    status: game.phase === phases.WAITING ? 'waiting' : (game.phase === phases.GAME_OVER ? 'over' : 'playing'),
    hostName: host ? host.name : null,
    openSeats: game.players.filter((p) => p === null).length,
    playerCount: game.players.length,
    totalRounds: game.totalRounds,
    targetScore: game.targetScore,
    turnSeconds: Math.round(turnMs(game) / 1000),
    aiSpeed: game._aiSpeed,
  });
});

// ─── Seats, accounts and hosts ────────────────────────────────────────────────
function setSeatUser(game, seat, userId) {
  // Kept off `game.players`, which is broadcast to every client as-is.
  if (!game._seatUserIds) game._seatUserIds = game.players.map(() => null);
  game._seatUserIds[seat] = userId || null;
}

function seatUserId(game, seat) {
  return (game._seatUserIds && game._seatUserIds[seat]) || null;
}

function hostSeat(game) {
  const seat = game.players.findIndex((p) => p && !p.isBot && p.id === game._hostId);
  return seat === -1 ? null : seat;
}

function isHost(socket, game) {
  return game._hostId === socket.id;
}

/** When the host goes, the next human at the table takes over host controls. */
function handOffHost(game) {
  const next = game.players.find((p) => p && !p.isBot && io.sockets.sockets.has(p.id));
  game._hostId = next ? next.id : null;
}

function makeBot(game, seat) {
  const usedNames = new Set(game.players.filter(Boolean).map((p) => p.name));
  const usedAvatars = new Set(game.players.filter(Boolean).map((p) => p.avatar));
  const name = BOT_NAMES.find((n) => !usedNames.has(n)) || `AI ${seat + 1}`;
  const avatar = Object.keys(ALLOWED_AVATARS).find((a) => !usedAvatars.has(a)) || DEFAULT_AVATAR;
  return { id: `bot_${seat}`, name, avatar, avatarEmoji: ALLOWED_AVATARS[avatar], isBot: true };
}

function makeHuman(socket, name, avatarId) {
  return { id: socket.id, name, avatar: avatarId, avatarEmoji: ALLOWED_AVATARS[avatarId], isBot: false };
}

/** Credits each signed-in player still at the table when the match ends (a seat a
 * bot took over and kept doesn't count). Teams are seats 0+2 vs 1+3. */
function recordGameResults(game, outcome) {
  if (game._resultsRecorded) return;
  game._resultsRecorded = true;
  if (SOLO_GAMES.has(game.gameType)) return recordSoloResults(game, outcome);
  const { winningTeam, scores } = outcome;
  const outcomes = new Map(); // userId → entry (one per account, even if seated twice)
  const signedIn = game.players
    .map((player, seat) => (player && !player.isBot ? seatUserId(game, seat) : null))
    .filter(Boolean);
  game.players.forEach((player, seat) => {
    const userId = seatUserId(game, seat);
    if (!userId || !player || player.isBot || outcomes.has(userId)) return;
    const team = seat % 2;
    const draw = winningTeam === null || winningTeam === undefined;
    const partner = game.players[(seat + 2) % 4];
    const opponents = [game.players[(seat + 1) % 4], game.players[(seat + 3) % 4]];
    outcomes.set(userId, {
      won: !draw && team === winningTeam,
      draw,
      score: [scores[team], scores[1 - team]],
      partner: partner ? partner.name : null,
      opponents: opponents.filter(Boolean).map((p) => p.name),
      coPlayers: signedIn.filter((id) => id !== userId),
    });
  });
  for (const [userId, entry] of outcomes) auth.recordGameResult(userId, game.gameType, entry.won, entry);
}

/** Every player for themselves: the best score wins outright (lowest, or highest in Teen
 * Do Paanch); a tie for best is a draw for those tied. */
function recordSoloResults(game, outcome) {
  const best = getEngine(game).SCORE_ORDER === 'high' ? Math.max : Math.min;
  const winners = outcome.winningSeats || [];
  const scores = outcome.scores || [];
  const seen = new Set();
  const signedIn = game.players
    .map((player, seat) => (player && !player.isBot ? seatUserId(game, seat) : null))
    .filter(Boolean);
  game.players.forEach((player, seat) => {
    const userId = seatUserId(game, seat);
    if (!userId || !player || player.isBot || seen.has(userId)) return;
    seen.add(userId);
    const others = game.players.map((_, s) => s).filter((s) => s !== seat);
    const won = winners.length === 1 && winners[0] === seat;
    const draw = winners.length > 1 && winners.includes(seat);
    auth.recordGameResult(userId, game.gameType, won, {
      won,
      draw,
      score: [scores[seat], best(...others.map((s) => scores[s]))],
      partner: null,
      opponents: others.map((s) => game.players[s]).filter(Boolean).map((p) => p.name),
      coPlayers: signedIn.filter((id) => id !== userId),
    });
  });
}

function finishGame(game, outcome) {
  game._endedAt = Date.now();
  io.to(game.roomId).emit('gameOver', {
    winningTeam: outcome.winningTeam,
    winningSeats: outcome.winningSeats || null,
    scores: outcome.scores,
  });
  recordGameResults(game, outcome);
}

function botDelay(game, actor) {
  return baseBotDelay(game, actor) * aiPace(game);
}

function baseBotDelay(game, actor) {
  if (game.phase === 'bidding') {
    return BOT_BID_MS_MIN + Math.random() * (BOT_BID_MS_MAX - BOT_BID_MS_MIN);
  }
  // Badam Satti has a move for every card in the deck (and passes): a little quicker,
  // and a forced pass quicker still. A Cabo turn (discard and draw) needs longer to follow.
  if (game.gameType === 'badam') {
    if (!badamEngine.getLegalCards(game, actor).length) return 1200;
    return 1700 + Math.random() * 900;
  }
  if (game.gameType === 'cabo') return 2800 + Math.random() * 1400;
  return BOT_PLAY_MS_MIN + Math.random() * (BOT_PLAY_MS_MAX - BOT_PLAY_MS_MIN);
}

function normalizeGameType(gameType) {
  return Object.prototype.hasOwnProperty.call(ENGINES, gameType) ? gameType : 'judgement';
}

function getEngine(typeOrGame) {
  const type = typeof typeOrGame === 'string'
    ? normalizeGameType(typeOrGame)
    : normalizeGameType(typeOrGame && typeOrGame.gameType);
  return ENGINES[type];
}

function getPhases(game) {
  return getEngine(game).GAME_PHASES;
}

function createGameByType(roomId, gameType, options = {}) {
  const game = getEngine(gameType).createGame(roomId, {
    totalRounds: options.totalRounds,
    targetScore: options.targetScore,
    playerCount: options.playerCount,
  });
  const seconds = Number(options.turnSeconds);
  // A practice table may have no time limit (0): nobody else is waiting on you.
  if (seconds === 0 && options.practice) game._turnMs = 0;
  else game._turnMs = (TURN_SECONDS_OPTIONS.includes(seconds) ? seconds : DEFAULT_TURN_SECONDS) * 1000;
  game._aiSpeed = Object.prototype.hasOwnProperty.call(AI_SPEEDS, options.aiSpeed) ? options.aiSpeed : (options.practice ? 'relaxed' : 'normal');
  return game;
}

function turnMs(game) {
  return game._turnMs ?? DEFAULT_TURN_SECONDS * 1000;
}

const isUntimed = (game) => game._turnMs === 0;
const aiPace = (game) => AI_SPEEDS[game._aiSpeed] || 1;

function dealRoundForGame(game) {
  game._roundReady = new Set();
  game._undo = [];
  return getEngine(game).dealRound(game);
}

// ─── Practice comforts: undo and "suggest a move" ────────────────────────────
// Before each move a practice player makes, the game is snapshotted; Undo puts the
// table back to just before your last move (taking back the AI moves since then).
const UNDO_LIMIT = 15;

function snapshotGame(game) {
  return structuredClone(Object.fromEntries(Object.entries(game).filter(([k]) => !k.startsWith('_'))));
}

/** Runs a player's move, remembering the table first on practice tables. */
function withUndo(game, seat, move) {
  const human = game._practice && game.players[seat] && !game.players[seat].isBot;
  if (human) {
    game._undo = game._undo || [];
    game._undo.push(snapshotGame(game));
    if (game._undo.length > UNDO_LIMIT) game._undo.shift();
  }
  const result = move();
  if (human && result && result.error) game._undo.pop();
  return result;
}

function canUndo(game, seat) {
  const phases = getPhases(game);
  return Boolean(game._practice && seat !== null && seat !== undefined && game._undo && game._undo.length
    && game.phase !== phases.ROUND_END && game.phase !== phases.GAME_OVER);
}

function undoLastMove(game) {
  const snap = game._undo.pop();
  for (const [key, value] of Object.entries(snap)) game[key] = value;
  game._gen = (game._gen || 0) + 1; // pending timers from before the undo stand down
  game._hint = null;
  clearTurnTimer(game.roomId);
  scheduleTurnTimer(game);
  broadcastState(game);
  scheduleBot(game);
}

/** What the AI would do in this seat's place right now. */
function suggestMove(game, seat) {
  const engine = getEngine(game);
  const phases = getPhases(game);
  if (engine.applyAction) return { action: botAction(game, seat) };
  // The AI samples possible deals, so reuse the hint already shown for this turn.
  const hint = practiceHint(game, seat);
  if (hint && hint.bid !== undefined && hint.bid !== null) return { bid: hint.bid };
  if (hint && hint.trump) return { suit: hint.trump };
  if (hint && hint.pass) return { pass: hint.pass };
  if (phases.PASSING && game.phase === phases.PASSING) return { pass: botPass(game, seat) };
  if (game.phase === phases.BIDDING) return { bid: botBid(game, seat) };
  if (game.phase === phases.TRUMP_SELECTION) return { suit: botChooseTrump(game, seat) };
  if (game.phase === phases.PLAYING) return { cardId: botChooseCard(game, game.currentSeat) };
  return null;
}

function placeBidForGame(game, seat, bid) {
  const engine = getEngine(game);
  if (!engine.placeBid) return { error: 'There is no bidding in this game' };
  return engine.placeBid(game, seat, bid);
}

function chooseTrumpForGame(game, seat, suit) {
  const engine = getEngine(game);
  if (!engine.chooseTrump) return { error: 'Trump selection is not available' };
  return engine.chooseTrump(game, seat, suit);
}

function playCardForGame(game, seat, cardId) {
  const engine = getEngine(game);
  if (!engine.playCard) return { error: 'Make your move with the buttons on the table' };
  return engine.playCard(game, seat, cardId);
}

/** Games played through moves (Badam Satti, Cabo, Teen Do Paanch). */
function applyActionForGame(game, seat, action) {
  const engine = getEngine(game);
  if (!engine.applyAction) return { error: 'That move isn\'t part of this game' };
  if (!action || typeof action !== 'object') return { error: 'Unknown move' };
  return engine.applyAction(game, seat, action);
}

function advanceAfterTrickPauseForGame(game) {
  return getEngine(game).advanceAfterTrickPause(game);
}

function advanceAfterBiddingPauseForGame(game) {
  const engine = getEngine(game);
  if (!engine.advanceAfterBiddingPause) return null;
  return engine.advanceAfterBiddingPause(game);
}

function passCardsForGame(game, seat, cardIds) {
  const engine = getEngine(game);
  if (!engine.passCards) return { error: 'There is no passing in this game' };
  return engine.passCards(game, seat, cardIds);
}

/** The seat that must act now. In Bridge the declarer acts for the dummy. */
function actorSeat(game) {
  const engine = getEngine(game);
  return engine.actorSeat ? engine.actorSeat(game) : game.currentSeat;
}

/** Everyone who may act now: one seat, or every seat still to pass in Hearts. */
function pendingActors(game) {
  const engine = getEngine(game);
  if (engine.pendingSeats && game.phase === engine.GAME_PHASES.PASSING) return engine.pendingSeats(game);
  const seat = actorSeat(game);
  return seat === null || seat === undefined ? [] : [seat];
}

/**
 * Makes the move for `actor` (an AI seat, or a player whose clock ran out).
 * Timed-out humans get the documented defaults; everything else asks the AI.
 */
function autoAct(game, actor, { timedOut = false } = {}) {
  const phases = getPhases(game);
  // Move-based games: the AI makes the move (a timed-out player gets the AI's choice too).
  if (getEngine(game).applyAction) return applyActionForGame(game, actor, botAction(game, actor));
  if (game.phase === phases.PASSING) return passCardsForGame(game, actor, botPass(game, actor));
  if (game.phase === phases.BIDDING) {
    let bid;
    if (timedOut && game.gameType === 'judgement') bid = 6;
    else if (timedOut && game.gameType === 'bridge') bid = 'P';
    else bid = botBid(game, game.currentSeat);
    return placeBidForGame(game, game.currentSeat, bid);
  }
  if (game.phase === phases.TRUMP_SELECTION) {
    return chooseTrumpForGame(game, game.currentSeat, timedOut ? 'spades' : botChooseTrump(game, game.currentSeat));
  }
  if (game.phase === phases.PLAYING) {
    const seat = game.currentSeat; // the dummy's seat when the declarer plays it
    return playCardForGame(game, seat, botChooseCard(game, seat));
  }
  return null;
}

/** The engine's per-viewer state plus table-level details the client needs. */
function publicState(game, seat) {
  const state = getEngine(game).getPublicState(game, seat);
  state.hostSeat = hostSeat(game);
  state.turnSeconds = Math.round(turnMs(game) / 1000);
  state.aiSpeed = game._aiSpeed;
  state.canUndo = canUndo(game, seat);
  state.isPractice = Boolean(game._practice);
  state.readySeats = game._roundReady ? [...game._roundReady] : [];
  state.nextRoundAt = game.phase === getPhases(game).ROUND_END && game._nextRoundTimer ? game._nextRoundAt : null;
  state.hint = practiceHint(game, seat);
  state.soloGame = SOLO_GAMES.has(game.gameType);
  return state;
}

/** Practice tables (one human, three AI) suggest a bid and a trump to learn from. */
function practiceHint(game, seat) {
  if (!game._practice || seat === null || seat === undefined) return null;
  const phases = getPhases(game);
  const passing = phases.PASSING && game.phase === phases.PASSING;
  if (!passing && game.phase !== phases.BIDDING && game.phase !== phases.TRUMP_SELECTION) return null;
  if (!pendingActors(game).includes(seat)) return null;
  // The AI samples possible deals, so compute each hint once per turn and reuse it.
  const key = `${game.roundNumber}|${game.phase}|${seat}|${(game.auction || []).length}`;
  if (game._hint && game._hint.key === key) return game._hint.value;
  let value = null;
  try {
    if (passing) value = { pass: botPass(game, seat) };
    else if (game.phase === phases.BIDDING) value = { bid: botBid(game, seat) };
    else value = { trump: botChooseTrump(game, seat) };
  } catch (_) {
    value = null;
  }
  game._hint = { key, value };
  return value;
}

function getTurnTimeoutMs(game) {
  const phases = getPhases(game);
  if (game.phase === phases.BIDDING || game.phase === phases.TRUMP_SELECTION || (phases.PASSING && game.phase === phases.PASSING)) {
    return Math.max(MIN_BIDDING_TURN_MS, turnMs(game));
  }
  return turnMs(game);
}

function isActionPhase(game) {
  const engine = getEngine(game);
  if (engine.ACTION_PHASES) return engine.ACTION_PHASES.includes(game.phase);
  const phases = engine.GAME_PHASES;
  return game.phase === phases.BIDDING || game.phase === phases.PLAYING || game.phase === phases.TRUMP_SELECTION;
}

function startGame(game) {
  dealRoundForGame(game);
  scheduleTurnTimer(game);
  broadcastState(game);
  scheduleBot(game);
}

// ─── Utilities ────────────────────────────────────────────────────────────────
function broadcastState(game) {
  // Send each human player their personalised state
  for (const [socketId, info] of clients) {
    if (info.roomId !== game.roomId) continue;
    const socket = io.sockets.sockets.get(socketId);
    if (!socket) continue;
    const seat = info.isSpectator ? null : info.seat;
    socket.emit('gameState', publicState(game, seat));
  }
}

function makeRoomId() {
  // No 0/O or 1/I, so codes read cleanly when shared aloud.
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id;
  do {
    id = Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
  } while (rooms.has(id));
  return id;
}

function normalizeAvatar(avatarId) {
  if (typeof avatarId !== 'string') return DEFAULT_AVATAR;
  return ALLOWED_AVATARS[avatarId] ? avatarId : DEFAULT_AVATAR;
}

function clearTurnTimer(roomId) {
  const t = turnTimers.get(roomId);
  if (t) {
    clearTimeout(t);
    turnTimers.delete(roomId);
  }
}

function scheduleTurnTimer(game) {
  clearTurnTimer(game.roomId);
  if (!isActionPhase(game) || isUntimed(game)) {
    game.turnDeadlineTs = null;
    return;
  }

  const timeoutMs = getTurnTimeoutMs(game);
  game.turnDurationMs = timeoutMs;
  game.turnDeadlineTs = Date.now() + timeoutMs;
  const deadlineSnapshot = game.turnDeadlineTs;

  const handle = setTimeout(() => {
    if (rooms.get(game.roomId) !== game) return;
    if (game.turnDeadlineTs !== deadlineSnapshot) return;
    if (!isActionPhase(game)) return;

    // Everyone still to act gets the default move (in Hearts, all unpassed seats).
    let result = null;
    for (const actor of pendingActors(game)) {
      const r = autoAct(game, actor, { timedOut: true });
      if (r && !r.error) result = r;
    }
    if (!result) return;

    broadcastState(game);
    if (result && !result.error) {
      handleActionResult(game, result);
    }
  }, timeoutMs + 20);

  turnTimers.set(game.roomId, handle);
}

/** After a round ends: wait ROUND_PAUSE_MS, or less if every human taps Ready. */
function scheduleNextRound(game) {
  clearTimeout(game._nextRoundTimer);
  game._roundReady = new Set();
  game._nextRoundAt = Date.now() + ROUND_PAUSE_MS;
  game._nextRoundTimer = setTimeout(() => dealNextRound(game), ROUND_PAUSE_MS);
}

function dealNextRound(game) {
  clearTimeout(game._nextRoundTimer);
  game._nextRoundTimer = null;
  if (rooms.get(game.roomId) !== game) return;
  if (game.phase !== getPhases(game).ROUND_END) return;
  startGame(game);
}

function handleActionResult(game, result) {
  if (result && result.biddingComplete) {
    clearTurnTimer(game.roomId);
    // Show a live countdown during the pause so the clock drains on clients
    game.turnDeadlineTs = Date.now() + BIDDING_PAUSE_MS;
    game.turnDurationMs = BIDDING_PAUSE_MS;
    broadcastState(game);
    const gen = game._gen;
    setTimeout(() => {
      if (rooms.get(game.roomId) !== game || game._gen !== gen) return;
      if (game.phase !== 'bidding_pause') return;
      advanceAfterBiddingPauseForGame(game);
      // Start the trump timer first, so the state clients receive carries its deadline.
      scheduleTurnTimer(game);
      broadcastState(game);
      scheduleBot(game);
    }, BIDDING_PAUSE_MS);
    return;
  }

  if (result && result.trickComplete) {
    clearTurnTimer(game.roomId);
    game.turnDeadlineTs = null;
    const gen = game._gen;
    setTimeout(() => {
      if (rooms.get(game.roomId) !== game || game._gen !== gen) return;
      const advance = advanceAfterTrickPauseForGame(game);
      broadcastState(game);

      if (advance && advance.roundEnd) {
        clearTurnTimer(game.roomId);
        if (advance.gameOver) {
          finishGame(game, advance);
          return;
        }
        scheduleNextRound(game);
        broadcastState(game);
        return;
      }

      scheduleTurnTimer(game);
      broadcastState(game);
      scheduleBot(game);
    }, game._aiSpeed === 'quick' ? 1800 : TRICK_PAUSE_MS);
    return;
  }

  if (result && result.roundEnd) {
    clearTurnTimer(game.roomId);
    game.turnDeadlineTs = null;
    if (result.gameOver) {
      finishGame(game, result);
    } else {
      scheduleNextRound(game);
      broadcastState(game);
    }
    return;
  }

  scheduleTurnTimer(game);
  broadcastState(game);
  scheduleBot(game);
}

// ─── Bot Scheduler ────────────────────────────────────────────────────────────
function scheduleBot(game) {
  // Only act in phases that require action
  if (!isActionPhase(game)) return;
  for (const actor of pendingActors(game)) {
    const player = game.players[actor];
    if (!player || !player.isBot) continue;
    const phase = game.phase;
    const turn = game.currentSeat;
    const gen = game._gen;
    setTimeout(() => {
      // Re-validate; a human may have acted in between, a rematch replaced the game, or
      // the player undid a move
      if (rooms.get(game.roomId) !== game || game._gen !== gen) return;
      if (game.phase !== phase || game.currentSeat !== turn) return;
      if (!pendingActors(game).includes(actor)) return;
      const current = game.players[actor];
      if (!current || !current.isBot) return;
      const result = autoAct(game, actor);
      if (result && !result.error) {
        broadcastState(game);
        handleActionResult(game, result);
      }
    }, botDelay(game, actor));
  }
}

/**
 * Takes a player out of their seat.
 *  - permanent (they pressed Leave): the seat is freed (before the game) or handed to
 *    an AI for good, and their account no longer owns it.
 *  - not permanent (connection dropped): an AI plays for them, remembering who they
 *    were, so reconnecting gives the seat back.
 */
function vacateSeat(socket, { permanent }) {
  const info = clients.get(socket.id);
  if (!info) return;
  const game = rooms.get(info.roomId);
  clients.delete(socket.id);
  socket.leave(info.roomId);
  if (!game) return;

  if (!info.isSpectator && game.players[info.seat] && game.players[info.seat].id === socket.id) {
    const phases = getPhases(game);
    const seat = info.seat;
    if (game.phase === phases.WAITING) {
      game.players[seat] = null;
      setSeatUser(game, seat, null);
    } else {
      const leaving = game.players[seat];
      const bot = makeBot(game, seat);
      if (!permanent) {
        bot._originalName = leaving.name;
        bot._originalAvatar = leaving.avatar;
      } else {
        setSeatUser(game, seat, null);
      }
      game.players[seat] = bot;
      game._roundReady && game._roundReady.delete(seat);
    }
    if (game._hostId === socket.id) handOffHost(game);
    broadcastState(game);
    scheduleBot(game);
    maybeAllReady(game);
  }

  if (isActionPhase(game)) scheduleTurnTimer(game);
}

/** Humans still seated (with a live connection) — the ones a "Ready" vote waits for. */
function humanSeats(game) {
  return game.players
    .map((p, seat) => (p && !p.isBot && io.sockets.sockets.has(p.id) ? seat : null))
    .filter((s) => s !== null);
}

function maybeAllReady(game) {
  if (!game._roundReady || game.phase !== getPhases(game).ROUND_END || !game._nextRoundTimer) return;
  const humans = humanSeats(game);
  if (humans.length && humans.every((s) => game._roundReady.has(s))) dealNextRound(game);
}

/** Same players, fresh match. `swapPartners` trades seats 1 and 2 so the teams change. */
function startRematch(game, swapPartners) {
  const seats = game.players.map((_, s) => s);
  // new seat i ← old seat order[i]; partners can only swap at a four-seat team table
  const order = swapPartners && seats.length === 4 && !SOLO_GAMES.has(game.gameType) ? [0, 2, 1, 3] : seats;
  const fresh = createGameByType(game.roomId, game.gameType, {
    totalRounds: game.totalRounds,
    targetScore: game.targetScore,
    playerCount: game.players.length,
    turnSeconds: turnMs(game) / 1000,
    aiSpeed: game._aiSpeed,
    practice: game._practice,
  });
  fresh._hostId = game._hostId;
  fresh._practice = game._practice;
  fresh.players = order.map((old) => (game.players[old] ? { ...game.players[old] } : null));
  fresh._seatUserIds = order.map((old) => seatUserId(game, old));
  for (let seat = 0; seat < fresh.players.length; seat++) {
    if (!fresh.players[seat]) fresh.players[seat] = makeBot(fresh, seat);
    if (fresh.players[seat].isBot) fresh.players[seat].id = `bot_${seat}`;
  }
  for (const info of clients.values()) {
    if (info.roomId === game.roomId && !info.isSpectator) info.seat = order.indexOf(info.seat);
  }
  clearTurnTimer(game.roomId);
  clearTimeout(game._nextRoundTimer);
  rooms.set(game.roomId, fresh);
  startGame(fresh);
  return fresh;
}

function roomForSocket(socket) {
  const info = clients.get(socket.id);
  if (!info) return {};
  return { info, game: rooms.get(info.roomId) };
}

const reply = (cb, payload) => typeof cb === 'function' && cb(payload);
const isSeat = (game, seat) => Number.isInteger(seat) && seat >= 0 && seat < game.players.length;

// ─── Socket Events ────────────────────────────────────────────────────────────
io.on('connection', (socket) => {
  console.log(`[+] Connected: ${socket.id}`);
  trackPresence(socket);

  // ── Create Room ──────────────────────────────────────────────────────────
  // practice: AI players fill the other seats and the game starts straight away.
  socket.on('createRoom', ({ playerName, gameType, totalRounds, targetScore, playerCount, avatar, turnSeconds, aiSpeed, practice } = {}, cb) => {
    if (clients.has(socket.id)) vacateSeat(socket, { permanent: true });
    const roomId = makeRoomId();
    const selectedGameType = normalizeGameType(gameType);
    const game   = createGameByType(roomId, selectedGameType, { totalRounds, targetScore, playerCount, turnSeconds, aiSpeed, practice: Boolean(practice) });
    rooms.set(roomId, game);

    const name   = sanitize(playerName) || 'Player';
    game.players[0] = makeHuman(socket, name, normalizeAvatar(avatar));
    setSeatUser(game, 0, socket.data.userId);
    game._hostId = socket.id;
    clients.set(socket.id, { roomId, seat: 0, name, isSpectator: false });
    socket.join(roomId);

    if (practice) {
      game._practice = true;
      for (let s = 1; s < game.players.length; s++) game.players[s] = makeBot(game, s);
    }
    reply(cb, { ok: true, roomId, seat: 0 });
    if (practice) startGame(game);
    else broadcastState(game);
    console.log(`[Room] ${roomId} created by ${name} (${selectedGameType}${practice ? ', practice' : ''})`);
  });

  // ── Join Room ────────────────────────────────────────────────────────────
  socket.on('joinRoom', ({ roomId, playerName, avatar } = {}, cb) => {
    const id   = String(roomId || '').toUpperCase();
    const game = rooms.get(id);
    if (!game) return reply(cb, { error: "We couldn't find that table. Check the code, or ask for a new link." });
    const phases = getPhases(game);
    if (game.phase !== phases.WAITING) return reply(cb, { error: 'That game has already started. You can watch it instead.' });

    const freeSeat = game.players.findIndex(p => p === null);
    if (freeSeat === -1) return reply(cb, { error: 'That table is full. You can watch it instead.' });
    if (clients.has(socket.id)) vacateSeat(socket, { permanent: true });

    const name = sanitize(playerName) || 'Player';
    game.players[freeSeat] = makeHuman(socket, name, normalizeAvatar(avatar));
    setSeatUser(game, freeSeat, socket.data.userId);
    if (!game._hostId) game._hostId = socket.id;
    clients.set(socket.id, { roomId: id, seat: freeSeat, name, isSpectator: false });

    socket.join(id);
    reply(cb, { ok: true, roomId: id, seat: freeSeat });
    broadcastState(game);
    console.log(`[Room] ${name} joined ${id} as seat ${freeSeat}`);
  });

  // ── Watch Room (Spectator) ───────────────────────────────────────────────
  socket.on('watchRoom', ({ roomId } = {}, cb) => {
    const id   = String(roomId || '').toUpperCase();
    const game = rooms.get(id);
    if (!game) return reply(cb, { error: "We couldn't find that table." });
    if (clients.has(socket.id)) vacateSeat(socket, { permanent: true });

    clients.set(socket.id, { roomId: id, seat: null, name: 'Spectator', isSpectator: true });
    socket.join(id);
    reply(cb, { ok: true, roomId: id });
    socket.emit('gameState', publicState(game, null));
    console.log(`[Room] Spectator watching ${id}`);
  });

  // ── Start Simulation (all bots) ──────────────────────────────────────────
  socket.on('startSimulation', ({ gameType, totalRounds, targetScore, playerCount, aiSpeed } = {}, cb) => {
    if (clients.has(socket.id)) vacateSeat(socket, { permanent: true });
    const newId = makeRoomId();
    const game = createGameByType(newId, normalizeGameType(gameType), { totalRounds, targetScore, playerCount, aiSpeed });
    rooms.set(newId, game);
    for (let s = 0; s < game.players.length; s++) game.players[s] = makeBot(game, s);
    clients.set(socket.id, { roomId: newId, seat: null, name: 'Spectator', isSpectator: true });
    socket.join(newId);
    reply(cb, { ok: true, roomId: newId });
    startGame(game);
    console.log(`[Sim] Simulation started in room ${newId}`);
  });

  // ── Waiting room: move seat, add/remove AI, fill, start ─────────────────
  socket.on('changeSeat', ({ seat } = {}, cb) => {
    const { info, game } = roomForSocket(socket);
    if (!game || info.isSpectator) return reply(cb, { error: 'Not at a table' });
    if (game.phase !== getPhases(game).WAITING) return reply(cb, { error: 'Seats are locked once the game starts' });
    if (!isSeat(game, seat) || game.players[seat]) return reply(cb, { error: 'That seat is taken' });

    game.players[seat] = game.players[info.seat];
    game.players[info.seat] = null;
    setSeatUser(game, seat, seatUserId(game, info.seat));
    setSeatUser(game, info.seat, null);
    info.seat = seat;
    reply(cb, { ok: true, seat });
    broadcastState(game);
  });

  socket.on('addBot', ({ seat } = {}, cb) => {
    const { game } = roomForSocket(socket);
    if (!game || !isHost(socket, game)) return reply(cb, { error: 'Only the host can add AI players' });
    if (game.phase !== getPhases(game).WAITING) return reply(cb, { error: 'The game has already started' });
    if (!isSeat(game, seat) || game.players[seat]) return reply(cb, { error: 'That seat is taken' });
    game.players[seat] = makeBot(game, seat);
    reply(cb, { ok: true });
    broadcastState(game);
  });

  socket.on('removeBot', ({ seat } = {}, cb) => {
    const { game } = roomForSocket(socket);
    if (!game || !isHost(socket, game)) return reply(cb, { error: 'Only the host can remove AI players' });
    if (game.phase !== getPhases(game).WAITING) return reply(cb, { error: 'The game has already started' });
    if (!isSeat(game, seat) || !game.players[seat] || !game.players[seat].isBot) return reply(cb, { error: 'No AI player in that seat' });
    game.players[seat] = null;
    reply(cb, { ok: true });
    broadcastState(game);
  });

  socket.on('fillBots', (_payload, cb) => {
    const { game } = roomForSocket(socket);
    if (!game || !isHost(socket, game)) return reply(cb, { error: 'Only the host can add AI players' });
    if (game.phase !== getPhases(game).WAITING) return reply(cb, { error: 'The game has already started' });
    for (let s = 0; s < game.players.length; s++) if (!game.players[s]) game.players[s] = makeBot(game, s);
    reply(cb, { ok: true });
    broadcastState(game);
  });

  socket.on('startGame', (_payload, cb) => {
    const { game } = roomForSocket(socket);
    if (!game) return reply(cb, { error: 'Not at a table' });
    if (!isHost(socket, game)) return reply(cb, { error: 'Only the host can start the game' });
    if (game.phase !== getPhases(game).WAITING) return reply(cb, { error: 'The game has already started' });
    if (game.players.some(p => p === null)) return reply(cb, { error: 'Fill every seat first (add AI players if you need to)' });
    startGame(game);
    reply(cb, { ok: true });
    console.log(`[Room] Game started in ${game.roomId}`);
  });

  // ── Place Bid ────────────────────────────────────────────────────────────
  socket.on('placeBid', ({ bid } = {}, cb) => {
    const { info, game } = roomForSocket(socket);
    if (!game || info.isSpectator) return reply(cb, { error: 'Not a player' });
    const result = withUndo(game, info.seat, () => placeBidForGame(game, info.seat, bid));
    if (result.error) return reply(cb, result);
    broadcastState(game);
    reply(cb, { ok: true });
    handleActionResult(game, result);
  });

  // ── Choose Trump ─────────────────────────────────────────────────────────
  socket.on('chooseTrump', ({ suit } = {}, cb) => {
    const { info, game } = roomForSocket(socket);
    if (!game || info.isSpectator) return reply(cb, { error: 'Not a player' });
    const result = withUndo(game, info.seat, () => chooseTrumpForGame(game, info.seat, suit));
    if (result.error) return reply(cb, result);
    broadcastState(game);
    reply(cb, { ok: true });
    handleActionResult(game, result);
  });

  // ── Pass Cards (Hearts) ──────────────────────────────────────────────────
  socket.on('passCards', ({ cardIds } = {}, cb) => {
    const { info, game } = roomForSocket(socket);
    if (!game || info.isSpectator) return reply(cb, { error: 'Not a player' });
    const result = withUndo(game, info.seat, () => passCardsForGame(game, info.seat, cardIds));
    if (result.error) return reply(cb, result);
    broadcastState(game);
    reply(cb, { ok: true });
    handleActionResult(game, result);
  });

  // ── Play Card ────────────────────────────────────────────────────────────
  // In Bridge the declarer plays the dummy's cards, and the dummy's owner can't.
  socket.on('playCard', ({ cardId } = {}, cb) => {
    const { info, game } = roomForSocket(socket);
    if (!game || info.isSpectator) return reply(cb, { error: 'Not a player' });
    const engine = getEngine(game);
    if (game.phase === getPhases(game).PLAYING && actorSeat(game) !== info.seat) {
      const dummyTurn = engine.controllerOf && engine.controllerOf(game, game.currentSeat) !== game.currentSeat && game.currentSeat === info.seat;
      return reply(cb, { error: dummyTurn ? 'Your partner, the declarer, plays the dummy.' : 'Not your turn' });
    }
    const playSeat = engine.playSeatFor ? engine.playSeatFor(game, info.seat) : info.seat;
    const result = withUndo(game, info.seat, () => playCardForGame(game, playSeat, cardId));
    if (result.error) return reply(cb, result);
    broadcastState(game);
    reply(cb, { ok: true });
    handleActionResult(game, result);
  });

  // ── A move in Badam Satti, Cabo or Teen Do Paanch ───────────────────────
  // { type: 'play', cardId } | { type: 'pass' } | { type: 'discard', cardIds, take } |
  // { type: 'cabo' } | { type: 'trump', suit } | { type: 'pull', cardId }
  socket.on('gameAction', (action, cb) => {
    const { info, game } = roomForSocket(socket);
    if (!game || info.isSpectator) return reply(cb, { error: 'Not a player' });
    const result = withUndo(game, info.seat, () => applyActionForGame(game, info.seat, action));
    if (result.error) return reply(cb, result);
    broadcastState(game);
    reply(cb, { ok: true });
    handleActionResult(game, result);
  });

  // ── Practice: take back your last move, or ask what the AI would do ─────
  socket.on('undo', (_payload, cb) => {
    const { info, game } = roomForSocket(socket);
    if (!game || info.isSpectator) return reply(cb, { error: 'Not a player' });
    if (!canUndo(game, info.seat)) return reply(cb, { error: 'Nothing to undo' });
    undoLastMove(game);
    reply(cb, { ok: true });
  });

  socket.on('suggestMove', (_payload, cb) => {
    const { info, game } = roomForSocket(socket);
    if (!game || info.isSpectator) return reply(cb, { error: 'Not a player' });
    if (!game._practice) return reply(cb, { error: 'Suggestions are for practice tables' });
    if (!isActionPhase(game) || !pendingActors(game).includes(info.seat)) return reply(cb, { error: 'Wait for your turn' });
    try {
      reply(cb, { ok: true, suggestion: suggestMove(game, info.seat) });
    } catch (err) {
      console.error('[suggest] failed:', err.message);
      reply(cb, { error: 'No suggestion right now' });
    }
  });

  // ── Ready for the next round (skips the rest of the round-end pause) ────
  socket.on('readyNextRound', (_payload, cb) => {
    const { info, game } = roomForSocket(socket);
    if (!game || info.isSpectator) return reply(cb, { error: 'Not a player' });
    if (game.phase !== getPhases(game).ROUND_END || !game._roundReady) return reply(cb, { error: 'Not between rounds' });
    game._roundReady.add(info.seat);
    reply(cb, { ok: true });
    broadcastState(game);
    maybeAllReady(game);
  });

  // ── Rematch (same table, fresh match) ────────────────────────────────────
  socket.on('rematch', ({ swapPartners } = {}, cb) => {
    const { info, game } = roomForSocket(socket);
    if (!game || info.isSpectator) return reply(cb, { error: 'Only players can start a rematch' });
    if (game.phase !== getPhases(game).GAME_OVER) return reply(cb, { error: 'The match is still going' });
    const name = info.name;
    startRematch(game, Boolean(swapPartners));
    io.to(game.roomId).emit('rematchStarted', { by: name, swapped: Boolean(swapPartners) });
    reply(cb, { ok: true });
    console.log(`[Room] Rematch in ${game.roomId} by ${name}${swapPartners ? ' (partners swapped)' : ''}`);
  });

  // ── Invite a friend to this table (they must be an accepted friend, online) ─
  socket.on('inviteFriend', async ({ code } = {}, cb) => {
    try {
      const { info, game } = roomForSocket(socket);
      if (!socket.data.userId) return reply(cb, { error: 'Sign in to invite friends.' });
      if (!game || info.isSpectator) return reply(cb, { error: 'Join a table first.' });
      if (game.phase !== getPhases(game).WAITING) return reply(cb, { error: 'The game has already started.' });
      if (!game.players.some((p) => p === null)) return reply(cb, { error: 'Your table is full.' });

      const friend = await auth.friendByCode(socket.data.userId, code);
      if (!friend) return reply(cb, { error: 'You can only invite people on your friends list.' });
      const name = friend.displayName || 'Your friend';
      const sockets = onlineSockets.get(friend.id);
      if (!sockets || !sockets.size) return reply(cb, { error: `${name} is offline. Send them the invite link instead.` });
      if (game.players.some((p, s) => p && seatUserId(game, s) === friend.id)) return reply(cb, { error: `${name} is already at your table.` });

      if (!game._invites) game._invites = new Map();
      const last = game._invites.get(friend.id) || 0;
      if (Date.now() - last < INVITE_COOLDOWN_MS) return reply(cb, { error: `You just invited ${name}. Give them a moment.` });
      game._invites.set(friend.id, Date.now());

      const me = game.players[info.seat];
      const invite = {
        roomId: game.roomId,
        from: me.name,
        fromAvatar: me.avatar,
        gameType: game.gameType,
        totalRounds: game.totalRounds,
        targetScore: game.targetScore,
        playerCount: game.players.length,
        openSeats: game.players.filter((p) => p === null).length,
        at: Date.now(),
      };
      for (const socketId of sockets) io.to(socketId).emit('tableInvite', invite);
      reply(cb, { ok: true, name });
      console.log(`[Room] ${me.name} invited a friend to ${game.roomId}`);
    } catch (err) {
      console.error('[invite] failed:', err.message);
      reply(cb, { error: 'Could not send the invite. Try again.' });
    }
  });

  // ── Leave (for real: no automatic rejoin) ────────────────────────────────
  socket.on('leaveRoom', (_payload, cb) => {
    vacateSeat(socket, { permanent: true });
    reply(cb, { ok: true });
  });

  // ── Live Reactions & quick chat ──────────────────────────────────────────
  socket.on('sendReaction', ({ reaction, toSeat } = {}, cb) => {
    const { info, game } = roomForSocket(socket);
    if (!game) return reply(cb, { error: 'Not at a table' });
    if (!ALLOWED_REACTIONS.has(reaction)) return reply(cb, { error: 'Invalid reaction' });
    const target = isSeat(game, toSeat) && toSeat !== info.seat ? toSeat : null;
    io.to(info.roomId).emit('reactionEvent', {
      reaction,
      seat: info.isSpectator ? null : info.seat,
      toSeat: target,
      name: info.name || (info.isSpectator ? 'Spectator' : 'Player'),
      at: Date.now(),
    });
    reply(cb, { ok: true });
  });

  socket.on('sendPhrase', ({ phrase } = {}, cb) => {
    const { info, game } = roomForSocket(socket);
    if (!game || info.isSpectator) return reply(cb, { error: 'Only players can chat' });
    if (!ALLOWED_PHRASES.has(phrase)) return reply(cb, { error: 'Invalid phrase' });
    io.to(info.roomId).emit('phraseEvent', { phrase, seat: info.seat, name: info.name, at: Date.now() });
    reply(cb, { ok: true });
  });

  // ── Reconnect (restore socket after disconnect) ─────────────────────────
  socket.on('reconnectRoom', ({ roomId, playerName } = {}, cb) => {
    const id = String(roomId || '').toUpperCase();
    const game = rooms.get(id);
    if (!game) return reply(cb, { error: 'Room not found' });
    const phases = getPhases(game);
    if (game.phase === phases.GAME_OVER) return reply(cb, { error: 'Game already over' });

    const name = sanitize(playerName || '');
    const userId = socket.data.userId;
    // A seat bound to an account can only be reclaimed by that account; a guest seat
    // is matched by name, as before.
    const canClaim = (seat) => {
      const owner = seatUserId(game, seat);
      return !owner || owner === userId;
    };
    const findSeat = (match) => game.players.findIndex((p, s) => p && canClaim(s) && match(p, s));

    // Case 1: seat is held by a bot placeholder from this player's disconnect
    let seat = userId ? findSeat((p, s) => p._originalName && seatUserId(game, s) === userId) : -1;
    if (seat === -1) seat = findSeat((p) => p._originalName === name);

    // Case 2: player reconnected before bot takeover — slot still human
    if (seat === -1) {
      if (userId) seat = findSeat((p, s) => !p.isBot && seatUserId(game, s) === userId);
      if (seat === -1) seat = findSeat((p) => !p.isBot && p.name === name);
      if (seat !== -1) {
        // Just update the socket reference
        const wasHost = game._hostId === game.players[seat].id;
        game.players[seat].id = socket.id;
        if (wasHost || !game._hostId) game._hostId = socket.id;
        clients.set(socket.id, { roomId: id, seat, name: game.players[seat].name, isSpectator: false });
        socket.join(id);
        reply(cb, { ok: true, roomId: id, seat });
        socket.emit('gameState', publicState(game, seat));
        console.log(`[Room] ${game.players[seat].name} re-registered in ${id} as seat ${seat}`);
        return;
      }
      return reply(cb, { error: 'Player not found in room' });
    }

    // Restore the human from the bot placeholder
    const placeholder = game.players[seat];
    const restoredAvatar = normalizeAvatar(placeholder._originalAvatar);
    game.players[seat] = makeHuman(socket, placeholder._originalName, restoredAvatar);
    if (!game._hostId || !io.sockets.sockets.has(game._hostId)) game._hostId = socket.id;
    clients.set(socket.id, { roomId: id, seat, name: placeholder._originalName, isSpectator: false });
    socket.join(id);
    reply(cb, { ok: true, roomId: id, seat });
    socket.emit('gameState', publicState(game, seat));
    broadcastState(game);
    console.log(`[Room] ${placeholder._originalName} reconnected to ${id} as seat ${seat}`);
  });

  // ── Disconnect ───────────────────────────────────────────────────────────
  socket.on('disconnect', () => {
    vacateSeat(socket, { permanent: false });
    console.log(`[-] Disconnected: ${socket.id}`);
  });
});

// ─── Input sanitization ───────────────────────────────────────────────────────
function sanitize(str) {
  if (typeof str !== 'string') return '';
  return str.replace(/[<>"'&]/g, '').slice(0, 20).trim();
}

// ─── Periodic room cleanup (prevent memory leak) ─────────────────────────────
setInterval(() => {
  const now = Date.now();
  for (const [roomId, game] of rooms) {
    const hasClients = [...clients.values()].some(c => c.roomId === roomId);
    const finishedLongAgo = game.phase === 'game_over' && game._endedAt && (now - game._endedAt > 10 * 60 * 1000);
    if (!hasClients || finishedLongAgo) {
      rooms.delete(roomId);
      clearTurnTimer(roomId);
      clearTimeout(game._nextRoundTimer);
    }
  }
}, 60 * 1000);

// ─── Start ────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n🃏  CardGames running at http://localhost:${PORT}\n`);
});
