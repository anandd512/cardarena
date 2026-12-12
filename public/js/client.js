'use strict';

// ═══════════════════════════════════════════════════════════════════════════
// CardArena client
//   Screens: home (#lobby) · invite (#joinScreen) · table lobby (#waitingRoom)
//            · game table (#gameTable desktop / #mobileGame phone)
// ═══════════════════════════════════════════════════════════════════════════

const socket = io();

let myRoomId = null;
let mySeat = null;
let amSpectator = false;
let lastState = null;
let selectedGame = 'judgement';
let selectedAvatar = 'strategist';
let selectedTurnSeconds = 30;
let passSelection = [];        // Hearts: the card ids picked to pass (up to 3)
let passSent = false;
let caboSelection = [];        // Cabo: card ids picked to discard
let pullPick = null;           // Teen Do Paanch: the card picked to give in a pull
let lastTrick = null;          // { round, cards: [{seat, card}], winner }
let liftedCardId = null;       // touch: first tap lifts a card, second tap plays it
let warnedDeadline = null;     // so the 5-second warning fires once per turn
let dealAnimating = false;
let readySent = false;

// ─── Constants ──────────────────────────────────────────────────────────────
const AVATARS = {
  strategist: { emoji: '👩🏽', label: 'The Strategist', bg: '#db2777' },
  bluffer:    { emoji: '🧔🏽', label: 'The Bluffer',    bg: '#0f766e' },
  shark:      { emoji: '👩🏾‍🦱', label: 'The Shark',      bg: '#7c3aed' },
  veteran:    { emoji: '👨🏻‍🦳', label: 'The Veteran',    bg: '#334155' },
  rookie:     { emoji: '👱🏽‍♀️', label: 'The Rookie',     bg: '#0891b2' },
  joker:      { emoji: '🧑🏿', label: 'The Joker',      bg: '#ca8a04' },
  captain:    { emoji: '👳🏽‍♂️', label: 'The Captain',    bg: '#ea580c' },
  calculator: { emoji: '🧕🏽', label: 'The Calculator', bg: '#16a34a' },
  closer:     { emoji: '👨🏾‍🦲', label: 'The Closer',     bg: '#b45309' },
  wildcard:   { emoji: '👩🏻‍🦰', label: 'The Wildcard',   bg: '#be123c' },
  lucky:      { emoji: '🧑🏽‍🦱', label: 'The Lucky One',  bg: '#2563eb' },
  dealer:     { emoji: '👨🏽', label: 'The Dealer',     bg: '#64748b' },
};
const DEFAULT_AVATAR = 'strategist';

const GAME_NAMES = {
  judgement: 'Judgement', dehla: 'Dehla Pakad', spades: 'Spades', hearts: 'Hearts', bridge: 'Bridge',
  badam: 'Badam Satti', cabo: 'Cabo', teendopaanch: 'Teen Do Paanch',
};
const GAME_ICONS = { judgement: '⚖️', dehla: '🔟', spades: '♠️', hearts: '♥️', bridge: '🌉', badam: '7️⃣', cabo: '🃏', teendopaanch: '🎯' };
const CENTER_MARKS = { judgement: '⚖', dehla: '10', spades: '♠', hearts: '♥', bridge: 'NT', teendopaanch: '3·2·5' };
// Every player for themselves, no partners.
const SOLO_GAMES = new Set(['hearts', 'badam', 'cabo', 'teendopaanch']);
const isSolo = (gameType) => SOLO_GAMES.has(gameType);
// Solo games where the highest score wins (the rest: lowest wins).
const HIGH_WINS = new Set(['teendopaanch']);
// Games without tricks: the middle of the table shows a layout or the piles instead.
const BOARD_GAMES = new Set(['badam', 'cabo']);
/** How many may play: a fixed number, or a choice. */
const PLAYER_COUNTS = { badam: [2, 3, 4, 5, 6], cabo: [2, 3, 4, 5, 6], teendopaanch: [3] };
const DEFAULT_PLAYERS = { badam: 4, cabo: 4, teendopaanch: 3 };

/** Match length choices per game: rounds, a target score, or a number of deals. */
const MATCH_LENGTHS = {
  judgement: { key: 'totalRounds', def: 7, options: [[3, 'Quick · 3'], [7, 'Standard · 7'], [11, 'Long · 11']] },
  dehla: { key: 'totalRounds', def: 7, options: [[3, 'Quick · 3'], [7, 'Standard · 7'], [11, 'Long · 11']] },
  spades: { key: 'targetScore', def: 300, options: [[200, 'Quick · 200'], [300, 'Standard · 300'], [500, 'Long · 500']] },
  hearts: { key: 'targetScore', def: 100, options: [[50, 'Quick · 50'], [100, 'Standard · 100']] },
  bridge: { key: 'totalRounds', def: 8, options: [[4, 'Quick · 4'], [8, 'Standard · 8'], [12, 'Long · 12']] },
  badam: { key: 'totalRounds', def: 5, options: [[3, 'Quick · 3'], [5, 'Standard · 5'], [7, 'Long · 7']] },
  cabo: { key: 'targetScore', def: 100, options: [[50, 'Quick · 50'], [100, 'Standard · 100'], [200, 'Long · 200']] },
  teendopaanch: { key: 'totalRounds', def: 6, options: [[3, 'Quick · 3'], [6, 'Standard · 6'], [9, 'Long · 9']] },
};

/** "7 rounds", "to 300 points", "8 deals" from a room or game state. */
function matchLengthText(gameType, info) {
  const players = PLAYER_COUNTS[gameType] && info.playerCount ? `${info.playerCount} players · ` : '';
  if (MATCH_LENGTHS[gameType] && MATCH_LENGTHS[gameType].key === 'targetScore') return `${players}to ${info.targetScore} points`;
  if (['bridge', 'badam', 'teendopaanch'].includes(gameType)) return `${players}${plural(info.totalRounds, 'deal')}`;
  return plural(info.totalRounds, 'round');
}

/** "Round", "Hand" or "Deal": what one deal of the cards is called in this game. */
function roundWord(gameType) {
  if (['bridge', 'badam', 'cabo', 'teendopaanch'].includes(gameType)) return 'Deal';
  if (gameType === 'spades' || gameType === 'hearts') return 'Hand';
  return 'Round';
}

/** Games played for a fixed number of deals (so "Deal 2 of 5"). */
const countedRounds = (gameType) => ['judgement', 'dehla', 'bridge', 'badam', 'teendopaanch'].includes(gameType);

// Bridge calls: '1S', '3N', 'P', 'X', 'XX'.
const STRAINS = ['C', 'D', 'H', 'S', 'N'];
const STRAIN_SUIT = { C: 'clubs', D: 'diamonds', H: 'hearts', S: 'spades', N: null };
const PASS_WORDS = { left: 'left', right: 'right', across: 'across' };

function strainHTML(strain) {
  return strain === 'N' ? '<span class="strain-nt">NT</span>' : suitHTML(STRAIN_SUIT[strain]);
}

function callHTML(call) {
  if (call === 'P') return '<span class="call-pass">Pass</span>';
  if (call === 'X') return '<span class="call-x">Double</span>';
  if (call === 'XX') return '<span class="call-x">Redouble</span>';
  return `${call[0]}${strainHTML(call.slice(1))}`;
}

function contractHTML(c) {
  if (!c) return '';
  return `${c.level}${strainHTML(c.strain)}${c.doubled === 2 ? ' XX' : c.doubled === 1 ? ' X' : ''}`;
}

function contractPlain(c) {
  const s = { C: '♣', D: '♦', H: '♥', S: '♠', N: 'NT' }[c.strain];
  return `${c.level}${s}${c.doubled === 2 ? ' redoubled' : c.doubled === 1 ? ' doubled' : ''}`;
}
const SUIT_SYMBOLS = { spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' };
const SUIT_NAMES = { spades: 'Spades', hearts: 'Hearts', diamonds: 'Diamonds', clubs: 'Clubs' };
const SUIT_SINGULAR = { spades: 'Spade', hearts: 'Heart', diamonds: 'Diamond', clubs: 'Club' };
const RANK_NAMES = { A: 'Ace', K: 'King', Q: 'Queen', J: 'Jack' };
const RANK_VALUES = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14 };
const RED_SUITS = new Set(['hearts', 'diamonds']);
const SEAT_LABELS = ['South', 'West', 'North', 'East'];
const REACTIONS = { laugh: '😂', cry: '😢', well_played: '👏', angry: '😠', waiting: '⏳', fire: '🔥' };
const PHRASES = {
  nice: 'Nice one!',
  thanks: 'Thanks, partner!',
  sorry: 'Sorry, partner',
  oops: 'Oops 😅',
  hurry: 'Your turn! ⏳',
  gg: 'Good game 🤝',
};

const RULES = {
  judgement: {
    summary: 'Two teams of two. Bid on how many tricks your team can take, call trump if your team bids highest, then take enough tricks to hit your target.',
    goal: 'Win more rounds than the other team. A round is won by reaching your trick target first.',
    steps: [
      'Partners sit opposite each other. Everyone gets 13 cards.',
      '<strong>Bid.</strong> Each player bids how many of the 13 tricks they think their team can take, from 6 to 13.',
      '<strong>Trump.</strong> Partners\' bids are added up. The team with the higher total wins the bid, and its higher bidder picks the trump suit.',
      '<strong>Targets.</strong> The bid winners must take as many tricks as their higher bid (not the total). The other team must take the rest: 14 minus that number.',
      '<strong>Play.</strong> The trump picker leads first. Follow the suit that was led if you can; if you can\'t, play anything, including trump.',
      '<strong>Tricks.</strong> The highest trump wins the trick. With no trump in it, the highest card of the led suit wins. The winner leads next.',
      'The round ends as soon as a team reaches its target.',
    ],
    winning: 'Win more than half the rounds (4 of 7, for example) and the match is yours.',
    details: [
      'Tied bid totals go to the team whose player bid first that round.',
      'If partners bid the same, the later bidder picks trump.',
      'Out of time? A bid becomes 6, trump becomes Spades, and a card is played for you.',
    ],
  },
  dehla: {
    summary: 'Two teams of two, no bidding. Capture the tricks that contain the four 10s (dehlas).',
    goal: 'Win a round by capturing at least three of the four 10s.',
    steps: [
      'Partners sit opposite each other. Everyone gets 13 cards.',
      'The player to the dealer\'s right leads. Follow the suit that was led if you can.',
      '<strong>Trump appears mid-round.</strong> There\'s no trump at the start. The first time someone can\'t follow suit, the suit they play becomes trump for the rest of the round.',
      'If another player in that same trick also can\'t follow and plays a different suit, their suit becomes trump instead.',
      'The highest trump wins a trick. With no trump in it, the highest card of the led suit wins. The winner leads next.',
      'Any 10s in a trick go to the team that wins it.',
    ],
    winning: 'Capture 3 or 4 tens to win the round (2–2 is a draw). The team that wins the most rounds takes the match.',
    details: [
      'Out of time? A card is played for you.',
    ],
  },
  spades: {
    summary: 'Two teams of two. Spades are always trump. Each player bids the tricks they\'ll take, and the team must make its combined bid.',
    goal: 'Be the first team to reach the target score (300 points in a standard game).',
    steps: [
      'Partners sit opposite each other. Everyone gets 13 cards.',
      '<strong>Bid.</strong> Each player bids how many tricks they expect to take, from 1 to 13. Partners\' bids add up to the team\'s contract.',
      '<strong>Nil.</strong> You can bid Nil instead: you promise to take no tricks at all. Your partner\'s bid stands on its own.',
      '<strong>Play.</strong> The player left of the dealer leads. Follow suit if you can; if you can\'t, play anything. A spade beats every other suit.',
      'You can\'t lead a spade until spades are <strong>broken</strong> (someone has trumped with one), unless you hold nothing else.',
    ],
    winning: 'Make your contract: 10 points per trick bid, plus 1 for each extra trick (a <em>bag</em>). Miss it and you lose 10 per trick bid. Nil is worth +100 if you take no tricks, −100 if you take any. Every 10 bags cost 100 points, so don\'t overshoot.',
    details: [
      'The game ends when a team reaches the target score. If both do, the higher score wins.',
      'A team that falls to −200 loses straight away.',
      'Tricks won by a Nil bidder count as bags for the team, not toward the partner\'s bid.',
      'Out of time? A bid or a card is chosen for you.',
    ],
  },
  hearts: {
    summary: 'Every player for themselves. Avoid taking hearts and the Queen of Spades. The lowest score wins.',
    goal: 'Have the lowest score when someone reaches the target (100 points in a standard game).',
    steps: [
      'Everyone gets 13 cards. There\'s no trump.',
      '<strong>Pass.</strong> Before play, pass 3 cards: to the left, then right, then across. Every fourth hand there\'s no passing.',
      '<strong>Play.</strong> Whoever has the 2 of Clubs leads it. Follow suit if you can; if you can\'t, play anything. The highest card of the led suit wins.',
      'No hearts or Queen of Spades on the first trick, unless your hand leaves no choice.',
      'You can\'t lead a heart until hearts are <strong>broken</strong> (someone has thrown one on another suit), unless you hold only hearts.',
    ],
    winning: 'Each heart you take is 1 point and the Queen of Spades is 13. Take all of them (<em>shoot the moon</em>) and everyone else gets 26 instead of you.',
    details: [
      'If the lowest score is tied when the game ends, play continues until there\'s a single winner.',
      'Out of time? Cards are passed or played for you.',
    ],
  },
  bridge: {
    summary: 'Two partnerships. Bid for the right to name trump, then the declarer plays both their own hand and their partner\'s, laid face up as the dummy.',
    goal: 'Score the most points over the match (8 deals in a standard game).',
    steps: [
      'Partners sit opposite each other. Everyone gets 13 cards. The dealer calls first.',
      '<strong>Auction.</strong> Each call is a bid (a level 1–7 and a strain: ♣, ♦, ♥, ♠ or NT), Pass, Double or Redouble. Every bid must be higher than the last: a higher level, or the same level in a higher strain.',
      'A bid of 3♥ promises 9 tricks (6 + 3) with hearts as trump. The auction ends after three passes in a row.',
      '<strong>Declarer.</strong> Whoever first named the final strain for the winning side becomes the declarer. Their partner is the dummy.',
      '<strong>Play.</strong> The player left of the declarer leads. Then the dummy\'s cards go face up, and the declarer plays them too. Follow suit if you can.',
    ],
    winning: 'Make the contract to score it: 20 per trick for ♣/♦, 30 for ♥/♠, 40 then 30 for NT, plus bonuses for game, slam and doubled contracts. Go down and the defenders score instead. Vulnerable sides win and lose more.',
    details: [
      'Vulnerability follows the four-deal Chicago cycle: nobody on the first deal, the dealer\'s side on the second and third, and both sides on the fourth.',
      'A deal where all four players pass is thrown in with no score.',
      'If you are the dummy, sit back: your partner plays your cards.',
      'Out of time? Your call becomes Pass, and a card is played for you.',
    ],
  },
  badam: {
    summary: 'Sevens, for 2 to 6 players. Build the four suits out from their 7s, and be the first to get rid of your cards.',
    goal: 'Have the fewest penalty points after the agreed number of deals.',
    steps: [
      'The whole deck is dealt out (some players may have one card more).',
      'Whoever holds the <strong>7 of Hearts</strong> starts by playing it.',
      'On your turn, play one card that fits: <strong>any 7</strong> (which opens that suit), or the <strong>next card up or down</strong> from a suit already open: 8, 9, 10, J, Q, K going up and 6, 5, 4, 3, 2, A going down.',
      'If you can play, you must. If nothing fits, you pass.',
      'The deal ends as soon as someone plays their last card.',
    ],
    winning: 'Everyone else scores the cards left in their hand: A = 1, 2–10 at face value, J = 11, Q = 12, K = 13. Lowest total after the last deal wins.',
    details: [
      'Holding a card other players need (a 7, or the next card in a row) slows them down, but don\'t get stuck with it at the end.',
      'Out of time? A card is played (or a pass made) for you.',
    ],
  },
  cabo: {
    summary: 'For 2 to 6 players. Get your hand as low as you can by shedding cards, then call Cabo when you think you\'re lowest.',
    goal: 'Have the lowest score when someone reaches the target (100 points in a standard game).',
    steps: [
      'Everyone gets 5 cards. The deck has two jokers. Cards count: A = 1, 2–10 face value, J, Q, K = 10, jokers 0.',
      '<strong>Your turn: discard, then draw.</strong> Discard one card, a <strong>set</strong> (two or more of the same rank), or a <strong>run</strong> (three or more in a row in one suit; A is low). Jokers are wild in sets and runs.',
      'Then draw one card: the top of the deck, or one of the cards the previous player just discarded (any card of a set, an end card of a run).',
      '<strong>Call Cabo!</strong> Instead of playing, call when your hand totals <strong>9 or less</strong>. Everyone shows their hand.',
    ],
    winning: 'If every other hand is higher, you score 0 and everyone else scores their hand. If anyone ties or beats you, you score your hand plus 30, the lowest other hand scores 0, and the rest score their hands.',
    details: [
      'Taking from the discard shows everyone that card, and the AI players remember it.',
      'When the deck runs out, the older discards are shuffled into a new deck.',
      'Out of time? A move is made for you.',
    ],
  },
  teendopaanch: {
    summary: 'Three players, ten cards each, and a target for everyone: 5, 3 or 2 tricks. Beat yours and you get to pull good cards from whoever fell short.',
    goal: 'Have the highest total (tricks over your targets) after the agreed number of deals.',
    steps: [
      'The deck has 30 cards: 7 to A in spades and hearts, 8 to A in clubs and diamonds.',
      '<strong>Targets.</strong> The player after the dealer needs <strong>5</strong> tricks, the next player <strong>3</strong>, and the dealer <strong>2</strong>. These move round with the deal.',
      '<strong>Trump.</strong> Everyone gets five cards; the player who needs 5 looks at theirs and calls trump. Then five more cards each.',
      '<strong>Pulls.</strong> From the second deal, for every trick a player beat their target by, they pull from a player who fell short: they hand over any card, and get back the other player\'s <strong>highest card of that suit</strong> (which may be the same card).',
      '<strong>Play.</strong> The trump caller leads. Follow suit if you can; if not, play anything. Highest trump wins, otherwise the highest card of the suit led.',
    ],
    winning: 'Each deal adds tricks taken minus your target (so 6 tricks against a target of 5 is +1). Highest total after the last deal wins.',
    details: [
      'Three, six or nine deals, so everyone deals the same number of times.',
      'Out of time? A trump, pull or card is chosen for you.',
    ],
  },
};

// ─── DOM helpers ────────────────────────────────────────────────────────────
const isMobile = ('ontouchstart' in window || navigator.maxTouchPoints > 0) && window.innerWidth <= 768;
const isTouch = window.matchMedia('(hover: none)').matches;
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
if (isMobile) document.body.classList.add('is-mobile');

/** Game-table elements exist twice (desktop + phone); `$` picks the visible one. */
const $ = (id) => {
  if (isMobile) {
    const el = document.getElementById(`m-${id}`);
    if (el) return el;
  }
  return document.getElementById(id);
};
const byId = (id) => document.getElementById(id);

const screens = {
  lobby: byId('lobby'),
  joinScreen: byId('joinScreen'),
  waitingRoom: byId('waitingRoom'),
  gameTable: byId('gameTable'),
  mobileGame: byId('mobileGame'),
};

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

function avatarHTML(id, sizeClass = '') {
  const a = AVATARS[id] || AVATARS[DEFAULT_AVATAR];
  return `<span class="av ${sizeClass}" style="--av-bg:${a.bg}" role="img" aria-label="${a.label}">${a.emoji}</span>`;
}

function suitHTML(suit, withName = false) {
  if (!suit) return '';
  const cls = RED_SUITS.has(suit) ? 'suit-red' : 'suit-black';
  return `<span class="${cls}">${SUIT_SYMBOLS[suit]}</span>${withName ? ` ${SUIT_NAMES[suit]}` : ''}`;
}

function cardName(card) {
  if (card.rank === 'JK') return `${card.suit === 'red' ? 'Red' : 'Black'} Joker`;
  return `${RANK_NAMES[card.rank] || card.rank} of ${SUIT_NAMES[card.suit]}`;
}

function showScreen(name) {
  const effective = (name === 'gameTable' && isMobile) ? 'mobileGame' : name;
  for (const [key, el] of Object.entries(screens)) {
    if (el) el.classList.toggle('active', key === effective);
  }
  window.scrollTo(0, 0);
}

function activeScreen() {
  return Object.keys(screens).find((k) => screens[k] && screens[k].classList.contains('active'));
}

// ─── Toasts ─────────────────────────────────────────────────────────────────
let toastTimer = null;
function showToast(msg, duration = 2600) {
  const el = byId('toast');
  if (!el || !msg) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), duration);
}

function showError(id, msg) {
  const el = byId(id);
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
}

function hideError(id) {
  const el = byId(id);
  if (el) el.classList.add('hidden');
}

// ─── Modals (focus handling + Escape) ───────────────────────────────────────
const modalReturnFocus = new Map();

function openModal(id) {
  const modal = byId(id);
  if (!modal) return;
  if (modal.classList.contains('hidden')) modalReturnFocus.set(id, document.activeElement);
  modal.classList.remove('hidden');
  const focusable = modal.querySelector('[data-autofocus], button:not([disabled]), [href], input');
  if (focusable) setTimeout(() => focusable.focus({ preventScroll: true }), 30);
}

function closeModal(id) {
  const modal = byId(id);
  if (!modal || modal.classList.contains('hidden')) return;
  modal.classList.add('hidden');
  const back = modalReturnFocus.get(id);
  if (back && back.focus && document.contains(back)) back.focus({ preventScroll: true });
  modalReturnFocus.delete(id);
}

for (const el of document.querySelectorAll('[data-close-modal]')) {
  el.addEventListener('click', () => closeModal(el.closest('.modal').id));
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  for (const id of ['lastTrickModal', 'rulesModal', 'settingsModal']) closeModal(id);
  hideReactionPicker();
});

// ═══════════════════════════════════════════════════════════ PREFERENCES
const SETTINGS_KEY = 'cg_settings';
const settings = { music: false, sfx: true, vibrate: true, felt: 'green', back: 'indigo' };
try {
  Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'));
} catch (_) { /* defaults */ }

function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (_) { /* private mode */ }
}

function applySettings() {
  document.body.dataset.felt = settings.felt;
  document.body.dataset.back = settings.back;
  byId('setMusic').checked = settings.music;
  byId('setSfx').checked = settings.sfx;
  byId('setVibrate').checked = settings.vibrate;
  for (const [pickerId, key] of [['feltPicker', 'felt'], ['backPicker', 'back']]) {
    for (const b of byId(pickerId).querySelectorAll('[data-value]')) {
      const on = b.dataset.value === settings[key];
      b.classList.toggle('selected', on);
      b.setAttribute('aria-checked', String(on));
    }
  }
  if (settings.music) Music.start();
  else Music.stop();
}

byId('setMusic').addEventListener('change', (e) => { settings.music = e.target.checked; unlockAudio(); saveSettings(); applySettings(); });
byId('setSfx').addEventListener('change', (e) => { settings.sfx = e.target.checked; saveSettings(); });
byId('setVibrate').addEventListener('change', (e) => {
  settings.vibrate = e.target.checked;
  saveSettings();
  if (settings.vibrate) vibrate(30);
});
for (const [pickerId, key] of [['feltPicker', 'felt'], ['backPicker', 'back']]) {
  byId(pickerId).addEventListener('click', (e) => {
    const b = e.target.closest('[data-value]');
    if (!b) return;
    settings[key] = b.dataset.value;
    saveSettings();
    applySettings();
  });
}
for (const b of document.querySelectorAll('[data-open-settings]')) {
  b.addEventListener('click', () => openModal('settingsModal'));
}

function vibrate(pattern) {
  if (settings.vibrate && navigator.vibrate) {
    try { navigator.vibrate(pattern); } catch (_) { /* unsupported */ }
  }
}

// ═══════════════════════════════════════════════════════════════ AUDIO
let audioCtx = null;
let sfxGain = null;
let musicGain = null;

function ensureAudio() {
  if (audioCtx) return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  audioCtx = new Ctx();
  sfxGain = audioCtx.createGain();
  sfxGain.gain.value = 0.32;
  sfxGain.connect(audioCtx.destination);
  musicGain = audioCtx.createGain();
  musicGain.gain.value = 0.0;
  const lowpass = audioCtx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 1400;
  musicGain.connect(lowpass);
  lowpass.connect(audioCtx.destination);
}

function unlockAudio() {
  ensureAudio();
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  if (settings.music) Music.start();
}

function tone({ freq, type = 'sine', duration = 0.12, vol = 0.2, when = 0, attack = 0.02, out = null }) {
  if (!audioCtx || audioCtx.state !== 'running') return;
  const t0 = audioCtx.currentTime + when;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(gain);
  gain.connect(out || sfxGain);
  osc.start(t0);
  osc.stop(t0 + duration + 0.05);
}

function playSfx(name) {
  if (!settings.sfx) return;
  switch (name) {
    case 'click': tone({ freq: 680, type: 'triangle', duration: 0.05, vol: 0.06 }); break;
    case 'cardSelf':
      tone({ freq: 410, type: 'triangle', duration: 0.08, vol: 0.12 });
      tone({ freq: 520, type: 'triangle', duration: 0.09, vol: 0.09, when: 0.05 });
      break;
    case 'cardOther': tone({ freq: 300, type: 'triangle', duration: 0.07, vol: 0.09 }); break;
    case 'yourTurn':
      tone({ freq: 660, type: 'sine', duration: 0.16, vol: 0.12 });
      tone({ freq: 880, type: 'sine', duration: 0.2, vol: 0.1, when: 0.1 });
      break;
    case 'warning':
      tone({ freq: 520, type: 'square', duration: 0.08, vol: 0.06 });
      tone({ freq: 520, type: 'square', duration: 0.08, vol: 0.06, when: 0.16 });
      break;
    case 'start':
      tone({ freq: 392, type: 'triangle', duration: 0.14, vol: 0.1 });
      tone({ freq: 523, type: 'triangle', duration: 0.16, vol: 0.09, when: 0.08 });
      tone({ freq: 659, type: 'triangle', duration: 0.18, vol: 0.08, when: 0.15 });
      break;
    case 'trickWin':
      tone({ freq: 350, type: 'triangle', duration: 0.09, vol: 0.1 });
      tone({ freq: 587, type: 'triangle', duration: 0.12, vol: 0.09, when: 0.07 });
      break;
    case 'roundOver':
      tone({ freq: 523, type: 'sine', duration: 0.12, vol: 0.11 });
      tone({ freq: 440, type: 'sine', duration: 0.16, vol: 0.09, when: 0.12 });
      break;
    case 'gameOver':
      tone({ freq: 392, type: 'triangle', duration: 0.18, vol: 0.11 });
      tone({ freq: 523, type: 'triangle', duration: 0.2, vol: 0.11, when: 0.12 });
      tone({ freq: 784, type: 'triangle', duration: 0.26, vol: 0.1, when: 0.23 });
      break;
    case 'reaction': tone({ freq: 760, type: 'sine', duration: 0.06, vol: 0.05 }); break;
    default: break;
  }
}

/** Gentle generative ambience: slow, soft chords. Off by default (Table settings). */
const Music = {
  timer: null,
  step: 0,
  chords: [
    [220.0, 261.63, 329.63],
    [174.61, 220.0, 261.63],
    [196.0, 246.94, 293.66],
    [164.81, 207.65, 246.94],
  ],
  start() {
    ensureAudio();
    if (!audioCtx || this.timer) return;
    musicGain.gain.cancelScheduledValues(audioCtx.currentTime);
    musicGain.gain.linearRampToValueAtTime(0.05, audioCtx.currentTime + 2);
    const play = () => {
      const chord = this.chords[this.step % this.chords.length];
      for (const f of chord) tone({ freq: f, type: 'sine', duration: 4.6, vol: 0.5, attack: 1.4, out: musicGain });
      const sparkle = chord[(this.step * 2) % chord.length] * 2;
      tone({ freq: sparkle, type: 'triangle', duration: 1.6, vol: 0.18, when: 1.2, attack: 0.3, out: musicGain });
      this.step++;
    };
    play();
    this.timer = setInterval(play, 4200);
  },
  stop() {
    clearInterval(this.timer);
    this.timer = null;
    if (audioCtx && musicGain) {
      musicGain.gain.cancelScheduledValues(audioCtx.currentTime);
      musicGain.gain.linearRampToValueAtTime(0, audioCtx.currentTime + 0.6);
    }
  },
};

document.addEventListener('pointerdown', unlockAudio, { once: true });
document.addEventListener('keydown', unlockAudio, { once: true });
document.addEventListener('click', (e) => {
  if (e.target.closest('.btn, .reaction-btn, .phrase-btn, .bid-chip, .trump-option, .game-option, .avatar-btn')) playSfx('click');
});

// ═══════════════════════════════════════════════════════════════ PROFILE
const PROFILE_KEY = 'cg_profile';

function loadProfile() {
  try {
    const p = JSON.parse(localStorage.getItem(PROFILE_KEY) || '{}');
    return { name: typeof p.name === 'string' ? p.name : '', avatar: AVATARS[p.avatar] ? p.avatar : DEFAULT_AVATAR };
  } catch (_) {
    return { name: '', avatar: DEFAULT_AVATAR };
  }
}

function saveProfile(name, avatar) {
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify({ name, avatar })); } catch (_) { /* private mode */ }
  document.dispatchEvent(new CustomEvent('cardarena:profile', { detail: { name, avatar } }));
}

function renderAvatarPicker(container) {
  container.innerHTML = Object.entries(AVATARS).map(([id, a]) => `
    <button type="button" class="avatar-btn" role="radio" aria-checked="false" data-avatar="${id}" aria-label="${a.label}" title="${a.label}">
      <span class="av av-md" style="--av-bg:${a.bg}" aria-hidden="true">${a.emoji}</span>
    </button>`).join('');
  container.addEventListener('click', (e) => {
    const btn = e.target.closest('.avatar-btn');
    if (btn) selectAvatar(btn.dataset.avatar);
  });
  container.addEventListener('keydown', (e) => {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    const ids = Object.keys(AVATARS);
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
    const next = ids[(ids.indexOf(selectedAvatar) + step + ids.length) % ids.length];
    selectAvatar(next);
    container.querySelector(`[data-avatar="${next}"]`).focus();
    e.preventDefault();
  });
}

function selectAvatar(id) {
  if (!AVATARS[id]) return;
  selectedAvatar = id;
  for (const btn of document.querySelectorAll('.avatar-btn')) {
    const on = btn.dataset.avatar === id;
    btn.classList.toggle('selected', on);
    btn.setAttribute('aria-checked', String(on));
    btn.tabIndex = on ? 0 : -1;
  }
}

function setPlayerName(name, { onlyIfEmpty = false } = {}) {
  for (const input of [byId('playerName'), byId('joinName')]) {
    if (onlyIfEmpty && input.value.trim()) continue;
    input.value = name;
  }
}

/** Validates the name in `inputId`; shows the inline error and returns null if empty. */
function readName(inputId, errorId) {
  const input = byId(inputId);
  const name = input.value.trim();
  byId(errorId).classList.toggle('hidden', Boolean(name));
  input.classList.toggle('input-error', !name);
  if (!name) {
    input.focus();
    return null;
  }
  setPlayerName(name);
  saveProfile(name, selectedAvatar);
  return name;
}

for (const id of ['playerName', 'joinName']) {
  byId(id).addEventListener('input', (e) => {
    e.target.classList.remove('input-error');
    byId(id === 'playerName' ? 'nameError' : 'joinNameError').classList.add('hidden');
  });
}

renderAvatarPicker(byId('avatarPicker'));
renderAvatarPicker(byId('joinAvatarPicker'));
{
  const p = loadProfile();
  setPlayerName(p.name);
  selectAvatar(p.avatar);
}

// Exposed for account.js (signed-in profile) — no other globals are relied on.
window.CardArena = {
  AVATARS,
  avatarHTML,
  selectAvatar,
  setPlayerName,
  getAvatar: () => selectedAvatar,
  // Friends screen hooks (defined further down; called only after load)
  canInvite: () => canInviteFromHere(),
  inviteFriend: (code, name) => inviteFriend(code, name),
  goToTable: (code) => goToTable(code),
  presenceText: (p) => presenceText(p),
  currentTable: () => myRoomId,
};

// ═══════════════════════════════════════════════════════════════ HOME
function segmented(containerId, onChange) {
  const box = byId(containerId);
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-value]');
    if (!b) return;
    for (const other of box.querySelectorAll('[data-value]')) {
      const on = other === b;
      other.classList.toggle('selected', on);
      other.setAttribute('aria-checked', String(on));
    }
    onChange(b.dataset.value);
  });
}

const selectedLength = {}; // game → chosen rounds / target / deals

function lengthValue(game = selectedGame) {
  return selectedLength[game] ?? MATCH_LENGTHS[game].def;
}

/** { totalRounds } or { targetScore }, whichever this game uses, and the player count. */
function lengthPayload() {
  return { [MATCH_LENGTHS[selectedGame].key]: lengthValue(), playerCount: playersValue() };
}

function updateLengthHelp() {
  const n = lengthValue();
  const help = {
    judgement: `${n} rounds. First team to win ${Math.floor(n / 2) + 1} takes the match.`,
    dehla: `${n} rounds. The team that wins the most rounds takes the match.`,
    spades: `First team to ${n} points wins. Every 10 overtricks (bags) cost 100.`,
    hearts: `The game ends when someone reaches ${n} points. Lowest score wins.`,
    bridge: `${n} deals, scored like duplicate. The partnership with the most points wins.`,
    badam: `${n} deals. Cards left in your hand count against you; lowest total wins.`,
    cabo: `The game ends when someone reaches ${n} points. Lowest score wins.`,
    teendopaanch: `${n} deals, so everyone deals equally. Highest total over target wins.`,
  };
  byId('lengthHelp').textContent = help[selectedGame];
}

const selectedPlayers = {}; // game → chosen number of players

function playersValue(game = selectedGame) {
  return selectedPlayers[game] ?? DEFAULT_PLAYERS[game] ?? 4;
}

/** The player-count choice, for games that offer one. */
function renderPlayerPicker() {
  const counts = PLAYER_COUNTS[selectedGame];
  const row = byId('playersRow');
  row.classList.toggle('hidden', !counts || counts.length < 2);
  if (!counts || counts.length < 2) return;
  const current = playersValue();
  byId('playerPicker').innerHTML = counts.map((n) => {
    const on = n === current;
    return `<button type="button" role="radio" aria-checked="${on}" data-value="${n}"${on ? ' class="selected"' : ''}>${n}</button>`;
  }).join('');
}

function renderLengthPicker() {
  const box = byId('lengthPicker');
  const current = lengthValue();
  box.innerHTML = MATCH_LENGTHS[selectedGame].options.map(([value, label]) => {
    const on = value === current;
    return `<button type="button" role="radio" aria-checked="${on}" data-value="${value}"${on ? ' class="selected"' : ''}>${label}</button>`;
  }).join('');
  byId('lengthLabel').textContent = MATCH_LENGTHS[selectedGame].key === 'targetScore' ? 'Play to' : selectedGame === 'bridge' ? 'Deals' : 'Match length';
  updateLengthHelp();
}

segmented('lengthPicker', (v) => { selectedLength[selectedGame] = Number(v); updateLengthHelp(); });
segmented('playerPicker', (v) => { selectedPlayers[selectedGame] = Number(v); });
segmented('timerPicker', (v) => { selectedTurnSeconds = Number(v); });

for (const option of document.querySelectorAll('.game-option')) {
  option.addEventListener('click', () => {
    selectedGame = option.dataset.game;
    for (const o of document.querySelectorAll('.game-option')) {
      const on = o === option;
      o.classList.toggle('selected', on);
      o.setAttribute('aria-checked', String(on));
    }
    byId('btnHowToPlay').textContent = `How to play ${GAME_NAMES[selectedGame]}`;
    renderLengthPicker();
    renderPlayerPicker();
  });
}
byId('btnHowToPlay').addEventListener('click', () => openRules(selectedGame));
renderLengthPicker();
renderPlayerPicker();

byId('btnCreate').addEventListener('click', () => {
  const playerName = readName('playerName', 'nameError');
  if (!playerName) return;
  socket.emit('createRoom', {
    playerName, gameType: selectedGame, ...lengthPayload(), avatar: selectedAvatar, turnSeconds: selectedTurnSeconds,
  }, (res) => {
    if (res.error) return showError('lobbyError', res.error);
    hideError('lobbyError');
    enterRoom(res.roomId, res.seat, false);
  });
});

byId('btnPractice').addEventListener('click', () => {
  const playerName = readName('playerName', 'nameError');
  if (!playerName) return;
  socket.emit('createRoom', {
    playerName, gameType: selectedGame, ...lengthPayload(), avatar: selectedAvatar, turnSeconds: selectedTurnSeconds, practice: true,
  }, (res) => {
    if (res.error) return showError('lobbyError', res.error);
    hideError('lobbyError');
    enterRoom(res.roomId, res.seat, false);
  });
});

byId('btnSimulate').addEventListener('click', () => {
  socket.emit('startSimulation', { gameType: selectedGame, ...lengthPayload() }, (res) => {
    if (res.error) return showError('lobbyError', res.error);
    hideError('lobbyError');
    enterRoom(res.roomId, null, true);
  });
});

function readJoinCode() {
  const code = byId('joinCode').value.trim().toUpperCase();
  if (code.length < 4) {
    showError('lobbyError', 'Enter the table code your friend shared (6 letters and numbers).');
    byId('joinCode').focus();
    return null;
  }
  return code;
}

byId('btnJoin').addEventListener('click', () => {
  const code = readJoinCode();
  if (!code) return;
  const playerName = readName('playerName', 'nameError');
  if (!playerName) return;
  socket.emit('joinRoom', { roomId: code, playerName, avatar: selectedAvatar }, (res) => {
    if (res.error) return showError('lobbyError', res.error);
    hideError('lobbyError');
    enterRoom(res.roomId, res.seat, false);
  });
});

byId('btnWatch').addEventListener('click', () => {
  const code = readJoinCode();
  if (!code) return;
  watchTable(code, 'lobbyError');
});

byId('joinCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') byId('btnJoin').click(); });
byId('playerName').addEventListener('keydown', (e) => { if (e.key === 'Enter') byId('btnCreate').click(); });

function watchTable(code, errorId) {
  socket.emit('watchRoom', { roomId: code }, (res) => {
    if (res.error) return showError(errorId, res.error);
    hideError(errorId);
    enterRoom(res.roomId, null, true);
  });
}

// ═══════════════════════════════════════════════════════════ INVITE / JOIN
let joinCode = null;

async function showJoinScreen(code) {
  joinCode = code;
  showScreen('joinScreen');
  const title = byId('joinTitle');
  const meta = byId('joinMeta');
  const form = byId('joinForm');
  const watch = byId('btnJoinWatch');
  form.classList.add('hidden');
  watch.classList.add('hidden');
  hideError('joinError');

  let room;
  try {
    const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`);
    room = res.ok ? await res.json() : null;
  } catch (_) {
    room = null;
  }
  if (!room) {
    byId('joinEyebrow').textContent = `Table ${code}`;
    title.textContent = 'This table has closed';
    meta.textContent = 'The game may have finished, or the code is wrong. Ask your friend for a new link.';
    return;
  }

  const host = room.hostName ? `${room.hostName}'s` : 'This';
  const game = GAME_NAMES[room.gameType] || 'Card game';
  const details = `${game} · ${matchLengthText(room.gameType, room)} · ${room.turnSeconds}s turns`;
  byId('joinEyebrow').textContent = "You're invited";
  if (room.status === 'waiting' && room.openSeats > 0) {
    title.textContent = `Join ${host} table`;
    meta.textContent = `${details} · ${plural(room.openSeats, 'seat')} open`;
    form.classList.remove('hidden');
    watch.classList.remove('hidden');
    byId('joinName').focus();
    // Accepted a friend's invite: take the seat straight away if we know your name.
    // The signed-in name can arrive a moment after the page loads, so wait briefly for it.
    const params = new URLSearchParams(location.search);
    if (params.get('autojoin') === '1') {
      history.replaceState(null, '', location.pathname);
      const started = Date.now();
      const tryJoin = () => {
        if (activeScreen() !== 'joinScreen') return;
        if (byId('joinName').value.trim()) byId('btnJoinTable').click();
        else if (Date.now() - started < 4000) setTimeout(tryJoin, 200);
      };
      tryJoin();
    }
  } else if (room.status === 'over') {
    title.textContent = `${host} game has finished`;
    meta.textContent = details;
  } else {
    title.textContent = room.status === 'waiting' ? `${host} table is full` : `${host} game is under way`;
    meta.textContent = `${details}. You can watch.`;
    watch.classList.remove('hidden');
  }
}

byId('btnJoinTable').addEventListener('click', () => {
  const playerName = readName('joinName', 'joinNameError');
  if (!playerName) return;
  socket.emit('joinRoom', { roomId: joinCode, playerName, avatar: selectedAvatar }, (res) => {
    if (res.error) {
      showError('joinError', res.error);
      byId('btnJoinWatch').classList.remove('hidden');
      return;
    }
    enterRoom(res.roomId, res.seat, false);
  });
});
byId('joinName').addEventListener('keydown', (e) => { if (e.key === 'Enter') byId('btnJoinTable').click(); });
byId('btnJoinWatch').addEventListener('click', () => watchTable(joinCode, 'joinError'));

// ═══════════════════════════════════════════════════════════ ROOM SESSION
function persistSession(name) {
  try {
    sessionStorage.setItem('cg_room', myRoomId || '');
    sessionStorage.setItem('cg_name', name || '');
  } catch (_) { /* private mode */ }
}

function clearSession() {
  try {
    sessionStorage.removeItem('cg_room');
    sessionStorage.removeItem('cg_name');
  } catch (_) { /* private mode */ }
}

function enterRoom(roomId, seat, spectator) {
  myRoomId = roomId;
  mySeat = spectator ? null : seat;
  amSpectator = Boolean(spectator);
  lastState = null;
  lastTrick = null;
  readySent = false;
  if (!spectator) persistSession(byId('playerName').value.trim() || byId('joinName').value.trim());
  history.replaceState(null, '', `/t/${roomId}`);
  byId('spectatorPill').classList.toggle('hidden', !spectator);
  closeModal('gameOverModal');
  // The first gameState decides between the table lobby and the game table.
  showScreen('waitingRoom');
}

/** Really leave: tell the server (so no AI-held seat waits for us), forget the session. */
function leaveTable({ confirmFirst } = {}) {
  if (confirmFirst && !amSpectator && lastState && lastState.phase !== 'waiting' && lastState.phase !== 'game_over') {
    if (!confirm('Leave the table? An AI player will take over your seat.')) return;
  }
  clearSession();
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    location.href = '/';
  };
  socket.emit('leaveRoom', {}, go);
  setTimeout(go, 800);
}

byId('btnLeaveWaiting').addEventListener('click', () => leaveTable());
byId('btnLeaveGame').addEventListener('click', () => leaveTable({ confirmFirst: true }));
byId('m-btnLeaveGame').addEventListener('click', () => leaveTable({ confirmFirst: true }));

// ═══════════════════════════════════════════════════════════ TABLE LOBBY
// Where each seat sits around the table, counting clockwise from you (at the bottom).
const LAYOUTS = {
  2: ['South', 'North'],
  3: ['South', 'West', 'East'],
  4: ['South', 'West', 'North', 'East'],
  5: ['South', 'West', 'NorthWest', 'NorthEast', 'East'],
  6: ['South', 'West', 'NorthWest', 'North', 'NorthEast', 'East'],
};
const ALL_DIRS = ['South', 'West', 'NorthWest', 'North', 'NorthEast', 'East'];

function tableSize() {
  return lastState && lastState.players ? lastState.players.length : 4;
}

function visualDir(seat) {
  const n = tableSize();
  const ref = mySeat !== null ? mySeat : 0;
  return LAYOUTS[n][(seat - ref + n) % n];
}

/** The seat shown at `dir`, or null if nobody sits there at this table. */
function seatAtDir(dir) {
  const n = tableSize();
  const i = LAYOUTS[n].indexOf(dir);
  if (i === -1) return null;
  const ref = mySeat !== null ? mySeat : 0;
  return (ref + i) % n;
}

function myTeam() {
  return mySeat === null ? 0 : mySeat % 2;
}

/** "You & Meera" for your team, "Kabir & Zoya" for theirs. */
function teamName(state, team) {
  const names = [team, team + 2].map((s) => {
    const p = state.players[s];
    if (s === mySeat) return 'You';
    return p ? p.name : 'Open seat';
  });
  if (names[1] === 'You') names.reverse();
  return `${names[0]} & ${names[1]}`;
}

function inviteURL() {
  return `${location.origin}/t/${myRoomId}`;
}

function renderWaitingRoom(state) {
  const host = state.hostSeat !== null ? state.players[state.hostSeat] : null;
  const iAmHost = state.hostSeat !== null && state.hostSeat === mySeat;
  const open = state.players.filter((p) => p === null).length;
  const game = GAME_NAMES[state.gameType];

  byId('tlTitle').textContent = iAmHost ? 'Your table' : `${host ? host.name : 'The'}'s table`;
  byId('tlMeta').textContent = `${game} · ${matchLengthText(state.gameType, { ...state, playerCount: state.players.length })} · ${state.turnSeconds}s turns`;
  byId('waitingCenterIcon').textContent = GAME_ICONS[state.gameType];
  byId('displayRoomCode').textContent = myRoomId;
  byId('inviteLink').value = inviteURL();
  byId('btnWhatsApp').href = `https://wa.me/?text=${encodeURIComponent(`Join my ${game} table on CardArena: ${inviteURL()}`)}`;
  byId('btnShare').classList.toggle('hidden', !navigator.share);
  byId('inviteCard').classList.toggle('hidden', open === 0 && !iAmHost);

  const solo = isSolo(state.gameType);
  byId('waitingRoom').querySelector('.seat-table').dataset.size = String(state.players.length);
  for (const tile of document.querySelectorAll('.seat-tile')) {
    const seat = seatAtDir(tile.dataset.pos);
    if (seat === null) {
      tile.className = `seat-tile seat-pos-${tile.dataset.pos.toLowerCase()} hidden`;
      tile.innerHTML = '';
      continue;
    }
    const p = state.players[seat];
    const sameTeam = solo ? seat === mySeat : seat % 2 === myTeam();
    tile.className = `seat-tile seat-pos-${tile.dataset.pos.toLowerCase()} ${sameTeam ? 'team-mine' : 'team-theirs'}${p ? '' : ' empty'}`;
    if (!p) {
      const canSit = !amSpectator && mySeat !== null;
      tile.innerHTML = `
        <div class="seat-empty-icon" aria-hidden="true">+</div>
        <div class="seat-name">Open seat</div>
        <div class="seat-actions">
          ${canSit ? `<button class="btn btn-ghost btn-xs" type="button" data-sit="${seat}">Sit here</button>` : ''}
          ${iAmHost ? `<button class="btn btn-secondary btn-xs" type="button" data-addbot="${seat}">Add AI</button>` : ''}
        </div>`;
      continue;
    }
    const badges = [
      seat === mySeat ? '<span class="tag tag-you">You</span>' : '',
      seat === state.hostSeat ? '<span class="tag tag-host">Host</span>' : '',
      p.isBot ? '<span class="tag tag-ai">AI</span>' : '',
      !solo && seat === (mySeat + 2) % 4 && mySeat !== null ? '<span class="tag tag-partner">Partner</span>' : '',
    ].join('');
    tile.innerHTML = `
      ${avatarHTML(p.avatar, 'av-lg')}
      <div class="seat-name">${escapeHTML(p.name)}</div>
      <div class="seat-badges">${badges}</div>
      ${iAmHost && p.isBot ? `<div class="seat-actions"><button class="btn btn-ghost btn-xs" type="button" data-removebot="${seat}">Remove</button></div>` : ''}`;
  }

  const partner = mySeat !== null ? state.players[(mySeat + 2) % 4] : null;
  byId('teamNote').textContent = solo
    ? `No partners in ${game}: every player for themselves.`
    : mySeat === null
    ? 'Partners sit opposite each other.'
    : partner ? `${partner.name} is your partner (opposite you).` : 'Whoever sits opposite you is your partner.';

  const fill = byId('btnFillBots');
  const start = byId('btnStartGame');
  fill.classList.toggle('hidden', !iAmHost || open === 0);
  start.classList.toggle('hidden', !iAmHost);
  start.disabled = open > 0;
  let status;
  if (amSpectator) status = 'You\'re watching. The game starts when the host is ready.';
  else if (iAmHost) status = open > 0 ? `Waiting for friends: ${plural(open, 'seat')} open. Share the link, or add AI players.` : 'Everyone\'s here. Start when you\'re ready.';
  else status = `Waiting for ${host ? host.name : 'the host'} to start the game.`;
  byId('tlStatus').textContent = status;
}

byId('waitingRoom').addEventListener('click', (e) => {
  const sit = e.target.closest('[data-sit]');
  const add = e.target.closest('[data-addbot]');
  const remove = e.target.closest('[data-removebot]');
  const done = (res) => {
    if (res && res.error) showError('waitingError', res.error);
    else hideError('waitingError');
  };
  if (sit) socket.emit('changeSeat', { seat: Number(sit.dataset.sit) }, (res) => {
    if (res && res.ok) mySeat = res.seat;
    done(res);
    if (lastState) renderWaitingRoom(lastState);
  });
  if (add) socket.emit('addBot', { seat: Number(add.dataset.addbot) }, done);
  if (remove) socket.emit('removeBot', { seat: Number(remove.dataset.removebot) }, done);
});

byId('btnFillBots').addEventListener('click', () => socket.emit('fillBots', {}, (res) => res && res.error && showError('waitingError', res.error)));
byId('btnStartGame').addEventListener('click', () => socket.emit('startGame', {}, (res) => res && res.error && showError('waitingError', res.error)));

async function copyText(text, okMsg) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(okMsg);
  } catch (_) {
    showToast(`Copy this: ${text}`, 5000);
  }
}

byId('btnCopyLink').addEventListener('click', () => copyText(inviteURL(), 'Invite link copied. Paste it in your group chat.'));
byId('inviteLink').addEventListener('focus', (e) => e.target.select());
byId('btnShare').addEventListener('click', () => {
  navigator.share({ title: 'CardArena', text: `Join my ${GAME_NAMES[selectedGame]} table on CardArena`, url: inviteURL() }).catch(() => {});
});

let qrLibrary = null;
function loadQRLibrary() {
  if (!qrLibrary) {
    qrLibrary = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
      s.onload = () => resolve(window.qrcode);
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  return qrLibrary;
}

byId('btnShowQR').addEventListener('click', async () => {
  const box = byId('inviteQR');
  const btn = byId('btnShowQR');
  const show = box.classList.contains('hidden');
  box.classList.toggle('hidden', !show);
  btn.setAttribute('aria-expanded', String(show));
  btn.textContent = show ? 'Hide QR code' : 'QR code';
  if (!show) return;
  try {
    const qrcode = await loadQRLibrary();
    const qr = qrcode(0, 'M');
    qr.addData(inviteURL());
    qr.make();
    box.innerHTML = `${qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true })}<p>Scan with a phone camera to join.</p>`;
  } catch (_) {
    box.innerHTML = '<p>Couldn\'t load the QR code. Use Copy link instead.</p>';
  }
});

// ═══════════════════════════════════════════════════ FRIENDS AT THE TABLE
// Signed-in players see their friends' status in the table lobby and can invite
// online friends; an invited friend gets a pop-up and joins in one tap.

function presenceText(p) {
  if (!p || !p.online) return 'Offline';
  const game = p.gameType ? GAME_NAMES[p.gameType] : '';
  switch (p.activity) {
    case 'lobby': return p.table === myRoomId ? 'At your table' : `Setting up a ${game || 'game'}`;
    case 'playing': return `Playing ${game}`.trim();
    case 'watching': return 'Watching a game';
    default: return 'Online';
  }
}

function canInviteFromHere() {
  return Boolean(myRoomId && !amSpectator && lastState && lastState.phase === 'waiting' && lastState.players.some((p) => p === null));
}

const recentlyInvited = new Map(); // friend code → timestamp

function inviteFriend(code, name) {
  return new Promise((resolve) => {
    socket.emit('inviteFriend', { code }, (res) => {
      if (res && res.ok) {
        recentlyInvited.set(code, Date.now());
        showToast(`Invite sent to ${res.name || name}.`);
        resolve(true);
      } else {
        showToast((res && res.error) || 'Could not send the invite.');
        resolve(false);
      }
    });
  });
}

/** Leave whatever table we're at (really leaving) and go join `code`. */
function goToTable(code) {
  const busy = myRoomId && !amSpectator && lastState && !['waiting', 'game_over'].includes(lastState.phase);
  if (busy && !confirm('Leave your current game to join your friend? An AI player will take your seat.')) return;
  const go = () => { location.href = `/t/${code}?autojoin=1`; };
  if (myRoomId) {
    clearSession();
    socket.emit('leaveRoom', {}, go);
    setTimeout(go, 800);
  } else {
    go();
  }
}

let friendInviteTimer = null;

async function refreshFriendInvites() {
  const section = byId('friendsInvite');
  const account = window.CardArenaAccount;
  if (!account || !account.isSignedIn() || amSpectator || !lastState || lastState.phase !== 'waiting') {
    section.classList.add('hidden');
    return;
  }
  const data = await account.getFriends();
  if (!data) return;
  section.classList.remove('hidden');
  const list = byId('friendInviteList');
  list.textContent = '';
  if (!data.friends.length) {
    list.innerHTML = '<li class="friend-empty">Add friends from your account menu (Friends &amp; leaderboard), and they\'ll show up here to invite.</li>';
    return;
  }
  const order = { lobby: 0, idle: 1, watching: 2, playing: 3, offline: 4 };
  const friends = [...data.friends].sort((a, b) => (order[a.presence.activity] ?? 5) - (order[b.presence.activity] ?? 5) || a.name.localeCompare(b.name));
  const openSeats = lastState.players.filter((p) => p === null).length;
  for (const f of friends) {
    const li = document.createElement('li');
    li.className = 'friend-item';
    const atMyTable = f.presence.table === myRoomId;
    const invitedAt = recentlyInvited.get(f.code) || 0;
    const justInvited = Date.now() - invitedAt < 20000;
    li.innerHTML = `${avatarHTML(AVATARS[f.avatar] ? f.avatar : DEFAULT_AVATAR, 'av-sm')}
      <div class="friend-body"><strong>${escapeHTML(f.name)}</strong>
      <span><i class="presence-dot ${f.presence.online ? 'online' : ''}" aria-hidden="true"></i>${escapeHTML(presenceText(f.presence))}</span></div>
      <div class="friend-actions"></div>`;
    const actions = li.querySelector('.friend-actions');
    if (atMyTable) {
      actions.innerHTML = '<span class="friend-status">Here</span>';
    } else {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-secondary btn-xs';
      b.textContent = justInvited ? 'Invited ✓' : 'Invite';
      b.disabled = !f.presence.online || justInvited || openSeats === 0;
      b.title = !f.presence.online ? `${f.name} is offline. Share the link instead.` : '';
      b.addEventListener('click', async () => {
        b.disabled = true;
        if (await inviteFriend(f.code, f.name)) b.textContent = 'Invited ✓';
        else b.disabled = false;
      });
      actions.appendChild(b);
    }
    list.appendChild(li);
  }
}

function startFriendInvitePolling() {
  if (friendInviteTimer) return;
  refreshFriendInvites();
  friendInviteTimer = setInterval(() => {
    if (activeScreen() !== 'waitingRoom') {
      clearInterval(friendInviteTimer);
      friendInviteTimer = null;
      byId('friendsInvite').classList.add('hidden');
      return;
    }
    refreshFriendInvites();
  }, 10000);
}

// ─── Receiving an invite ────────────────────────────────────────────────────
let pendingInvite = null;
let invitePopTimer = null;

function hideInvitePop() {
  byId('invitePop').classList.add('hidden');
  pendingInvite = null;
  clearTimeout(invitePopTimer);
}

socket.on('tableInvite', (invite) => {
  if (!invite || invite.roomId === myRoomId) return;
  pendingInvite = invite;
  byId('invitePopAvatar').innerHTML = avatarHTML(invite.fromAvatar, 'av-md');
  byId('invitePopTitle').textContent = `${invite.from} invited you to ${GAME_NAMES[invite.gameType] || 'a game'}`;
  byId('invitePopMeta').textContent = `${matchLengthText(invite.gameType, invite)} · ${plural(invite.openSeats, 'seat')} open`;
  byId('invitePop').classList.remove('hidden');
  playSfx('yourTurn');
  vibrate([30, 50, 30]);
  clearTimeout(invitePopTimer);
  invitePopTimer = setTimeout(hideInvitePop, 45000);
  if (!isTouch) byId('btnInviteJoin').focus({ preventScroll: true });
});

byId('btnInviteJoin').addEventListener('click', () => {
  const invite = pendingInvite;
  hideInvitePop();
  if (invite) goToTable(invite.roomId);
});
byId('btnInviteDismiss').addEventListener('click', hideInvitePop);

// ═══════════════════════════════════════════════════════════ GAME STATE
socket.on('gameState', (state) => {
  const prev = lastState;
  lastState = state;
  selectedGame = state.gameType || selectedGame;

  if (state.phase === 'waiting') {
    if (activeScreen() !== 'waitingRoom') showScreen('waitingRoom');
    renderWaitingRoom(state);
    startFriendInvitePolling();
    const filledBefore = prev && prev.phase === 'waiting' ? prev.players.filter(Boolean).length : -1;
    if (filledBefore !== -1 && filledBefore !== state.players.filter(Boolean).length) refreshFriendInvites();
    return;
  }
  if (activeScreen() !== 'gameTable' && activeScreen() !== 'mobileGame') showScreen('gameTable');

  handleTransitions(prev, state);
  renderTable(state);
});

socket.on('gameOver', ({ winningTeam, winningSeats, scores }) => renderGameOver(winningTeam, scores, winningSeats));

socket.on('rematchStarted', ({ by, swapped }) => {
  closeModal('gameOverModal');
  lastTrick = null;
  showToast(`${by} started a rematch${swapped ? ' with partners swapped' : ''}. Good luck!`, 3200);
});

// ─── Whose move is it? ──────────────────────────────────────────────────────
// In Bridge the declarer also plays the dummy's cards, so the seat whose cards are
// played (currentSeat) and the player who acts (actorSeat) can differ. In Hearts
// everyone passes at once.
function actorOf(state) {
  return state.actorSeat !== undefined && state.actorSeat !== null ? state.actorSeat : state.currentSeat;
}

function isPending(state, seat) {
  if (seat === null || seat === undefined) return false;
  if (state.phase === 'passing') return !(state.passedSeats || []).includes(seat);
  return actorOf(state) === seat && ['bidding', 'playing', 'trump_selection', 'pulling'].includes(state.phase);
}

const isMyAction = (state) => mySeat !== null && isPending(state, mySeat);

function seatName(state, seat) {
  if (seat === mySeat) return 'You';
  const p = state.players[seat];
  return p ? p.name : `Player ${seat + 1}`;
}

function bidText(state, bid) {
  return state.gameType === 'spades' && bid === 0 ? 'Nil' : String(bid);
}

function handleTransitions(prev, next) {
  const newRound = !prev || prev.phase === 'waiting' || prev.phase === 'game_over' || prev.roundNumber !== next.roundNumber;
  if (newRound) {
    passSelection = [];
    passSent = false;
    caboSelection = [];
    pullPick = null;
    if (['bidding', 'playing', 'passing', 'trump_selection'].includes(next.phase)) {
      playSfx('start');
      triggerDealAnimation();
      lastTrick = null;
      readySent = false;
    }
  }
  if (!prev) return;

  // Card sounds
  const before = (prev.currentTrick || []).length;
  const after = (next.currentTrick || []).length;
  if (after > before) {
    const last = next.currentTrick[after - 1];
    if (!(mySeat !== null && last && last.seat === mySeat)) playSfx('cardOther');
  }

  // Capture each completed trick for "Last trick"
  if (next.phase === 'trick_pause' && next.currentTrick && next.currentTrick.length === next.players.length) {
    lastTrick = { round: next.roundNumber, cards: next.currentTrick.map((t) => ({ ...t })), winner: next.lastTrickWinner };
    if (prev.phase !== 'trick_pause') {
      playSfx('trickWin');
      const winner = next.players[next.lastTrickWinner];
      showBanner(`${next.lastTrickWinner === mySeat ? 'You take' : `${escapeHTML(winner ? winner.name : 'They')} takes`} the trick`, 1500);
    }
  }

  // Bid announcements (Judgement, Spades)
  if (next.bids && prev.bids && !newRound) {
    for (let seat = 0; seat < next.players.length; seat++) {
      if ((prev.bids[seat] === null || prev.bids[seat] === undefined) && next.bids[seat] !== null && next.bids[seat] !== undefined) {
        const who = seat === mySeat ? 'You bid' : `${escapeHTML(next.players[seat].name)} bids`;
        showBanner(`${who} <strong>${bidText(next, next.bids[seat])}</strong>`, 1400);
      }
    }
  }

  if (next.gameType === 'judgement') {
    if (prev.phase !== 'trump_selection' && next.phase === 'trump_selection') {
      const seat = next.trumpChooserSeat ?? next.lastBidWinnerSeat;
      const who = seat === mySeat ? 'You' : (next.players[seat] ? escapeHTML(next.players[seat].name) : 'They');
      const team = teamName(next, seat % 2);
      showBanner(`${escapeHTML(team)} won the bid. ${who} ${seat === mySeat ? 'choose' : 'chooses'} trump.`, 2600);
    }
    if (prev.phase === 'trump_selection' && next.phase === 'playing') {
      showBanner(`Trump is ${suitHTML(next.trumpSuit, true)}<br><small>${escapeHTML(teamName(next, next.contractTeam))} need ${next.contractTarget} · ${escapeHTML(teamName(next, next.defenderTeam))} need ${next.defenderTarget}</small>`, 3000);
    }
  }
  if (next.gameType === 'dehla' && !prev.trumpSuit && next.trumpSuit) {
    showBanner(`Trump is now ${suitHTML(next.trumpSuit, true)}`, 2600);
  }
  if (next.gameType === 'spades' && !newRound && !prev.spadesBroken && next.spadesBroken) {
    showBanner(`${suitHTML('spades', true)} are broken`, 1600);
  }
  if (next.gameType === 'hearts' && !newRound) {
    if (!prev.heartsBroken && next.heartsBroken) showBanner(`${suitHTML('hearts', true)} are broken`, 1600);
    if (prev.phase === 'passing' && next.phase === 'playing' && (next.receivedCards || []).length) {
      const from = (mySeat + 4 - ({ left: 1, right: 3, across: 2 }[prev.passDirection] || 0)) % 4;
      showBanner(`${escapeHTML(seatName(next, from))} passed you<br>${next.receivedCards.map((id) => cardShortHTML(id)).join(' ')}`, 2600);
    }
  }
  if (next.gameType === 'bridge') {
    const pa = prev.auction || [];
    const na = next.auction || [];
    if (!newRound && na.length > pa.length) {
      const { seat, call } = na[na.length - 1];
      showBanner(`${escapeHTML(seatName(next, seat))}: <strong>${callHTML(call)}</strong>`, 1300);
    }
    if (prev.phase === 'bidding' && next.phase === 'bidding_pause' && next.contract) {
      const c = next.contract;
      showBanner(`Contract: <strong>${contractHTML(c)}</strong> by ${escapeHTML(seatName(next, c.declarer))}<br><small>${escapeHTML(teamName(next, c.declarer % 2))} need ${c.level + 6} tricks</small>`, 2600);
    }
    if (prev.dummySeat === null && next.dummySeat !== null && next.dummySeat !== undefined) {
      const declarer = next.declarerSeat;
      if (declarer === mySeat) showToast('The dummy is face up. You play its cards too: tap them when it\'s the dummy\'s turn.', 4200);
      else if (next.dummySeat === mySeat) showToast('You\'re the dummy this deal. Your partner plays your cards.', 4200);
    }
  }

  if (!newRound) announceMoves(prev, next);

  if (prev.phase !== 'round_end' && next.phase === 'round_end') playSfx('roundOver');

  // Your turn: chime + vibration
  const myTurnNow = isMyAction(next);
  const myTurnBefore = isMyAction(prev) && prev.phase === next.phase && prev.currentSeat === next.currentSeat;
  if (mySeat !== null && myTurnNow && !myTurnBefore) {
    playSfx('yourTurn');
    vibrate(35);
  }
  if (!myTurnNow) {
    liftedCardId = null;
    caboSelection = [];
    pullPick = null;
  }
}

// ─── Badam Satti, Cabo, Teen Do Paanch ──────────────────────────────────────
const SUITS_ORDER = ['spades', 'hearts', 'diamonds', 'clubs'];
const BADAM_ORD = { A: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13 };
const BADAM_RANK = Object.fromEntries(Object.entries(BADAM_ORD).map(([r, v]) => [v, r]));
const caboPoints = (c) => (c.rank === 'JK' ? 0 : Math.min(10, BADAM_ORD[c.rank]));

/** Sends a move (Badam Satti, Cabo, Teen Do Paanch). */
function sendAction(action) {
  socket.emit('gameAction', action, (res) => res && res.error && showToast(res.error));
}

/** Teen Do Paanch: is it my turn to hand over a card? */
function choosingPull(state) {
  return state.gameType === 'teendopaanch' && state.phase === 'pulling' && isMyAction(state);
}

/** Cabo: what the selected cards make as a discard (mirrors the server's rules). */
function caboCombo(cards) {
  if (!cards.length) return null;
  if (cards.length === 1) return { kind: 'single' };
  const naturals = cards.filter((c) => c.rank !== 'JK');
  const jokers = cards.length - naturals.length;
  if (naturals.every((c) => c.rank === (naturals[0] || {}).rank)) return { kind: 'set' };
  if (cards.length < 3 || !naturals.every((c) => c.suit === naturals[0].suit)) return null;
  const vals = naturals.map((c) => BADAM_ORD[c.rank]).sort((a, b) => a - b);
  for (let i = 1; i < vals.length; i++) if (vals[i] === vals[i - 1]) return null;
  return vals[vals.length - 1] - vals[0] + 1 - vals.length <= jokers ? { kind: 'run' } : null;
}

function caboSelected(state) {
  const hand = (state.hands[mySeat] || []).filter((c) => !c.hidden);
  return caboSelection.map((id) => hand.find((c) => `${c.rank}_${c.suit}` === id)).filter(Boolean);
}

/** A small face-up card for the board and the piles. */
function miniCardHTML(card, { cls = '', attrs = '' } = {}) {
  if (card.rank === 'JK') return `<span class="mini-card joker ${cls}" ${attrs}>🃏</span>`;
  const red = RED_SUITS.has(card.suit);
  return `<span class="mini-card ${red ? 'red' : 'black'} ${cls}" ${attrs}><b>${card.rank}</b>${SUIT_SYMBOLS[card.suit]}</span>`;
}

function renderCenterBoard(state) {
  const el = $('centerBoard');
  if (!el) return;
  const show = BOARD_GAMES.has(state.gameType) && ['playing', 'round_end', 'game_over'].includes(state.phase);
  el.classList.toggle('hidden', !show);
  // Announcements move up out of the way of the layout and the piles.
  $('feltTable').classList.toggle('board-mode', BOARD_GAMES.has(state.gameType));
  if (!show) return;
  if (state.gameType === 'badam') el.innerHTML = badamBoardHTML(state);
  else el.innerHTML = caboBoardHTML(state);
  el.dataset.game = state.gameType;
}

/** The sevens layout: one row per suit, A to K, played cards face up. */
function badamBoardHTML(state) {
  const layout = state.layout || {};
  const mine = new Set(isMyAction(state) ? state.legalCards || [] : []);
  const rows = SUITS_ORDER.map((suit) => {
    const row = layout[suit];
    const cells = [];
    for (let v = 1; v <= 13; v++) {
      const id = `${BADAM_RANK[v]}_${suit}`;
      const down = row && v >= row.lo && v <= row.hi;
      const next = row ? v === row.lo - 1 || v === row.hi + 1 : v === 7;
      if (down) cells.push(miniCardHTML({ rank: BADAM_RANK[v], suit }, { cls: v === 7 ? 'seven' : '' }));
      else cells.push(`<span class="slot${next ? ' open' : ''}${mine.has(id) ? ' yours' : ''}" title="${next ? 'Can be played next' : ''}">${BADAM_RANK[v]}</span>`);
    }
    return `<div class="bd-row${row ? '' : ' closed'}"><span class="bd-suit">${suitHTML(suit)}</span>${cells.join('')}</div>`;
  }).join('');
  return `<div class="badam-board">${rows}</div>`;
}

/** Cabo: the deck and the last discard (the cards the next player may take). */
function caboBoardHTML(state) {
  const myTurn = state.phase === 'playing' && isMyAction(state);
  const selected = myTurn ? caboSelected(state) : [];
  const ready = myTurn && Boolean(caboCombo(selected)) && selected.length < (state.hands[mySeat] || []).length;
  const d = state.discard;
  const takeable = new Set(d ? d.takeable : []);
  const pile = d ? d.cards.map((c) => {
    const id = `${c.rank}_${c.suit}`;
    const can = ready && takeable.has(id);
    return miniCardHTML(c, { cls: `${takeable.has(id) ? 'takeable' : 'buried'}${can ? ' can-take' : ''}`, attrs: can ? `role="button" tabindex="0" data-take="${id}" aria-label="Take ${escapeHTML(cardName(c))}"` : '' });
  }).join('') : '';
  const by = d && d.by !== null && d.by !== undefined ? `${escapeHTML(seatName(state, d.by))} discarded` : 'Face up';
  const deckAttrs = ready && state.deckCount > 0 ? 'role="button" tabindex="0" data-take="deck" aria-label="Draw from the deck"' : '';
  return `
    <div class="cabo-board">
      <div class="cb-pile">
        <div class="cb-deck${ready && state.deckCount > 0 ? ' can-take' : ''}" ${deckAttrs}><span class="cb-back"></span><span class="cb-count">${state.deckCount}</span></div>
        <span class="cb-label">Deck</span>
      </div>
      <div class="cb-pile">
        <div class="cb-discard">${pile}</div>
        <span class="cb-label">${by}${d && d.kind === 'run' ? ' · take an end' : ''}</span>
      </div>
    </div>`;
}

function takeFromBoard(take) {
  const state = lastState;
  if (!state || state.gameType !== 'cabo' || !isMyAction(state)) return;
  const selected = caboSelected(state);
  if (!caboCombo(selected)) {
    showToast('First pick the cards to discard from your hand.');
    return;
  }
  const cardIds = caboSelection.slice();
  caboSelection = [];
  playSfx('cardSelf');
  sendAction({ type: 'discard', cardIds, take });
}

for (const boardId of ['centerBoard', 'm-centerBoard']) {
  const board = byId(boardId);
  board.addEventListener('click', (e) => {
    const t = e.target.closest('[data-take]');
    if (t) takeFromBoard(t.dataset.take);
  });
  board.addEventListener('keydown', (e) => {
    const t = e.target.closest('[data-take]');
    if (t && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      takeFromBoard(t.dataset.take);
    }
  });
}

/** The strip under the turn line: Badam Satti's Pass, Cabo's call and discard guide. */
function renderGameBar(state) {
  const bar = $('gameBar');
  if (!bar) return;
  let html = '';
  if (state.gameType === 'badam' && state.canPass) {
    html = '<span>No card in your hand fits the layout.</span><button type="button" class="btn btn-primary btn-sm" data-bar="pass">Pass</button>';
  } else if (state.gameType === 'cabo' && state.phase === 'playing' && isMyAction(state)) {
    const selected = caboSelected(state);
    const combo = caboCombo(selected);
    const pts = selected.reduce((a, c) => a + caboPoints(c), 0);
    let guide;
    if (!selected.length) guide = 'Pick cards to discard: one card, a set, or a run of 3+ in a suit.';
    else if (!combo) guide = 'Those cards don\'t go together. A set is one rank; a run is 3+ in a row in one suit.';
    else if (selected.length === (state.hands[mySeat] || []).length) guide = 'Keep at least one card.';
    else guide = `${combo.kind === 'single' ? 'One card' : combo.kind === 'set' ? `A set of ${selected.length}` : `A run of ${selected.length}`} (−${pts}). Now draw: tap the deck, or a highlighted discard.`;
    html = `<span class="gb-total">Hand <strong>${state.myTotal}</strong></span><span class="gb-guide">${guide}</span>
      <button type="button" class="btn btn-primary btn-sm cabo-call" data-bar="cabo"${state.canCabo ? '' : ` disabled title="You can call with ${state.callLimit} or less"`}>Cabo!</button>`;
  }
  const key = `${state.gameType}|${html}`;
  bar.classList.toggle('hidden', !html);
  if (bar.dataset.key === key) return;
  bar.dataset.key = key;
  bar.innerHTML = html;
}

for (const barId of ['gameBar', 'm-gameBar']) {
  byId(barId).addEventListener('click', (e) => {
    const b = e.target.closest('[data-bar]');
    if (!b || b.disabled) return;
    if (b.dataset.bar === 'pass') sendAction({ type: 'pass' });
    if (b.dataset.bar === 'cabo') {
      caboSelection = [];
      sendAction({ type: 'cabo' });
    }
  });
}

function pullSheetHTML(state) {
  const p = state.pull;
  const hand = (state.hands[mySeat] || []).filter((c) => !c.hidden);
  const pick = pullPick ? hand.find((c) => `${c.rank}_${c.suit}` === pullPick) : null;
  const mine = Object.entries(state.owedCounts || {}).filter(([k]) => Number(k.split('>')[0]) === mySeat).reduce((a, [, n]) => a + n, 0);
  return `
    <div class="as-head"><h3 id="actionTitle">Pull a card</h3><span class="as-secs" data-secs></span></div>
    <p class="as-context">You beat your target last deal: ${plural(mine, 'pull')} left from <strong>${escapeHTML(seatName(state, p.to))}</strong>.</p>
    <p class="as-help">Tap a card in your hand to give. ${escapeHTML(seatName(state, p.to))} must give back their highest card of that suit (maybe your own card, if they have nothing higher). Low cards in a suit where they're likely strong, especially trump, bring back the most.</p>
    <div class="pass-actions"><button type="button" class="btn btn-primary" data-pull-confirm${pick ? '' : ' disabled'}>${pick ? `Give ${cardShortHTML(pullPick)}` : 'Pick a card'}</button></div>
    <div class="as-timer"><span data-timer-fill></span></div>`;
}

/** Banners for moves that don't show up as a trick: Badam plays, Cabo turns, pulls. */
function announceMoves(prev, next) {
  if (next.gameType === 'badam') {
    const before = (prev.history || []).length;
    const moves = next.history || [];
    const m = moves[moves.length - 1];
    if (m && (moves.length > before || (prev.lastMove && JSON.stringify(prev.lastMove) !== JSON.stringify(m)))) {
      if (m.seat !== mySeat) playSfx('cardOther');
      if (m.type === 'pass') showBanner(`${escapeHTML(seatName(next, m.seat))} ${m.seat === mySeat ? 'pass' : 'passes'}`, 1100);
    }
  }
  if (next.gameType === 'cabo' && next.lastMove && JSON.stringify(next.lastMove) !== JSON.stringify(prev.lastMove) && next.lastMove.type === 'discard') {
    const m = next.lastMove;
    const who = escapeHTML(seatName(next, m.seat));
    const took = m.took === 'deck' ? (m.drew ? `drew ${miniCardHTML(m.drew)}` : 'drew from the deck') : `took ${miniCardHTML(m.took)}`;
    if (m.seat !== mySeat) playSfx('cardOther');
    showBanner(`${who} ${m.seat === mySeat ? 'discarded' : 'discards'} ${m.discarded.map((c) => miniCardHTML(c)).join('')}<br><small>and ${took}</small>`, 1800);
  }
  if (next.gameType === 'cabo' && prev.phase === 'playing' && next.phase !== 'playing' && next.lastRoundSummary) {
    const c = next.lastRoundSummary.caller;
    showBanner(`${escapeHTML(seatName(next, c))} ${c === mySeat ? 'call' : 'calls'} <strong>Cabo!</strong>`, 1600);
  }
  if (next.gameType === 'teendopaanch') {
    if (prev.phase === 'trump_selection' && next.trumpSuit && !prev.trumpSuit) {
      showBanner(`${escapeHTML(seatName(next, next.trumpCallerSeat))} ${next.trumpCallerSeat === mySeat ? 'call' : 'calls'} ${suitHTML(next.trumpSuit, true)}`, 2200);
    }
    const log = next.pullLog || [];
    if (log.length > (prev.pullLog || []).length) {
      const p = log[log.length - 1];
      if (p.gave && p.from === mySeat) showBanner(`You gave ${escapeHTML(seatName(next, p.to))} ${miniCardHTML(p.gave)}<br><small>and got back ${miniCardHTML(p.got)}</small>`, 2600);
      else if (p.gave && p.to === mySeat) showBanner(`${escapeHTML(seatName(next, p.from))} gave you ${miniCardHTML(p.gave)}<br><small>and took ${miniCardHTML(p.got)}</small>`, 2600);
      else showBanner(`${escapeHTML(seatName(next, p.from))} pulls a card from ${escapeHTML(seatName(next, p.to))}`, 1600);
    }
  }
}

// ─── Table rendering ────────────────────────────────────────────────────────
function renderTable(state) {
  renderScores(state);
  renderRoundPanel(state);
  renderPlayers(state);
  renderOpponentHands(state);
  renderDummy(state);
  renderTrickArea(state);
  renderCenterBoard(state);
  renderMyHand(state);
  renderTurnLine(state);
  renderGameBar(state);
  renderTurnClocks(state);
  renderActionSheet(state);
  renderRoundEnd(state);
  if (state.phase !== 'game_over') closeModal('gameOverModal');
  const hasLast = Boolean(lastTrick && lastTrick.round === state.roundNumber);
  for (const id of ['btnLastTrick', 'm-btnLastTrick']) {
    byId(id).disabled = !hasLast;
    byId(id).classList.toggle('hidden', BOARD_GAMES.has(state.gameType));
  }
}

function teamScores(state) {
  return state.roundWins || state.teamScore || [0, 0];
}

const seatList = (state) => state.players.map((_, s) => s);

/** Seats ordered best first (lowest score, or highest in Teen Do Paanch). */
function soloStandings(state, scores = state.scores) {
  const sc = scores || seatList(state).map(() => 0);
  const dir = HIGH_WINS.has(state.gameType) ? -1 : 1;
  return seatList(state).sort((a, b) => dir * (sc[a] - sc[b]) || a - b);
}

function shortName(state, seat, max = 8) {
  const name = seatName(state, seat);
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

function renderScores(state) {
  const solo = isSolo(state.gameType);
  document.querySelector('.hud-scores').classList.toggle('solo', solo);
  byId('soloScores').classList.toggle('hidden', !solo);
  const teamIds = [['teamLabelNS', 'scoreNS', 'm-teamLabelNS', 'm-scoreNS'], ['teamLabelEW', 'scoreEW', 'm-teamLabelEW', 'm-scoreEW']];

  if (solo) {
    const scores = state.scores || seatList(state).map(() => 0);
    const order = soloStandings(state);
    const low = scores[order[0]];
    byId('soloScores').innerHTML = order.map((s) => `
      <li class="${s === mySeat ? 'mine' : ''}">${avatarHTML(state.players[s] ? state.players[s].avatar : DEFAULT_AVATAR, 'av-xs')}
        <span class="ss-name">${escapeHTML(seatName(state, s))}${scores[s] === low ? ' <span class="ss-lead" title="Leading">★</span>' : ''}</span>
        <span class="ss-score">${scores[s]}</span></li>`).join('');
    // Phone header: you on the left, the leader (or the next best) on the right.
    const me = mySeat === null ? order[0] : mySeat;
    const other = order[0] === me ? order[1] : order[0];
    $('teamLabelNS').textContent = seatName(state, me);
    $('scoreNS').textContent = scores[me];
    $('teamLabelEW').textContent = `${order[0] === me ? 'Next' : 'Leader'}: ${shortName(state, other)}`;
    $('scoreEW').textContent = scores[other];
    for (const [i, ids] of teamIds.entries()) {
      for (const id of ids) byId(id).closest('.score-team, .m-team-info').classList.toggle('team-mine', i === 0);
    }
    const soloGoals = {
      hearts: `Points · lowest score wins when someone reaches ${state.targetScore}`,
      cabo: `Points · lowest score wins when someone reaches ${state.targetScore}`,
      badam: `Penalty points · lowest after ${plural(state.totalRounds, 'deal')} wins`,
      teendopaanch: `Tricks over target · highest after ${plural(state.totalRounds, 'deal')} wins`,
    };
    byId('scoreGoal').textContent = soloGoals[state.gameType] || '';
    return;
  }

  const scores = teamScores(state);
  $('teamLabelNS').textContent = teamName(state, 0);
  $('teamLabelEW').textContent = teamName(state, 1);
  $('scoreNS').textContent = scores[0];
  $('scoreEW').textContent = scores[1];
  for (const [team, ids] of teamIds.entries()) {
    for (const id of ids) byId(id).closest('.score-team, .m-team-info').classList.toggle('team-mine', myTeam() === team);
  }
  const goals = {
    judgement: `Rounds won · first to ${state.maxRoundWinsToClinch || Math.floor(state.totalRounds / 2) + 1} takes the match`,
    dehla: `Rounds won · most after ${plural(state.totalRounds, 'round')} takes the match`,
    spades: `Points · first to ${state.targetScore} wins`,
    bridge: `Points · most after ${plural(state.totalRounds, 'deal')} wins`,
  };
  byId('scoreGoal').textContent = goals[state.gameType] || '';
}

function teamTricks(state, team) {
  return (state.tricks[team] || 0) + (state.tricks[team + 2] || 0);
}

function progressRow(label, tag, value, target, unit, mine) {
  const pct = target ? Math.min(100, Math.round((value / target) * 100)) : 0;
  return `
    <div class="pr-row${mine ? ' mine' : ''}">
      <div class="pr-top"><span class="pr-name">${escapeHTML(label)}${tag ? ` <span class="tag tag-role">${tag}</span>` : ''}</span><span class="pr-value">${value} / ${target} ${unit}</span></div>
      <div class="pr-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${target}" aria-valuenow="${value}" aria-label="${escapeHTML(label)}"><span style="width:${pct}%"></span></div>
    </div>`;
}

function textRow(label, valueHTML, mine) {
  return `<div class="pr-row${mine ? ' mine' : ''}"><div class="pr-top"><span class="pr-name">${escapeHTML(label)}</span><span class="pr-value">${valueHTML}</span></div></div>`;
}

function vulnerabilityText(state) {
  const v = state.vulnerable || [false, false];
  if (v[0] && v[1]) return 'Both sides vulnerable';
  if (!v[0] && !v[1]) return 'Nobody vulnerable';
  return `${teamName(state, v[0] ? 0 : 1)} vulnerable`;
}

/** Bridge auction as a grid, one column per seat in play order starting West. */
function auctionTableHTML(state, { maxRows = 8 } = {}) {
  const order = [1, 2, 3, 0];
  const cells = [];
  for (let i = 0; i < order.indexOf(state.dealerSeat); i++) cells.push('<td></td>');
  for (const { call } of state.auction || []) cells.push(`<td>${callHTML(call)}</td>`);
  if (state.phase === 'bidding') cells.push('<td class="auc-next">?</td>');
  const rows = [];
  for (let i = 0; i < cells.length; i += 4) rows.push(`<tr>${cells.slice(i, i + 4).join('')}</tr>`);
  const head = order.map((s) => {
    const cls = [s === state.dealerSeat ? 'auc-dealer' : '', !isSolo(state.gameType) && s % 2 === myTeam() ? 'auc-us' : ''].filter(Boolean).join(' ');
    return `<th class="${cls}" title="${escapeHTML(seatName(state, s))}${s === state.dealerSeat ? ' (dealer)' : ''}">${escapeHTML(shortName(state, s, 7))}</th>`;
  }).join('');
  return `<table class="auction"><thead><tr>${head}</tr></thead><tbody>${rows.slice(-maxRows).join('')}</tbody></table>`;
}

function renderRoundPanel(state) {
  const word = roundWord(state.gameType);
  const counted = countedRounds(state.gameType);
  $('roundLabel').textContent = isMobile
    ? `${word[0]}${state.roundNumber}${counted ? `/${state.totalRounds}` : ''}`
    : `${word} ${state.roundNumber}${counted ? ` of ${state.totalRounds}` : ''}`;
  const trump = $('trumpLabel');
  let note = '';
  let progressHTML = '';
  let compact = '';

  if (state.gameType === 'judgement') {
    if (state.trumpSuit) trump.innerHTML = `${suitHTML(state.trumpSuit, true)} trump`;
    else trump.textContent = state.phase === 'trump_selection' ? 'Choosing trump…' : 'Bidding';
    if (state.contractTarget) {
      const c = state.contractTeam;
      const d = state.defenderTeam;
      const cv = teamTricks(state, c);
      const dv = teamTricks(state, d);
      progressHTML = progressRow(teamName(state, c), 'Called trump', cv, state.contractTarget, 'tricks', c === myTeam())
        + progressRow(teamName(state, d), 'Defending', dv, state.defenderTarget, 'tricks', d === myTeam());
      compact = `${escapeHTML(teamName(state, c))} <strong>${cv}/${state.contractTarget}</strong> · ${escapeHTML(teamName(state, d))} <strong>${dv}/${state.defenderTarget}</strong>`;
      note = 'The first team to reach its target wins the round.';
    } else {
      const bids = state.bids || [];
      const sums = [0, 1].map((t) => [t, t + 2].map((s) => bids[s]).filter((b) => b !== null && b !== undefined));
      progressHTML = [0, 1].map((t) => textRow(teamName(state, t), sums[t].length ? `bid ${sums[t].join(' + ')}` : 'no bids yet', t === myTeam())).join('');
      compact = 'Bidding: the higher team total picks trump';
      note = 'Each player bids 6–13. The team with the higher total picks trump.';
    }
  } else if (state.gameType === 'dehla') {
    if (state.trumpSuit) trump.innerHTML = `${suitHTML(state.trumpSuit, true)} trump`;
    else if (state.potentialTrumpSuit) trump.innerHTML = `${suitHTML(state.potentialTrumpSuit)} may become trump`;
    else trump.textContent = 'No trump yet';
    const tens = state.teamTensCaptured || [0, 0];
    progressHTML = [0, 1].map((t) => progressRow(teamName(state, t), '', tens[t], 3, 'tens', t === myTeam())).join('');
    compact = `${escapeHTML(teamName(state, 0))} <strong>${plural(tens[0], 'ten')}</strong> · ${escapeHTML(teamName(state, 1))} <strong>${plural(tens[1], 'ten')}</strong>`;
    note = 'Capture 3 of the four 10s to win the round. 2–2 is a draw.';
  } else if (state.gameType === 'spades') {
    trump.innerHTML = `${suitHTML('spades', true)} trump${state.spadesBroken ? ' · broken' : ''}`;
    const bids = state.bids || [];
    const bags = state.teamBags || [0, 0];
    if (state.phase === 'bidding') {
      progressHTML = [0, 1].map((t) => {
        const made = [t, t + 2].filter((s) => bids[s] !== null && bids[s] !== undefined).map((s) => `${shortName(state, s)} ${bidText(state, bids[s])}`);
        return textRow(teamName(state, t), made.length ? escapeHTML(made.join(' · ')) : 'no bids yet', t === myTeam());
      }).join('');
      compact = 'Bidding: the tricks you\'ll take, or Nil';
      note = 'Bid the tricks you expect to take, or Nil to take none (+100 / −100). ';
    } else {
      const rows = [];
      const bits = [];
      for (const t of [0, 1]) {
        const contractSeats = [t, t + 2].filter((s) => bids[s] !== 0);
        const took = contractSeats.reduce((a, s) => a + (state.tricks[s] || 0), 0);
        const target = (state.teamBids || [])[t] ?? contractSeats.reduce((a, s) => a + (bids[s] || 0), 0);
        const nils = [t, t + 2].filter((s) => bids[s] === 0)
          .map((s) => `${escapeHTML(shortName(state, s))} Nil ${(state.tricks[s] || 0) === 0 ? '✓' : '✗'}`).join(' ');
        rows.push(progressRow(teamName(state, t), nils, took, target, 'tricks', t === myTeam()));
        bits.push(`${escapeHTML(teamName(state, t))} <strong>${took}/${target}</strong>`);
      }
      progressHTML = rows.join('');
      compact = bits.join(' · ');
    }
    note += `Bags: ${bags[0]} for ${teamName(state, 0)}, ${bags[1]} for ${teamName(state, 1)}. 10 bags cost 100.`;
  } else if (state.gameType === 'hearts') {
    const dir = state.passDirection;
    if (state.phase === 'passing') trump.textContent = `Passing ${PASS_WORDS[dir] || ''}`;
    else trump.innerHTML = `${suitHTML('hearts')} ${state.heartsBroken ? 'broken' : 'not broken'}`;
    const hp = state.handPoints || [0, 0, 0, 0];
    progressHTML = [0, 1, 2, 3].map((s) => textRow(seatName(state, s), `${plural(hp[s], 'point')} this hand`, s === mySeat)).join('');
    compact = [0, 1, 2, 3].map((s) => `${escapeHTML(shortName(state, s, 6))} <strong>${hp[s]}</strong>`).join(' · ');
    if (state.phase === 'passing') note = `Pass 3 cards ${PASS_WORDS[dir] || ''}. Hearts are 1 point each and the Q♠ is 13.`;
    else if (dir === 'hold') note = 'No passing this hand. Hearts are 1 point each, the Q♠ is 13.';
    else note = 'Hearts are 1 point each, the Q♠ is 13. Take all 26 to shoot the moon.';
  } else if (state.gameType === 'badam') {
    trump.innerHTML = state.layout && SUITS_ORDER.some((s) => state.layout[s]) ? 'Sevens' : `7${suitHTML('hearts')} starts`;
    const counts = state.handCounts || [];
    progressHTML = seatList(state).map((s) => textRow(seatName(state, s), plural(counts[s] || 0, 'card'), s === mySeat)).join('');
    compact = seatList(state).map((s) => `${escapeHTML(shortName(state, s, 6))} <strong>${counts[s] || 0}</strong>`).join(' · ');
    note = 'Play a 7, or the next card up or down from a row. No card fits? Pass. Cards left at the end count against you.';
  } else if (state.gameType === 'cabo') {
    trump.textContent = `Call at ${state.callLimit} or less`;
    const counts = state.handCounts || [];
    progressHTML = seatList(state).map((s) => textRow(seatName(state, s), `${plural(counts[s] || 0, 'card')}${s === mySeat && state.myTotal !== null ? ` · ${state.myTotal} in hand` : ''}`, s === mySeat)).join('');
    compact = `Your hand: <strong>${state.myTotal ?? '–'}</strong> · deck ${state.deckCount}`;
    note = `A = 1, J/Q/K = 10, jokers 0. Caught calling? +${state.penalty} on top of your hand.`;
  } else if (state.gameType === 'teendopaanch') {
    if (state.trumpSuit) trump.innerHTML = `${suitHTML(state.trumpSuit, true)} trump`;
    else trump.textContent = 'Calling trump…';
    const targets = state.targets || [];
    progressHTML = seatList(state).map((s) => progressRow(seatName(state, s), `needs ${targets[s]}`, state.tricks[s] || 0, targets[s], 'tricks', s === mySeat)).join('');
    compact = seatList(state).map((s) => `${escapeHTML(shortName(state, s, 6))} <strong>${state.tricks[s] || 0}/${targets[s]}</strong>`).join(' · ');
    note = state.phase === 'pulling'
      ? 'Pulling: whoever beat their target last deal hands over a card and gets back the other player\'s highest of that suit.'
      : 'Tricks over your target let you pull cards next deal; tricks short let others pull from you.';
  } else if (state.gameType === 'bridge') {
    const c = state.contract;
    if (c) trump.innerHTML = `${contractHTML(c)} by ${escapeHTML(seatName(state, c.declarer))}`;
    else trump.textContent = state.phase === 'bidding' ? 'Auction' : 'No contract';
    if (!c || state.phase === 'bidding') {
      progressHTML = auctionTableHTML(state);
      const calls = (state.auction || []).slice(-4).map(({ seat, call }) => `${escapeHTML(shortName(state, seat, 6))} ${callHTML(call)}`);
      compact = calls.length ? calls.join(' · ') : (state.dealerSeat === mySeat ? 'You deal and call first' : `${escapeHTML(seatName(state, state.dealerSeat))} deals and calls first`);
      note = `${vulnerabilityText(state)}. Dealer: ${seatName(state, state.dealerSeat)}.`;
    } else {
      const decl = c.declarer % 2;
      const need = c.level + 6;
      const dv = teamTricks(state, decl);
      const ov = teamTricks(state, 1 - decl);
      progressHTML = progressRow(teamName(state, decl), 'Declaring', dv, need, 'tricks', decl === myTeam())
        + progressRow(teamName(state, 1 - decl), 'Defending', ov, 14 - need, 'to defeat', decl !== myTeam());
      compact = `${contractHTML(c)} · ${escapeHTML(teamName(state, decl))} <strong>${dv}/${need}</strong> · ${escapeHTML(teamName(state, 1 - decl))} <strong>${ov}/${14 - need}</strong>`;
      note = `${vulnerabilityText(state)}.`;
    }
  }

  if (isMobile) byId('m-roundProgress').innerHTML = compact;
  else byId('roundProgress').innerHTML = progressHTML;
  byId('roundNote').textContent = note;
}

function renderPlayers(state) {
  const solo = isSolo(state.gameType);
  // Hide the places nobody sits at this table.
  for (const dir of ALL_DIRS) {
    const zone = $(`zone${dir}`);
    if (zone) zone.classList.toggle('seat-unused', seatAtDir(dir) === null);
  }
  const top = $('zoneNorth') && $('zoneNorth').parentElement;
  if (top && top.classList.contains('m-top-row')) top.dataset.count = String(['NorthWest', 'North', 'NorthEast'].filter((d) => seatAtDir(d) !== null).length);
  for (let s = 0; s < state.players.length; s++) {
    const dir = visualDir(s);
    const zone = $(`zone${dir}`);
    const p = state.players[s];
    if (!zone) continue;
    const bid = state.bids ? state.bids[s] : null;
    const hasBid = bid !== null && bid !== undefined;
    const tricks = state.tricks ? state.tricks[s] || 0 : 0;
    const showTricks = !['bidding', 'passing'].includes(state.phase);
    let stat = '';
    const roleTags = [];
    if (state.gameType === 'judgement' || state.gameType === 'spades') {
      stat = [hasBid ? `Bid ${bidText(state, bid)}` : '', showTricks ? plural(tricks, 'trick') : ''].filter(Boolean).join(' · ');
    } else if (state.gameType === 'hearts') {
      const hp = (state.handPoints || [])[s] || 0;
      const total = (state.scores || [])[s] || 0;
      stat = state.phase === 'passing'
        ? ((state.passedSeats || []).includes(s) ? 'Passed ✓' : 'Choosing…')
        : `${total} pts${hp && ['playing', 'trick_pause'].includes(state.phase) ? ` · +${hp} now` : ''}`;
    } else if (state.gameType === 'badam') {
      const count = (state.handCounts || [])[s] || 0;
      const last = [...(state.history || [])].reverse().find((m) => m.seat === s);
      stat = `${plural(count, 'card')}${last && last.type === 'pass' && state.phase === 'playing' ? ' · passed' : ''}`;
    } else if (state.gameType === 'cabo') {
      const count = (state.handCounts || [])[s] || 0;
      const known = s === mySeat ? [] : ((state.knownHeld || [])[s] || []);
      stat = `${plural(count, 'card')}${known.length ? ` · has ${known.map(cardShortHTML).join('')}` : ''}`;
      if (s === state.dealerSeat) roleTags.push('Dealer');
    } else if (state.gameType === 'teendopaanch') {
      const target = (state.targets || [])[s];
      stat = state.phase === 'trump_selection' ? `needs ${target}` : `${tricks} / ${target} tricks`;
      if (state.phase !== 'trump_selection' && s === state.trumpCallerSeat) roleTags.push('Called trump');
      if (s === state.dealerSeat) roleTags.push('Dealer');
    } else if (state.gameType === 'bridge') {
      if (state.phase === 'bidding' || !state.contract) {
        const calls = (state.auction || []).filter((a) => a.seat === s);
        stat = calls.length ? callHTML(calls[calls.length - 1].call) : '';
        if (s === state.dealerSeat) roleTags.push('Dealer');
      } else {
        if (s === state.contract.declarer) roleTags.push('Declarer');
        if (s === state.contract.dummy) roleTags.push('Dummy');
        stat = plural(tricks, 'trick');
      }
    } else {
      stat = showTricks ? plural(tricks, 'trick') : '';
    }
    const tags = [
      s === mySeat || solo ? '' : (mySeat !== null && s === (mySeat + 2) % 4 ? '<span class="tag tag-partner">Partner</span>' : ''),
      ...roleTags.map((t) => `<span class="tag tag-role">${t}</span>`),
      p && p.isBot ? '<span class="tag tag-ai">AI</span>' : '',
    ].join('');
    const name = s === mySeat ? 'You' : (p ? p.name : 'Open seat');
    const sig = `${name}|${p && p.avatar}|${stat}|${tags}`;
    if (zone.dataset.sig !== sig) {
      zone.dataset.sig = sig;
      const reactable = s !== mySeat;
      zone.innerHTML = `
        <${reactable ? 'button type="button"' : 'div'} class="pz-avatar" data-seat="${s}" ${reactable ? `aria-label="Send ${escapeHTML(name)} a reaction"` : ''}>${avatarHTML(p ? p.avatar : DEFAULT_AVATAR, isMobile ? 'av-sm' : 'av-lg')}</${reactable ? 'button' : 'div'}>
        <div class="pz-info">
          <div class="pz-name">${escapeHTML(name)}${tags}</div>
          <div class="pz-stat">${stat}</div>
        </div>
        <div class="turn-clock" id="${isMobile ? 'm-' : ''}clock${dir}" aria-hidden="true"><div class="clock-ring"></div></div>`;
    }
    const mine = solo ? s === mySeat : s % 2 === myTeam();
    zone.classList.toggle('team-mine', mine);
    zone.classList.toggle('team-theirs', !mine);
    const active = state.phase === 'passing'
      ? isPending(state, s)
      : state.currentSeat === s && ['playing', 'bidding', 'trump_selection'].includes(state.phase);
    zone.classList.toggle('active-seat', active);
  }
}

/** The Bridge dummy's seat when its cards are shown face up on the felt, else null. */
function dummyVisible(state) {
  if (state.gameType !== 'bridge') return null;
  const d = state.dummySeat;
  if (d === null || d === undefined || d === mySeat) return null;
  if (visualDir(d) === 'South') return null; // a spectator already sees that hand at the bottom
  if (!['playing', 'trick_pause'].includes(state.phase)) return null;
  return d;
}

function renderOpponentHands(state) {
  if (isMobile) return;
  const dummy = dummyVisible(state);
  const board = BOARD_GAMES.has(state.gameType); // the middle is busy; counts show by each player
  for (const dir of ['West', 'North', 'East']) {
    const seat = seatAtDir(dir);
    const el = byId(`hand${dir}`);
    const count = board || seat === null || seat === dummy ? 0 : state.handCounts[seat] || 0;
    if (el.childElementCount === count) continue;
    el.innerHTML = '<div class="card-back"></div>'.repeat(count);
  }
}

/** Bridge: the dummy's cards, face up by suit. The declarer taps them to play. */
function renderDummy(state) {
  const el = $('dummyHand');
  if (!el) return;
  const d = dummyVisible(state);
  // Desktop: a dummy at North gets its own row between that player and the felt.
  document.querySelector('.table-scene').classList.toggle('dummy-north-on', d !== null && visualDir(d) === 'North');
  if (d === null) {
    el.classList.add('hidden');
    el.dataset.sig = '';
    return;
  }
  const cards = (state.hands[d] || []).filter((c) => !c.hidden);
  const canPlay = mySeat !== null && state.phase === 'playing' && state.currentSeat === d && actorOf(state) === mySeat;
  const legal = new Set(canPlay ? state.legalCards || [] : []);
  const sig = `${d}|${cards.map((c) => c.rank + c.suit).join(',')}|${canPlay}|${[...legal].join(',')}|${liftedCardId}`;
  if (el.dataset.sig === sig) return;
  el.dataset.sig = sig;
  const sorted = sortHand(cards, state.trumpSuit);
  const allSuits = ['spades', 'hearts', 'diamonds', 'clubs'];
  const suitOrder = state.trumpSuit ? [state.trumpSuit, ...allSuits.filter((s) => s !== state.trumpSuit)] : allSuits;
  const rows = suitOrder.map((suit) => {
    const chips = sorted.filter((c) => c.suit === suit).map((c) => {
      const id = `${c.rank}_${c.suit}`;
      const playable = legal.has(id);
      return `<button type="button" class="dh-card${playable ? ' playable' : ''}${liftedCardId === id ? ' lifted' : ''}" data-dummy-card="${id}"${playable ? '' : ' aria-disabled="true"'} aria-label="${escapeHTML(cardName(c))} from the dummy">${c.rank}</button>`;
    }).join('');
    return `<div class="dh-row"><span class="dh-suit">${suitHTML(suit)}</span>${chips || '<span class="dh-void">—</span>'}</div>`;
  }).join('');
  el.className = `dummy-hand dummy-${visualDir(d).toLowerCase()}${canPlay ? ' my-turn' : ''}`;
  el.innerHTML = `<div class="dh-label">Dummy · ${escapeHTML(seatName(state, d))}${canPlay ? ' · <strong>your play</strong>' : ''}</div>${rows}`;
}

document.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-dummy-card]');
  if (!chip || !lastState) return;
  const state = lastState;
  const id = chip.dataset.dummyCard;
  if (!chip.classList.contains('playable')) {
    const dummyTurn = state.phase === 'playing' && state.currentSeat === state.dummySeat;
    if (actorOf(state) !== mySeat) showToast('Wait for your turn.');
    else showToast(dummyTurn ? illegalReason(state, id) : 'This time, play from your own hand.');
    return;
  }
  if (isTouch && liftedCardId !== id) {
    liftedCardId = id;
    renderDummy(state);
    return;
  }
  liftedCardId = null;
  playSfx('cardSelf');
  socket.emit('playCard', { cardId: id }, (res) => res && res.error && showToast(res.error));
});

function renderTrickArea(state) {
  const trickEl = $('trickArea');
  trickEl.classList.toggle('hidden', BOARD_GAMES.has(state.gameType));
  const winner = state.phase === 'trick_pause' ? state.lastTrickWinner : null;
  const sig = `${(state.currentTrick || []).map((t) => `${t.seat}:${t.card && t.card.rank}${t.card && t.card.suit}`).join(',')}|${winner}|${state.trumpSuit}`;
  if (trickEl.dataset.sig !== sig) {
    trickEl.dataset.sig = sig;
    for (const dir of SEAT_LABELS) $(`trick${dir}`).innerHTML = '';
    for (const item of state.currentTrick || []) {
      if (!item || !item.card || item.card.hidden) continue;
      const slot = $(`trick${visualDir(item.seat)}`);
      const p = state.players[item.seat];
      const c = buildCardElement(item.card, { playable: false, inTrick: true });
      c.classList.add('trick-card');
      if (winner === item.seat) c.classList.add('winner');
      slot.appendChild(c);
      const tag = document.createElement('span');
      tag.className = 'trick-name';
      tag.textContent = item.seat === mySeat ? 'You' : (p ? p.name : '');
      slot.appendChild(tag);
    }
  }
  const center = trickEl.querySelector('.center-suit');
  if (center) {
    let mark = CENTER_MARKS[state.gameType] || '';
    if (state.trumpSuit) mark = SUIT_SYMBOLS[state.trumpSuit];
    else if (state.gameType === 'bridge' && !state.contract) mark = '';
    center.textContent = mark;
  }
  applyTrickFlyAnimation(state);
}

function applyTrickFlyAnimation(state) {
  const trickArea = $('trickArea');
  trickArea.classList.remove('fly-south', 'fly-west', 'fly-north', 'fly-east');
  if (state.phase !== 'trick_pause' || state.lastTrickWinner === null || state.lastTrickWinner === undefined) return;
  trickArea.classList.add(`fly-${visualDir(state.lastTrickWinner).toLowerCase()}`);
}

/** Trump first, then suits alternating colour; high to low within a suit. */
function sortHand(hand, trump) {
  const base = ['spades', 'hearts', 'clubs', 'diamonds'];
  let order = base;
  if (trump) {
    const rest = base.filter((s) => s !== trump);
    const trumpRed = RED_SUITS.has(trump);
    const opposite = rest.filter((s) => RED_SUITS.has(s) !== trumpRed);
    const same = rest.filter((s) => RED_SUITS.has(s) === trumpRed);
    order = [trump, opposite[0], same[0], opposite[1]].filter(Boolean);
  }
  return [...hand].sort((a, b) => order.indexOf(a.suit) - order.indexOf(b.suit) || RANK_VALUES[b.rank] - RANK_VALUES[a.rank]);
}

function buildCardElement(card, { playable = false, dimmed = false, inTrick = false } = {}) {
  const el = document.createElement('div');
  el.className = `card ${card.suit}`;
  if (dimmed) el.classList.add('illegal');
  if (card.rank === 'JK') {
    el.classList.add('joker', card.suit === 'red' ? 'joker-red' : 'joker-black');
    el.innerHTML = `
      <div class="rank"><span>J</span><span class="suit-mini">★</span></div>
      <div class="pip-center">🃏</div>
      <div class="rank rank-bottom"><span>J</span><span class="suit-mini">★</span></div>`;
  } else {
    const sym = SUIT_SYMBOLS[card.suit];
    el.innerHTML = `
    <div class="rank"><span>${card.rank}</span><span class="suit-mini">${sym}</span></div>
    <div class="pip-center">${sym}</div>
    <div class="rank rank-bottom"><span>${card.rank}</span><span class="suit-mini">${sym}</span></div>`;
  }
  el.setAttribute('role', inTrick ? 'img' : 'button');
  el.setAttribute('aria-label', cardName(card) + (dimmed ? ' (can\'t play now)' : ''));
  if (!inTrick) {
    el.tabIndex = playable ? 0 : -1;
    el.setAttribute('aria-disabled', String(!playable));
  }
  return el;
}

function ledSuit(state) {
  return state.currentTrick && state.currentTrick.length ? state.currentTrick[0].card.suit : null;
}

/** Hearts passing: may I pick cards right now? */
function choosingPass(state) {
  return state.gameType === 'hearts' && state.phase === 'passing' && isMyAction(state) && !passSent;
}

function renderMyHand(state) {
  const handEl = $('handSouth');
  const seatToShow = mySeat === null ? 0 : mySeat;
  const raw = (state.hands[seatToShow] || []).filter((c) => !c.hidden);
  // Badam Satti and Cabo hands come sorted from the server (aces low, jokers first).
  const hand = BOARD_GAMES.has(state.gameType) ? raw : sortHand(raw, state.trumpSuit);
  const legal = new Set(state.legalCards || []);
  const caboTurn = state.gameType === 'cabo' && isMyAction(state);
  const pulling = choosingPull(state);
  const isMyTurn = mySeat !== null && state.phase === 'playing' && state.currentSeat === mySeat && actorOf(state) === mySeat && !caboTurn;
  const passing = choosingPass(state);
  const received = new Set(state.phase === 'passing' ? [] : state.receivedCards || []);
  let picked = new Set(passing ? passSelection : (state.phase === 'passing' ? state.myPass || [] : []));
  if (caboTurn) picked = new Set(caboSelection);
  if (pulling && pullPick) picked = new Set([pullPick]);
  // Rows: one on a wide screen, two on a phone. Big Badam Satti hands (up to 26 cards)
  // use smaller cards in more rows.
  const compact = hand.length > 13;
  const perRow = compact ? (isMobile ? 9 : 13) : (isMobile ? 8 : 16);
  const rowCount = Math.max(1, Math.ceil(hand.length / perRow));
  const twoRows = rowCount > 1;

  const sig = `${hand.map((c) => c.rank + c.suit).join(',')}|${isMyTurn ? [...legal].sort().join(',') : state.phase}|${liftedCardId}|${twoRows}|${amSpectator}|${passing}|${caboTurn}|${pulling}|${[...picked].join(',')}|${[...received].join(',')}`;
  if (handEl.dataset.sig === sig) return;
  handEl.dataset.sig = sig;
  handEl.innerHTML = '';
  handEl.classList.toggle('two-rows', twoRows);
  handEl.classList.toggle('my-turn', isMyTurn || passing || caboTurn || pulling);

  const size = Math.ceil(hand.length / rowCount);
  const rows = [];
  for (let i = 0; i < hand.length; i += size) rows.push(hand.slice(i, i + size));
  if (!rows.length) rows.push([]);
  handEl.classList.toggle('compact', compact);
  for (const rowCards of rows) {
    const row = document.createElement('div');
    row.className = 'hand-row';
    let prevSuit = null;
    for (const card of rowCards) {
      const id = `${card.rank}_${card.suit}`;
      const playable = passing || caboTurn || pulling || (isMyTurn && legal.has(id));
      const dimmed = isMyTurn && !playable;
      const c = buildCardElement(card, { playable, dimmed });
      c.dataset.id = id;
      if (prevSuit && prevSuit !== card.suit) c.classList.add('suit-break');
      if (playable) c.classList.add('playable');
      if (liftedCardId === id) c.classList.add('lifted');
      if (picked.has(id)) {
        c.classList.add('pass-picked');
        c.setAttribute('aria-pressed', 'true');
      }
      if (received.has(id)) {
        c.classList.add('received');
        c.title = 'Passed to you';
      }
      prevSuit = card.suit;
      c.addEventListener('click', () => onCardTap(card, playable, state));
      c.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onCardTap(card, playable, state, true);
        }
      });
      row.appendChild(c);
    }
    handEl.appendChild(row);
  }
}

/** Why the card `id` can't be played right now, in words. */
function illegalReason(state, id) {
  const suit = id.split('_')[1];
  if (state.gameType === 'badam') {
    if (!(state.history || []).some((m) => m.type === 'play')) return 'The 7 of Hearts starts the deal.';
    return 'That card doesn\'t fit: play a 7, or the next card up or down from a row.';
  }
  const led = ledSuit(state);
  if (led && suit !== led) return `You have a ${SUIT_SINGULAR[led]}, so you must follow suit.`;
  if (state.gameType === 'hearts' && (state.trickHistory || []).length === 0) {
    if (!led) return 'The 2 of Clubs leads the first trick.';
    return 'No hearts or Queen of Spades on the first trick.';
  }
  if (state.gameType === 'hearts' && !led && suit === 'hearts') return 'Hearts aren\'t broken yet. Lead another suit.';
  if (state.gameType === 'spades' && !led && suit === 'spades') return 'Spades aren\'t broken yet. Lead another suit.';
  return 'You can\'t play that card now.';
}

function onCardTap(card, playable, state, fromKeyboard = false) {
  if (amSpectator || mySeat === null) return;
  const id = `${card.rank}_${card.suit}`;
  if (choosingPass(state)) {
    togglePassCard(id);
    return;
  }
  if (state.gameType === 'cabo' && isMyAction(state)) {
    const i = caboSelection.indexOf(id);
    if (i === -1) caboSelection.push(id);
    else caboSelection.splice(i, 1);
    renderMyHand(state);
    renderCenterBoard(state);
    renderGameBar(state);
    return;
  }
  if (state.gameType === 'cabo' && state.phase === 'playing') {
    showToast('Wait for your turn.');
    return;
  }
  if (choosingPull(state)) {
    pullPick = pullPick === id ? null : id;
    renderMyHand(state);
    renderActionSheet(state);
    return;
  }
  if (!playable) {
    if (state.phase === 'playing' && state.currentSeat === mySeat && actorOf(state) === mySeat) {
      showToast(illegalReason(state, id));
    } else if (state.gameType === 'bridge' && state.phase === 'playing' && state.dummySeat === mySeat) {
      showToast('You\'re the dummy this deal: your partner plays your cards.');
    } else if (state.gameType === 'bridge' && state.phase === 'playing' && actorOf(state) === mySeat) {
      showToast('It\'s the dummy\'s turn: play one of its cards.');
    } else if (state.phase === 'playing') {
      showToast('Wait for your turn.');
    } else if (state.phase === 'passing') {
      showToast('Cards passed. Waiting for the others.');
    }
    return;
  }
  // On touch screens the first tap lifts the card; the second plays it.
  if (isTouch && !fromKeyboard && liftedCardId !== id) {
    liftedCardId = id;
    renderMyHand(state);
    return;
  }
  liftedCardId = null;
  playSfx('cardSelf');
  socket.emit('playCard', { cardId: id }, (res) => {
    if (res && res.error) showToast(res.error);
  });
}

function togglePassCard(id) {
  const i = passSelection.indexOf(id);
  if (i !== -1) passSelection.splice(i, 1);
  else if (passSelection.length < 3) passSelection.push(id);
  else {
    showToast('That\'s 3 already. Tap a picked card to put it back.');
    return;
  }
  if (lastState) {
    renderMyHand(lastState);
    renderActionSheet(lastState);
  }
}

document.addEventListener('click', (e) => {
  if (liftedCardId && !e.target.closest('.card, .dh-card')) {
    liftedCardId = null;
    if (lastState) {
      renderMyHand(lastState);
      renderDummy(lastState);
    }
  }
});

function secondsLeft(state) {
  if (!state.turnDeadlineTs) return null;
  return Math.max(0, Math.ceil((state.turnDeadlineTs - Date.now()) / 1000));
}

function turnLineText(state) {
  const name = (s) => seatName(state, s);
  const actor = actorOf(state);
  const mine = mySeat !== null && actor === mySeat;
  switch (state.phase) {
    case 'passing': {
      if (!isMyAction(state) || passSent) return 'Waiting for everyone to pass…';
      const to = state.passTargetSeat;
      return `Pick 3 cards to pass ${PASS_WORDS[state.passDirection] || ''} to ${to === null || to === undefined ? 'another player' : name(to)}`;
    }
    case 'bidding':
      if (state.gameType === 'bridge') return mine ? 'Your call' : `${name(actor)} is thinking…`;
      return mine ? 'Your bid' : `${name(state.currentSeat)} is bidding…`;
    case 'bidding_pause':
      return state.gameType === 'bridge' && state.contract
        ? `Contract: ${contractPlain(state.contract)} by ${name(state.contract.declarer)}`
        : 'Adding up the bids…';
    case 'trump_selection':
      if (state.gameType === 'teendopaanch') return mine ? 'You need 5: choose trump from your first five cards' : `${name(state.currentSeat)} is choosing trump…`;
      return mine ? 'Choose trump' : `${name(state.currentSeat)} is choosing trump…`;
    case 'pulling': {
      const p = state.pull;
      if (!p) return '';
      return mine ? `Pull from ${name(p.to)}: give a card, get their best of that suit` : `${name(p.from)} is pulling a card from ${name(p.to)}…`;
    }
    case 'trick_pause': return state.lastTrickWinner === mySeat ? 'You take the trick' : `${name(state.lastTrickWinner)} takes the trick`;
    case 'round_end': return `${roundWord(state.gameType)} over`;
    case 'game_over': return 'Match over';
    case 'playing': {
      if (state.gameType === 'badam') {
        if (!mine) return `${name(state.currentSeat)} is playing…`;
        if (state.canPass) return 'Your turn: no card fits, so pass';
        if (!(state.history || []).some((m) => m.type === 'play')) return 'Your turn: start with the 7 of Hearts';
        return 'Your turn: play a 7, or the next card up or down';
      }
      if (state.gameType === 'cabo') {
        if (!mine) return `${name(state.currentSeat)} is playing…`;
        return state.canCabo ? `Your turn: discard and draw, or call Cabo (${state.myTotal})` : `Your turn: discard, then draw (hand ${state.myTotal})`;
      }
      const fromDummy = state.gameType === 'bridge' && state.currentSeat !== actor;
      if (!mine) {
        if (fromDummy && state.dummySeat === mySeat) return `${name(actor)} is playing your cards…`;
        return fromDummy ? `${name(actor)} is playing from the dummy…` : `${name(state.currentSeat)} is playing…`;
      }
      const who = fromDummy ? 'Dummy\'s turn' : 'Your turn';
      const led = ledSuit(state);
      if (!led) {
        if (state.gameType === 'hearts' && (state.trickHistory || []).length === 0) return `${who}: lead the 2 of Clubs`;
        return `${who}: lead any card`;
      }
      const hand = state.hands[state.currentSeat] || [];
      return hand.some((c) => c.suit === led)
        ? `${who}: follow ${SUIT_SYMBOLS[led]} ${SUIT_NAMES[led]}`
        : `${who}: no ${SUIT_NAMES[led]}, so play any card`;
    }
    default: return '';
  }
}

function renderTurnLine(state) {
  const el = $('turnIndicator');
  const text = turnLineText(state);
  const mine = isMyAction(state) && !(state.phase === 'passing' && passSent);
  const secs = mine ? secondsLeft(state) : null;
  el.innerHTML = text ? `<span>${escapeHTML(text)}</span>${secs !== null ? `<span class="turn-secs">${secs}s</span>` : ''}` : '';
  el.classList.toggle('mine', mine);
  el.classList.toggle('urgent', mine && secs !== null && secs <= 5);
  el.classList.toggle('visible', Boolean(text));

  if (mine && secs !== null && secs <= 5 && warnedDeadline !== state.turnDeadlineTs) {
    warnedDeadline = state.turnDeadlineTs;
    playSfx('warning');
    vibrate([40, 60, 40]);
  }
}

function renderTurnClocks(state) {
  const limit = state.turnDurationMs || 30000;
  const remain = state.turnDeadlineTs ? Math.max(0, state.turnDeadlineTs - Date.now()) : limit;
  const progress = Math.max(0, Math.min(1, remain / limit));
  for (let s = 0; s < 4; s++) {
    const el = $(`clock${visualDir(s)}`);
    if (!el) continue;
    const active = isPending(state, s);
    el.classList.toggle('active', active);
    el.classList.toggle('urgent', active && remain <= 5000);
    el.style.setProperty('--progress', active ? String(progress) : '1');
  }
}

// ─── Banner in the middle of the felt ───────────────────────────────────────
let bannerTimer = null;
function showBanner(html, ms = 2000) {
  const el = $('tableBanner');
  if (!el) return;
  el.innerHTML = html;
  el.classList.remove('hidden');
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

// ─── Bid / trump / pass action sheets (leave the table and hand visible) ────
function actionMode(state) {
  if (!isMyAction(state)) return null;
  if (state.phase === 'bidding') return `bid-${state.gameType}`;
  if (state.phase === 'trump_selection') return 'trump';
  if (state.phase === 'passing' && !passSent) return 'pass';
  if (state.phase === 'pulling') return 'pull';
  return null;
}

const SHEETS = {
  'bid-judgement': (s) => bidSheetHTML(s),
  'bid-spades': (s) => spadesBidSheetHTML(s),
  'bid-bridge': (s) => bridgeBidSheetHTML(s),
  trump: (s) => trumpSheetHTML(s),
  pass: (s) => passSheetHTML(s),
  pull: (s) => pullSheetHTML(s),
};

function renderActionSheet(state) {
  const sheet = $('actionSheet');
  const mode = actionMode(state);
  if (!mode || !SHEETS[mode]) {
    sheet.classList.add('hidden');
    sheet.dataset.mode = '';
    return;
  }
  const key = `${mode}|${state.roundNumber}|${JSON.stringify(state.bids)}|${(state.auction || []).length}|${passSelection.join(',')}|${pullPick}|${(state.pullLog || []).length}|${JSON.stringify(state.hint)}`;
  if (sheet.dataset.mode === key) return;
  const sameSheet = Boolean(sheet.dataset.mode) && sheet.dataset.mode.split('|')[0] === mode;
  sheet.dataset.mode = key;
  sheet.innerHTML = SHEETS[mode](state);
  sheet.classList.toggle('sheet-wide', mode === 'bid-bridge');
  sheet.classList.toggle('sheet-slim', mode === 'pass');
  sheet.classList.remove('hidden');
  if (sameSheet || isTouch) return;
  const first = sheet.querySelector('.suggested') || sheet.querySelector('button:not([disabled])');
  if (first) first.focus({ preventScroll: true });
}

function othersBids(state) {
  const bids = state.bids || [];
  const partnerSeat = (mySeat + 2) % 4;
  return [partnerSeat, (mySeat + 1) % 4, (mySeat + 3) % 4].map((s) => {
    const who = s === partnerSeat ? `Partner ${state.players[s].name}` : state.players[s].name;
    const b = bids[s];
    return b === null || b === undefined ? `${escapeHTML(who)}: not yet` : `${escapeHTML(who)}: <strong>${bidText(state, b)}</strong>`;
  }).join(' · ');
}

function bidSheetHTML(state) {
  const hint = state.hint && state.hint.bid;
  const chips = [];
  for (let b = 6; b <= 13; b++) {
    chips.push(`<button type="button" class="bid-chip${hint === b ? ' suggested' : ''}" data-bid="${b}">${b}${hint === b ? '<small>suggested</small>' : ''}</button>`);
  }
  return `
    <div class="as-head"><h3 id="actionTitle">Your bid</h3><span class="as-secs" data-secs></span></div>
    <p class="as-context">${othersBids(state)}</p>
    <p class="as-help">How many of the 13 tricks can your team take? Partners' bids are added: the higher team picks trump.</p>
    <div class="as-options bid-options">${chips.join('')}</div>
    <div class="as-timer"><span data-timer-fill></span></div>
    <p class="as-foot">No bid in time counts as 6.${hint ? ' Practice tip: the suggestion is what an AI player would bid with your hand.' : ''}</p>`;
}

function spadesBidSheetHTML(state) {
  const hint = state.hint ? state.hint.bid : undefined;
  const partnerBid = (state.bids || [])[(mySeat + 2) % 4];
  const chips = [];
  for (let b = 0; b <= 13; b++) {
    const on = hint === b;
    chips.push(`<button type="button" class="bid-chip${b === 0 ? ' bid-nil' : ''}${on ? ' suggested' : ''}" data-bid="${b}" aria-label="${b === 0 ? 'Nil: take no tricks' : `Bid ${b}`}">${b === 0 ? 'Nil' : b}${on ? '<small>suggested</small>' : ''}</button>`);
  }
  let partnerNote = 'Your bid adds to your partner\'s for the team\'s contract.';
  if (partnerBid === 0) partnerNote = 'Your partner bid Nil, so your bid is the team\'s whole contract.';
  else if (typeof partnerBid === 'number') partnerNote = `Your partner bid ${partnerBid}: the team contract is ${partnerBid} plus your bid.`;
  return `
    <div class="as-head"><h3 id="actionTitle">Your bid</h3><span class="as-secs" data-secs></span></div>
    <p class="as-context">${othersBids(state)}</p>
    <p class="as-help">How many tricks will you take? ${partnerNote} Nil means none at all: +100 if you manage it, −100 if not.</p>
    <div class="as-options bid-options spades-bids">${chips.join('')}</div>
    <div class="as-timer"><span data-timer-fill></span></div>
    <p class="as-foot">Each overtrick is a bag; every 10 bags cost 100 points.${state.hint ? ' Practice tip: the suggestion is what an AI player would bid.' : ''}</p>`;
}

function bridgeBidSheetHTML(state) {
  const legal = new Set(state.legalCalls || []);
  const hint = state.hint ? state.hint.bid : undefined;
  let minLevel = 8;
  for (const call of legal) if (/^[1-7]/.test(call)) minLevel = Math.min(minLevel, Number(call[0]));
  const rows = [];
  for (let level = minLevel; level <= 7; level++) {
    rows.push(`<div class="bb-row">${STRAINS.map((s) => {
      const call = `${level}${s}`;
      const ok = legal.has(call);
      return `<button type="button" class="bb-bid${hint === call ? ' suggested' : ''}" data-call="${call}"${ok ? '' : ' disabled'} aria-label="${level} ${s === 'N' ? 'no trump' : SUIT_NAMES[STRAIN_SUIT[s]]}">${level}${strainHTML(s)}</button>`;
    }).join('')}</div>`);
  }
  const specials = [['P', 'Pass', 'bb-pass'], ['X', 'Double', 'bb-x'], ['XX', 'Redouble', 'bb-x']]
    .filter(([call]) => call === 'P' || legal.has(call))
    .map(([call, label, cls]) => `<button type="button" class="bb-call ${cls}${hint === call ? ' suggested' : ''}" data-call="${call}">${label}</button>`).join('');
  const tip = hint ? `Practice tip: an AI player would call <strong>${callHTML(hint)}</strong>.` : 'No call in time counts as Pass.';
  return `
    <div class="as-head"><h3 id="actionTitle">Your call</h3><span class="as-secs" data-secs></span></div>
    <div class="bb-auction">${auctionTableHTML(state, { maxRows: 4 })}</div>
    <div class="bb-specials">${specials}</div>
    <div class="bb-box">${rows.join('')}</div>
    <div class="as-timer"><span data-timer-fill></span></div>
    <p class="as-foot">${escapeHTML(vulnerabilityText(state))}. ${tip}</p>`;
}

function cardShortHTML(id) {
  const [rank, suit] = id.split('_');
  if (rank === 'JK') return `<span class="card-chip ${suit === 'red' ? 'suit-red' : 'suit-black'}" title="Joker">🃏</span>`;
  return `<span class="card-chip ${RED_SUITS.has(suit) ? 'suit-red' : 'suit-black'}">${rank}${SUIT_SYMBOLS[suit]}</span>`;
}

function passSheetHTML(state) {
  const n = passSelection.length;
  const hint = state.hint && state.hint.pass;
  return `
    <div class="as-head"><h3 id="actionTitle">Pass 3 cards ${PASS_WORDS[state.passDirection] || ''}</h3><span class="as-secs" data-secs></span></div>
    <p class="as-context">To <strong>${escapeHTML(seatName(state, state.passTargetSeat))}</strong>. Tap cards in your hand to pick them.</p>
    <p class="as-help">${n ? `Picked: ${passSelection.map(cardShortHTML).join(' ')}` : 'Good passes: the Q♠, the A♠ or K♠ without the Queen, high hearts, or a short suit to make a void.'}</p>
    ${hint ? `<p class="as-help">Practice tip: an AI player would pass ${hint.map(cardShortHTML).join(' ')} <button type="button" class="link-btn" data-pass-hint>Use these</button></p>` : ''}
    <div class="pass-actions"><button type="button" class="btn btn-primary" data-pass-confirm${n === 3 ? '' : ' disabled'}>${n === 3 ? 'Pass these 3' : `Pick ${3 - n} more`}</button></div>
    <div class="as-timer"><span data-timer-fill></span></div>
    <p class="as-foot">Out of time? The AI picks for you.</p>`;
}

function trumpSheetHTML(state) {
  const hand = state.hands[mySeat] || [];
  const bids = state.bids || [];
  const target = Math.max(bids[mySeat] || 0, bids[(mySeat + 2) % 4] || 0);
  const hint = state.hint && state.hint.trump;
  const options = ['spades', 'hearts', 'diamonds', 'clubs'].map((suit) => {
    const count = hand.filter((c) => c.suit === suit).length;
    return `<button type="button" class="trump-option${hint === suit ? ' suggested' : ''}" data-suit="${suit}">
      <span class="to-sym ${RED_SUITS.has(suit) ? 'suit-red' : 'suit-black'}">${SUIT_SYMBOLS[suit]}</span>
      <span class="to-name">${SUIT_NAMES[suit]}</span>
      <span class="to-count">${plural(count, 'card')}${hint === suit ? ' · suggested' : ''}</span>
    </button>`;
  }).join('');
  const context = state.gameType === 'teendopaanch'
    ? `You need <strong>5</strong> tricks this deal. Pick trump from your first five cards; five more come after.`
    : `Your team won the bid and needs <strong>${target}</strong> tricks. Pick the suit you're strongest in.`;
  return `
    <div class="as-head"><h3 id="actionTitle">Choose trump</h3><span class="as-secs" data-secs></span></div>
    <p class="as-context">${context}</p>
    <div class="as-options trump-options">${options}</div>
    <div class="as-timer"><span data-timer-fill></span></div>
    <p class="as-foot">No choice in time means Spades.</p>`;
}

function sendPass(sheet) {
  if (passSelection.length !== 3 || passSent) return;
  passSent = true;
  sheet.classList.add('hidden');
  playSfx('cardSelf');
  socket.emit('passCards', { cardIds: [...passSelection] }, (res) => {
    if (res && res.error) {
      passSent = false;
      showToast(res.error);
    }
    if (lastState) renderTable(lastState);
  });
  if (lastState) renderTable(lastState);
}

for (const sheetId of ['actionSheet', 'm-actionSheet']) {
  byId(sheetId).addEventListener('click', (e) => {
    const sheet = byId(sheetId);
    const done = (res) => res && res.error && showToast(res.error);
    const bid = e.target.closest('[data-bid]');
    const call = e.target.closest('[data-call]');
    const suit = e.target.closest('[data-suit]');
    if (bid) {
      sheet.classList.add('hidden');
      socket.emit('placeBid', { bid: Number(bid.dataset.bid) }, done);
    } else if (call && !call.disabled) {
      sheet.classList.add('hidden');
      socket.emit('placeBid', { bid: call.dataset.call }, done);
    } else if (suit) {
      sheet.classList.add('hidden');
      socket.emit('chooseTrump', { suit: suit.dataset.suit }, done);
    } else if (e.target.closest('[data-pass-hint]') && lastState && lastState.hint && lastState.hint.pass) {
      passSelection = [...lastState.hint.pass];
      renderMyHand(lastState);
      renderActionSheet(lastState);
    } else if (e.target.closest('[data-pass-confirm]')) {
      sendPass(sheet);
    } else if (e.target.closest('[data-pull-confirm]') && pullPick) {
      const cardId = pullPick;
      pullPick = null;
      sheet.classList.add('hidden');
      playSfx('cardSelf');
      sendAction({ type: 'pull', cardId });
    }
  });
}

function tickActionSheet(state) {
  const sheet = $('actionSheet');
  if (!sheet || sheet.classList.contains('hidden')) return;
  const limit = state.turnDurationMs || 60000;
  const remain = state.turnDeadlineTs ? Math.max(0, state.turnDeadlineTs - Date.now()) : limit;
  const fill = sheet.querySelector('[data-timer-fill]');
  const secs = sheet.querySelector('[data-secs]');
  if (fill) fill.style.width = `${(remain / limit) * 100}%`;
  if (secs) secs.textContent = `${Math.ceil(remain / 1000)}s`;
  sheet.classList.toggle('urgent', remain <= 5000);
}

// ─── Round results (stay up until the next round; Ready skips the wait) ─────
function signed(n) {
  return n > 0 ? `+${n}` : String(n);
}

function playerRow(state, seat, detailHTML) {
  const p = state.players[seat];
  return `<li class="${seat === mySeat ? 'mine' : ''}">${avatarHTML(p ? p.avatar : DEFAULT_AVATAR, 'av-xs')}<span>${escapeHTML(seatName(state, seat))}</span><span>${detailHTML}</span></li>`;
}

function roundEndContent(state) {
  const summary = state.lastRoundSummary || {};
  const rows = [];
  let title = '';
  let players = '';

  if (state.gameType === 'badam') {
    const pen = summary.penalties || [];
    const totals = summary.scores || state.scores || [];
    title = summary.winner === mySeat ? 'You went out first!' : `${seatName(state, summary.winner)} went out first`;
    const order = soloStandings(state, totals);
    players = order.map((s) => playerRow(state, s, `${s === summary.winner ? 'out' : `${plural((summary.cardsLeft || [])[s] || 0, 'card')} · +${pen[s]}`} → <strong>${totals[s]}</strong>`)).join('');
    const left = (summary.hands || []).map((h, s) => (h.length ? `<div class="re-row"><span>${escapeHTML(seatName(state, s))}</span><span class="re-cards">${h.map((c) => cardShortHTML(`${c.rank}_${c.suit}`)).join('')}</span></div>` : '')).join('');
    if (left) rows.push(left);
    const match = `<div class="re-match"><span>Lowest after ${plural(state.totalRounds, 'deal')}</span><span>wins the match</span></div>`;
    return { title, rows, players, match };
  }

  if (state.gameType === 'cabo') {
    const totals = summary.totals || [];
    const added = summary.added || [];
    const scores = summary.scores || state.scores || [];
    const caller = summary.caller;
    const caughtBy = seatList(state).filter((s) => s !== caller && totals[s] <= totals[caller]);
    if (summary.success) title = caller === mySeat ? `Cabo! You won the deal with ${totals[caller]}` : `${seatName(state, caller)} called Cabo with ${totals[caller]} and won`;
    else title = `${caller === mySeat ? 'You were' : `${seatName(state, caller)} was`} caught by ${caughtBy.map((s) => seatName(state, s)).join(' & ')}`;
    rows.push(...seatList(state).map((s) => `<div class="re-row${s === mySeat ? ' mine' : ''}"><span>${escapeHTML(seatName(state, s))} <small>${totals[s]}${s === caller ? ' · called' : ''}</small></span><span class="re-cards">${((summary.hands || [])[s] || []).map((c) => cardShortHTML(`${c.rank}_${c.suit}`)).join('')}</span></div>`));
    const order = soloStandings(state, scores);
    players = order.map((s) => playerRow(state, s, `+${added[s]} → <strong>${scores[s]}</strong>`)).join('');
    const match = `<div class="re-match"><span>Game ends at</span><span><strong>${state.targetScore}</strong> · lowest score wins</span></div>`;
    return { title, rows, players, match };
  }

  if (state.gameType === 'teendopaanch') {
    const diffs = summary.diffs || [];
    const totals = summary.scores || state.scores || [];
    const best = Math.max(...diffs);
    const top = seatList(state).filter((s) => diffs[s] === best);
    title = best > 0 ? `${top.map((s) => seatName(state, s)).join(' & ')} beat ${top.length > 1 ? 'their targets' : top[0] === mySeat ? 'your target' : 'their target'} (+${best})` : 'Everyone made their target exactly';
    rows.push(...seatList(state).map((s) => {
      const d = diffs[s];
      return `<div class="re-row${s === mySeat ? ' mine' : ''}"><span>${escapeHTML(seatName(state, s))} <small>needed ${summary.targets[s]}</small></span><span>took ${summary.tricks[s]} <b class="${d >= 0 ? 'ok' : 'miss'}">${d > 0 ? '+' : ''}${d}</b></span></div>`;
    }));
    const owed = {};
    for (const o of summary.owed || []) owed[`${o.from}>${o.to}`] = (owed[`${o.from}>${o.to}`] || 0) + 1;
    const pulls = Object.entries(owed).map(([k, n]) => {
      const [from, to] = k.split('>').map(Number);
      return `${escapeHTML(seatName(state, from))} pull${from === mySeat ? '' : 's'} ${plural(n, 'card')} from ${escapeHTML(seatName(state, to))}`;
    });
    if (pulls.length) rows.push(`<div class="re-row"><span>Next deal</span><span>${pulls.join('; ')}</span></div>`);
    const order = soloStandings(state, totals);
    players = order.map((s) => playerRow(state, s, `${diffs[s] > 0 ? '+' : ''}${diffs[s]} → <strong>${totals[s] > 0 ? '+' : ''}${totals[s]}</strong>`)).join('');
    const match = `<div class="re-match"><span>Highest after ${plural(state.totalRounds, 'deal')}</span><span>wins the match</span></div>`;
    return { title, rows, players, match };
  }

  if (state.gameType === 'hearts') {
    const added = summary.added || state.handPoints || [0, 0, 0, 0];
    const totals = summary.scores || state.scores || [0, 0, 0, 0];
    if (summary.shooter !== null && summary.shooter !== undefined) {
      title = summary.shooter === mySeat ? 'You shot the moon! 🌙' : `${seatName(state, summary.shooter)} shot the moon 🌙`;
    } else {
      const best = Math.min(...added);
      const who = [0, 1, 2, 3].filter((s) => added[s] === best);
      title = who.length === 1 && who[0] === mySeat ? 'Best hand: you' : `Best hand: ${who.map((s) => seatName(state, s)).join(' & ')}`;
    }
    const order = [0, 1, 2, 3].sort((a, b) => totals[a] - totals[b]);
    players = order.map((s) => playerRow(state, s, `${signed(added[s])} → <strong>${totals[s]}</strong>`)).join('');
    const match = `<div class="re-match"><span>Game ends at</span><span><strong>${state.targetScore}</strong> · lowest score wins</span></div>`;
    return { title, rows, players, match };
  }

  const scores = teamScores(state);
  const byPoints = state.gameType === 'spades' || state.gameType === 'bridge';
  const match = `<div class="re-match"><span>${byPoints ? 'Score' : 'Match'}</span><span>${escapeHTML(teamName(state, 0))} <strong>${scores[0]}</strong> – <strong>${scores[1]}</strong> ${escapeHTML(teamName(state, 1))}</span></div>`;
  const tricksOf = (s) => ((summary.tricks || state.tricks || [])[s] || 0);

  if (state.gameType === 'bridge') {
    if (summary.passedOut || !summary.contract) {
      title = 'Passed out';
      rows.push('<div class="re-row"><span>All four players passed</span><span>No score this deal</span></div>');
    } else {
      const c = summary.contract;
      const side = c.declarer % 2;
      const diff = summary.declarerTricks - summary.need;
      title = diff >= 0
        ? `${contractPlain(c)} made${diff > 0 ? `, ${plural(diff, 'overtrick')}` : ''}`
        : `${contractPlain(c)} down ${-diff}`;
      const vul = (summary.vulnerable || state.vulnerable || [])[side];
      rows.push(`<div class="re-row${side === myTeam() ? ' mine' : ''}"><span>${escapeHTML(seatName(state, c.declarer))} declared <small>${vul ? 'vulnerable' : 'not vulnerable'}</small></span><span>needed ${summary.need}, took ${summary.declarerTricks} <b class="${diff >= 0 ? 'ok' : 'miss'}">${diff >= 0 ? '✓' : '✗'}</b></span></div>`);
      const pts = summary.teamRoundPoints || [0, 0];
      const scorer = pts[0] > 0 ? 0 : 1;
      rows.push(`<div class="re-row${scorer === myTeam() ? ' mine' : ''}"><span>${escapeHTML(teamName(state, scorer))}</span><span><strong>${signed(pts[scorer])}</strong> points</span></div>`);
    }
    players = [0, 1, 2, 3].map((s) => playerRow(state, s, plural(tricksOf(s), 'trick'))).join('');
    return { title, rows, players, match };
  }

  const winner = summary.roundWinnerTeam;
  const word = roundWord(state.gameType).toLowerCase();
  if (winner === null || winner === undefined) title = `${roundWord(state.gameType)} drawn`;
  else title = `${teamName(state, winner)} won the ${word}${!amSpectator && winner === myTeam() ? '!' : ''}`;
  title = title.replace(/^You & /, 'You and ');

  if (state.gameType === 'spades') {
    const bids = summary.bids || state.bids || [];
    for (const team of [0, 1]) {
      const t = (summary.teams || [])[team];
      if (!t) continue;
      const nils = t.nils.map((n) => `${escapeHTML(shortName(state, n.seat))} Nil ${n.made ? '✓' : '✗'}`).join(', ');
      const detail = [t.contract ? `bid ${t.contract}, took ${t.made}` : '', nils].filter(Boolean).join(' · ');
      const extras = [t.bags ? plural(t.bags, 'bag') : '', t.bagPenalty ? '−100 for 10 bags' : ''].filter(Boolean).join(', ');
      rows.push(`<div class="re-row${team === myTeam() ? ' mine' : ''}"><span>${escapeHTML(teamName(state, team))} <small>${detail}</small></span><span><strong>${signed(t.points)}</strong>${extras ? ` <small>(${extras})</small>` : ''} <b class="${t.set ? 'miss' : 'ok'}">${t.set ? '✗' : '✓'}</b></span></div>`);
    }
    players = [0, 1, 2, 3].map((s) => playerRow(state, s, `bid ${bidText(state, bids[s])} · ${plural(tricksOf(s), 'trick')}`)).join('');
    return { title, rows, players, match };
  }

  if (state.gameType === 'judgement' && state.contractTarget) {
    for (const [team, target, role] of [[state.contractTeam, state.contractTarget, 'called trump'], [state.defenderTeam, state.defenderTarget, 'defending']]) {
      const took = teamTricks(state, team);
      const hit = took >= target;
      rows.push(`<div class="re-row${team === myTeam() ? ' mine' : ''}"><span>${escapeHTML(teamName(state, team))} <small>${role}</small></span><span>needed ${target}, took ${took} <b class="${hit ? 'ok' : 'miss'}">${hit ? '✓' : '✗'}</b></span></div>`);
    }
  } else if (state.gameType === 'dehla') {
    const tens = summary.teamTensCaptured || state.teamTensCaptured || [0, 0];
    for (const team of [0, 1]) {
      rows.push(`<div class="re-row${team === myTeam() ? ' mine' : ''}"><span>${escapeHTML(teamName(state, team))}</span><span>${plural(tens[team], 'ten')} · ${plural(teamTricks(state, team), 'trick')}</span></div>`);
    }
  }
  players = [0, 1, 2, 3].map((s) => {
    const bid = state.bids && state.bids[s];
    return playerRow(state, s, `${state.gameType === 'judgement' && bid ? `bid ${bid} · ` : ''}${plural(state.tricks[s] || 0, 'trick')}`);
  }).join('');
  return { title, rows, players, match };
}

function renderRoundEnd(state) {
  const modal = byId('roundEndModal');
  if (state.phase !== 'round_end') {
    if (!modal.classList.contains('hidden')) closeModal('roundEndModal');
    return;
  }
  const word = roundWord(state.gameType);
  const counted = countedRounds(state.gameType);
  byId('roundEndEyebrow').textContent = `${word} ${state.roundNumber}${counted ? ` of ${state.totalRounds}` : ''}`;
  const { title, rows, players, match } = roundEndContent(state);
  byId('roundEndTitle').textContent = title;
  byId('roundScores').innerHTML = `
    ${rows.join('')}
    <ul class="re-players">${players}</ul>
    ${match}`;

  const btn = byId('btnReady');
  const humans = state.players.filter((p) => p && !p.isBot).length;
  const ready = (state.readySeats || []).length;
  btn.classList.toggle('hidden', amSpectator || mySeat === null);
  btn.disabled = readySent;
  btn.textContent = readySent ? (humans > 1 ? `Waiting for others (${ready} of ${humans})` : 'Dealing…') : `Ready for the next ${word.toLowerCase()}`;
  if (modal.classList.contains('hidden')) openModal('roundEndModal');
  tickRoundEnd(state);
}

function tickRoundEnd(state) {
  if (state.phase !== 'round_end') return;
  const node = byId('roundNextCountdown');
  if (!state.nextRoundAt) {
    node.textContent = '';
    return;
  }
  const secs = Math.max(0, Math.ceil((state.nextRoundAt - Date.now()) / 1000));
  node.textContent = `Next ${roundWord(state.gameType).toLowerCase()} in ${secs}s`;
}

byId('btnReady').addEventListener('click', () => {
  readySent = true;
  socket.emit('readyNextRound', {}, () => {});
  if (lastState) renderRoundEnd(lastState);
});

// ─── Match over ─────────────────────────────────────────────────────────────
function renderGameOver(winningTeam, scores, winningSeats) {
  const state = lastState;
  if (!state) return;
  closeModal('roundEndModal');
  playSfx('gameOver');
  const game = GAME_NAMES[state.gameType];
  const solo = isSolo(state.gameType);
  let title;
  let emoji;
  let iWon = false;

  if (solo) {
    const totals = scores || state.scores || [0, 0, 0, 0];
    const winners = winningSeats && winningSeats.length ? winningSeats : soloStandings(state).slice(0, 1);
    iWon = !amSpectator && winners.includes(mySeat);
    const others = winners.filter((s) => s !== mySeat).map((s) => seatName(state, s));
    if (iWon && !others.length) { title = 'You won!'; emoji = '🏆'; }
    else if (iWon) { title = `You share the win with ${others.join(' & ')}`; emoji = '🤝'; }
    else { title = `${others.join(' & ')} ${winners.length > 1 ? 'share the win' : 'wins'}`; emoji = amSpectator ? '🏆' : '🃏'; }
    byId('gameOverSub').textContent = `${game} · ${HIGH_WINS.has(state.gameType) ? 'highest' : 'lowest'} score wins`;
    const order = soloStandings(state, totals);
    byId('finalScores').innerHTML = order.map((s) => `<div class="round-score-row${winners.includes(s) ? ' winner' : ''}"><span>${escapeHTML(seatName(state, s))}</span><span>${plural(totals[s], 'point')}</span></div>`).join('');
  } else {
    const draw = winningTeam !== 0 && winningTeam !== 1;
    iWon = !draw && !amSpectator && winningTeam === myTeam();
    const winners = draw ? '' : teamName(state, winningTeam);
    if (draw) { title = "It's a draw"; emoji = '🤝'; }
    else if (amSpectator) { title = `${winners} win the match`; emoji = '🏆'; }
    else if (iWon) { title = `${winners.replace(/^You & /, 'You and ')} won!`; emoji = '🏆'; }
    else { title = `${winners} took this one`; emoji = '🃏'; }
    const mine = amSpectator ? 0 : myTeam();
    const byPoints = state.gameType === 'spades' || state.gameType === 'bridge';
    const unit = byPoints ? 'points' : 'rounds';
    byId('gameOverSub').textContent = draw
      ? `${game} · ${scores[0]}–${scores[1]} in ${unit}`
      : `${game} · ${Math.max(scores[0], scores[1])}–${Math.min(scores[0], scores[1])} in ${unit}${!amSpectator && !iWon ? '. So close.' : ''}`;

    const extra = [];
    if (!byPoints) {
      const top = [0, 1, 2, 3].reduce((best, s) => ((state.tricks[s] || 0) > (state.tricks[best] || 0) ? s : best), 0);
      extra.push(`<div class="round-score-row muted"><span>Most tricks last round</span><span>${top === mySeat ? 'You' : escapeHTML(state.players[top].name)} (${state.tricks[top] || 0})</span></div>`);
    }
    const tens = state.teamTensCaptured || state.lastRoundSummary?.teamTensCaptured;
    if (state.gameType === 'dehla' && tens) extra.push(`<div class="round-score-row muted"><span>Tens in the last round</span><span>${tens[mine]} – ${tens[1 - mine]}</span></div>`);
    if (state.gameType === 'spades' && state.teamBags) extra.push(`<div class="round-score-row muted"><span>Bags carried</span><span>${state.teamBags[mine]} – ${state.teamBags[1 - mine]}</span></div>`);
    byId('finalScores').innerHTML = `
      ${[mine, 1 - mine].map((t) => `<div class="round-score-row${t === winningTeam ? ' winner' : ''}"><span>${escapeHTML(teamName(state, t))}</span><span>${plural(scores[t], byPoints ? 'point' : 'round')}</span></div>`).join('')}
      ${extra.join('')}`;
  }
  byId('gameOverTitle').textContent = title;
  byId('gameOverEmoji').textContent = emoji;

  const playerActions = !amSpectator && mySeat !== null;
  byId('btnRematch').classList.toggle('hidden', !playerActions);
  byId('btnSwapRematch').classList.toggle('hidden', !playerActions || solo);
  byId('btnPlayAgain').textContent = playerActions ? 'Leave table' : 'Back to home';
  renderRecordLine(state, iWon);
  openModal('gameOverModal');
  if (iWon && !prefersReducedMotion.matches) spawnConfetti();
}

function renderRecordLine(state, iWon) {
  const box = byId('gameOverRecord');
  box.classList.add('hidden');
  const account = window.CardArenaAccount;
  if (!account || amSpectator) return;
  if (account.isSignedIn()) {
    setTimeout(async () => {
      const me = await account.refresh();
      const s = me && me.stats && me.stats[state.gameType];
      if (!s) return;
      box.innerHTML = `Your ${GAME_NAMES[state.gameType]} record: <strong>${s.won} won</strong> of ${plural(s.played, 'match', 'matches')}`;
      box.classList.remove('hidden');
    }, 900);
  } else if (account.isAvailable()) {
    box.innerHTML = `${iWon ? 'Nice win!' : 'Good game.'} <button type="button" class="auth-link" id="btnRecordSignIn">Sign in</button> to keep a record of your matches.`;
    box.classList.remove('hidden');
    byId('btnRecordSignIn').addEventListener('click', () => account.openSignIn());
  }
}

byId('btnRematch').addEventListener('click', () => socket.emit('rematch', { swapPartners: false }, (res) => res && res.error && showToast(res.error)));
byId('btnSwapRematch').addEventListener('click', () => socket.emit('rematch', { swapPartners: true }, (res) => res && res.error && showToast(res.error)));
byId('btnPlayAgain').addEventListener('click', () => leaveTable());

function spawnConfetti() {
  const colors = ['#ff8a3d', '#ffd166', '#59f4c5', '#ff5d8f', '#c9d6ff', '#fff'];
  const layer = byId('reactionsLayer');
  for (let i = 0; i < 48; i++) {
    const p = document.createElement('div');
    p.className = 'confetti-particle';
    p.style.cssText = [
      `left:${Math.random() * 100}vw`, 'top:-12px',
      `background:${colors[Math.floor(Math.random() * colors.length)]}`,
      `animation-delay:${(Math.random() * 1.8).toFixed(2)}s`,
      `animation-duration:${(1.5 + Math.random() * 2).toFixed(2)}s`,
      `width:${Math.round(6 + Math.random() * 8)}px`, `height:${Math.round(6 + Math.random() * 8)}px`,
    ].join(';');
    layer.appendChild(p);
    setTimeout(() => p.remove(), 4200);
  }
}

// ─── Last trick ─────────────────────────────────────────────────────────────
function showLastTrick() {
  if (!lastTrick || !lastState) return;
  const state = lastState;
  const winner = state.players[lastTrick.winner];
  byId('lastTrickSub').textContent = `${lastTrick.winner === mySeat ? 'You' : (winner ? winner.name : '')} took it.`;
  const box = byId('lastTrickCards');
  box.innerHTML = '';
  for (const { seat, card } of lastTrick.cards) {
    const wrap = document.createElement('figure');
    wrap.className = `lt-card${seat === lastTrick.winner ? ' winner' : ''}`;
    wrap.appendChild(buildCardElement(card, { inTrick: true }));
    const cap = document.createElement('figcaption');
    const p = state.players[seat];
    cap.textContent = seat === mySeat ? 'You' : (p ? p.name : '');
    wrap.appendChild(cap);
    box.appendChild(wrap);
  }
  openModal('lastTrickModal');
}
byId('btnLastTrick').addEventListener('click', showLastTrick);
byId('m-btnLastTrick').addEventListener('click', showLastTrick);

// ─── How to play ────────────────────────────────────────────────────────────
function openRules(game) {
  const tabs = document.querySelectorAll('[data-rules]');
  for (const t of tabs) {
    const on = t.dataset.rules === game;
    t.classList.toggle('selected', on);
    t.setAttribute('aria-selected', String(on));
  }
  const r = RULES[game];
  byId('rulesBody').innerHTML = `
    <p class="rules-summary">${r.summary}</p>
    <h4>Goal</h4><p>${r.goal}</p>
    <h4>How a round works</h4><ol>${r.steps.map((s) => `<li>${s}</li>`).join('')}</ol>
    <h4>Winning the match</h4><p>${r.winning}</p>
    <details><summary>Fine print</summary><ul>${r.details.map((d) => `<li>${d}</li>`).join('')}</ul></details>`;
  openModal('rulesModal');
}
for (const t of document.querySelectorAll('[data-rules]')) t.addEventListener('click', () => openRules(t.dataset.rules));
for (const b of document.querySelectorAll('[data-open-rules]')) {
  b.addEventListener('click', () => openRules(lastState ? lastState.gameType : selectedGame));
}

// ─── Deal animation ─────────────────────────────────────────────────────────
function triggerDealAnimation() {
  const overlay = $('dealOverlay');
  if (!overlay || dealAnimating || prefersReducedMotion.matches) return;
  dealAnimating = true;
  const hand = $('handSouth');
  hand.classList.add('dealing');
  overlay.classList.remove('hidden', 'shuffling', 'dealing', 'done');
  const label = $('dealLabel');
  label.textContent = 'Shuffling…';
  const deck = $('dealDeck');
  deck.replaceWith(deck.cloneNode(true));
  overlay.classList.add('shuffling');
  setTimeout(() => {
    label.textContent = 'Dealing…';
    overlay.classList.remove('shuffling');
    overlay.classList.add('dealing');
    setTimeout(() => {
      overlay.classList.add('done');
      hand.classList.remove('dealing');
      setTimeout(() => {
        overlay.classList.add('hidden');
        overlay.classList.remove('dealing', 'done');
        dealAnimating = false;
      }, 380);
    }, 950);
  }, 900);
}

// ═══════════════════════════════════════════════════════ REACTIONS & CHAT
function seatPosition(seat) {
  if (seat === null || seat === undefined) {
    const felt = $('feltTable').getBoundingClientRect();
    return { x: felt.left + felt.width / 2, y: felt.top + felt.height / 2 };
  }
  const zone = $(`zone${visualDir(seat)}`);
  const avatar = zone && (zone.querySelector('.pz-avatar') || zone);
  const r = avatar.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function sendReaction(reaction, toSeat = null) {
  socket.emit('sendReaction', { reaction, toSeat }, (res) => res && res.error && showToast(res.error));
}

for (const button of document.querySelectorAll('.reaction-btn')) {
  button.addEventListener('click', () => {
    sendReaction(button.dataset.reaction);
    closeMobileChat();
  });
}

for (const panel of document.querySelectorAll('.phrase-panel')) {
  panel.innerHTML = Object.entries(PHRASES).map(([id, text]) => `<button type="button" class="phrase-btn" data-phrase="${id}">${text}</button>`).join('');
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('[data-phrase]');
    if (!b) return;
    socket.emit('sendPhrase', { phrase: b.dataset.phrase }, (res) => res && res.error && showToast(res.error));
    closeMobileChat();
  });
}

socket.on('reactionEvent', ({ reaction, seat, toSeat }) => {
  playSfx('reaction');
  const layer = byId('reactionsLayer');
  const bubble = document.createElement('div');
  bubble.className = 'reaction-float';
  bubble.textContent = REACTIONS[reaction] || '✨';
  const from = seatPosition(seat);
  bubble.style.left = `${from.x}px`;
  bubble.style.top = `${from.y}px`;
  layer.appendChild(bubble);
  if (toSeat !== null && toSeat !== undefined && !prefersReducedMotion.matches) {
    const to = seatPosition(toSeat);
    bubble.classList.add('aimed');
    bubble.animate([
      { transform: 'translate(-50%, -50%) scale(0.6)', opacity: 0 },
      { transform: 'translate(-50%, -50%) scale(1.1)', opacity: 1, offset: 0.15 },
      { transform: `translate(calc(-50% + ${to.x - from.x}px), calc(-50% + ${to.y - from.y}px)) scale(1)`, opacity: 1, offset: 0.75 },
      { transform: `translate(calc(-50% + ${to.x - from.x}px), calc(-50% + ${to.y - from.y - 30}px)) scale(1.2)`, opacity: 0 },
    ], { duration: 1800, easing: 'cubic-bezier(0.3, 0.7, 0.3, 1)', fill: 'forwards' });
  }
  setTimeout(() => bubble.remove(), 2800);
});

socket.on('phraseEvent', ({ phrase, seat, name }) => {
  const text = PHRASES[phrase];
  if (!text) return;
  playSfx('reaction');
  const layer = byId('reactionsLayer');
  const bubble = document.createElement('div');
  bubble.className = 'speech-bubble';
  bubble.textContent = text;
  const pos = seatPosition(seat);
  bubble.style.left = `${pos.x}px`;
  bubble.style.top = `${pos.y - 40}px`;
  bubble.setAttribute('aria-label', `${name}: ${text}`);
  layer.appendChild(bubble);
  setTimeout(() => bubble.remove(), 3200);
});

// Click a player's avatar → pick a reaction aimed at them
const picker = byId('reactionPicker');
picker.innerHTML = Object.entries(REACTIONS).filter(([id]) => id !== 'waiting').map(([id, emoji]) => `<button type="button" role="menuitem" data-reaction="${id}" aria-label="${id.replace('_', ' ')}">${emoji}</button>`).join('');
let pickerSeat = null;

function hideReactionPicker() {
  picker.classList.add('hidden');
  pickerSeat = null;
}

document.addEventListener('click', (e) => {
  const avatar = e.target.closest('.pz-avatar[data-seat]');
  if (avatar && avatar.tagName === 'BUTTON') {
    pickerSeat = Number(avatar.dataset.seat);
    const r = avatar.getBoundingClientRect();
    picker.style.left = `${Math.min(window.innerWidth - 230, Math.max(8, r.left + r.width / 2 - 110))}px`;
    picker.style.top = `${r.bottom + 6}px`;
    picker.classList.remove('hidden');
    picker.querySelector('button').focus({ preventScroll: true });
    return;
  }
  const choice = e.target.closest('#reactionPicker [data-reaction]');
  if (choice && pickerSeat !== null) {
    sendReaction(choice.dataset.reaction, pickerSeat);
    hideReactionPicker();
    return;
  }
  if (!e.target.closest('#reactionPicker')) hideReactionPicker();
});

const mReactToggle = byId('m-reactToggle');
const mReactionsInner = byId('m-reactionsInner');
function closeMobileChat() {
  mReactionsInner.classList.remove('open');
  mReactToggle.setAttribute('aria-expanded', 'false');
}
mReactToggle.addEventListener('click', () => {
  const open = mReactionsInner.classList.toggle('open');
  mReactToggle.setAttribute('aria-expanded', String(open));
});

// ═══════════════════════════════════════════════════════════ TICKER
setInterval(() => {
  const state = lastState;
  if (!state || state.phase === 'waiting') return;
  const s = activeScreen();
  if (s !== 'gameTable' && s !== 'mobileGame') return;
  renderTurnClocks(state);
  renderTurnLine(state);
  tickActionSheet(state);
  tickRoundEnd(state);
}, 250);

// ═══════════════════════════════════════════════════════════ CONNECTION
let reconnecting = false;

socket.on('disconnect', () => {
  if (myRoomId) {
    reconnecting = true;
    showToast('Connection lost. Reconnecting…', 8000);
  }
});

socket.on('connect', () => {
  if (myRoomId) {
    // Mid-session drop: re-register with the server.
    if (amSpectator) {
      socket.emit('watchRoom', { roomId: myRoomId }, () => {});
    } else {
      socket.emit('reconnectRoom', { roomId: myRoomId, playerName: sessionStorage.getItem('cg_name') || '' }, (res) => {
        if (!res || res.error) showToast('Couldn\'t rejoin. The game may have ended.', 4000);
        else if (reconnecting) showToast('Back in the game!');
        reconnecting = false;
      });
    }
  }
});

/** First load: route /t/CODE to the table (reconnecting if this tab was already in it). */
function route() {
  const match = location.pathname.match(/^\/t\/([A-Za-z0-9]{4,8})\/?$/);
  let savedRoom = null;
  let savedName = '';
  try {
    savedRoom = sessionStorage.getItem('cg_room');
    savedName = sessionStorage.getItem('cg_name') || '';
  } catch (_) { /* private mode */ }

  if (!match) {
    clearSession(); // going home means leaving; never auto-rejoin from here
    return;
  }
  const code = match[1].toUpperCase();
  if (savedRoom === code && savedName) {
    const tryReconnect = () => socket.emit('reconnectRoom', { roomId: code, playerName: savedName }, (res) => {
      if (res && res.ok) {
        myRoomId = res.roomId;
        mySeat = res.seat;
        amSpectator = false;
        history.replaceState(null, '', `/t/${res.roomId}`);
        showScreen('waitingRoom');
      } else {
        clearSession();
        showJoinScreen(code);
      }
    });
    if (socket.connected) tryReconnect();
    else socket.once('connect', tryReconnect);
    return;
  }
  showJoinScreen(code);
}

applySettings();
route();

// Installable app (works as a home-screen icon); never caches live game traffic.
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
