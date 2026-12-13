'use strict';

// ═══════════════════════════════════════════════════════════════════════════
// CardArena client: app shell, the path to a table, the lobby and the connection.
//   Screens: welcome (first visit) · home · games · setup · joinScreen (invite
//            link) · waitingRoom (lobby) · table (see table.js)
// Pictures come from art.js (window.CardArt); rules from rules.js.
// ═══════════════════════════════════════════════════════════════════════════

const socket = io();
const Art = window.CardArt;
const RULES = window.GAME_RULES;

let myRoomId = null;
let mySeat = null;
let amSpectator = false;
let lastState = null;
let selectedGame = 'judgement';
let selectedAvatar = 'strategist';
let mode = 'friends';                 // how the player is setting up a table: friends | practice
let readySent = false;

// ─── Games ──────────────────────────────────────────────────────────────────
const GAMES = {
  judgement: { name: 'Judgement', players: '4 players, in pairs', time: '20–40 min', level: 'Medium', pitch: 'Bid how many tricks your team can take, call trump, then hit your target before the other pair hits theirs.' },
  dehla: { name: 'Dehla Pakad', players: '4 players, in pairs', time: '15–30 min', level: 'Easy', pitch: 'No bidding. Win the tricks that hold the four 10s; trump is set by the first player who can\'t follow suit.' },
  badam: { name: 'Badam Satti', players: '2 to 6 players', time: '15–30 min', level: 'Easy', pitch: 'Build each suit out from its 7. Play when you can, pass when you can\'t, and be first to empty your hand.' },
  teendopaanch: { name: 'Teen Do Paanch', players: '3 players', time: '20–30 min', level: 'Medium', pitch: 'Everyone has a target of 5, 3 or 2 tricks. Beat yours and you draw cards blind from whoever fell short.' },
  cabo: { name: 'Cabo', players: '2 to 6 players', time: '15–30 min', level: 'Easy', pitch: 'Shed singles, sets and runs to get your hand to 9 or less, then call Cabo before anyone else does.' },
  spades: { name: 'Spades', players: '4 players, in pairs', time: '30–45 min', level: 'Medium', pitch: 'Bid your tricks or go Nil. Spades are always trump, and overtricks pile up as costly bags.' },
  hearts: { name: 'Hearts', players: '4 players', time: '20–40 min', level: 'Medium', pitch: 'Every player for themselves. Dodge the hearts and the Queen of Spades, or take them all.' },
  bridge: { name: 'Bridge', players: '4 players, in pairs', time: '45–90 min', level: 'Advanced', pitch: 'Bid a contract with your partner, then make it with your partner\'s hand laid face up as the dummy.' },
};
const GAME_ORDER = ['judgement', 'dehla', 'badam', 'teendopaanch', 'cabo', 'spades', 'hearts', 'bridge'];
const GAME_NAMES = Object.fromEntries(GAME_ORDER.map((g) => [g, GAMES[g].name]));
const SOLO_GAMES = new Set(['hearts', 'badam', 'cabo', 'teendopaanch']);
const isSolo = (g) => SOLO_GAMES.has(g);
const HIGH_WINS = new Set(['teendopaanch']);
const BOARD_GAMES = new Set(['badam', 'cabo']);
const PLAYER_COUNTS = { badam: [2, 3, 4, 5, 6], cabo: [2, 3, 4, 5, 6], teendopaanch: [3] };
const DEFAULT_PLAYERS = { badam: 4, cabo: 4, teendopaanch: 3 };
const MATCH_LENGTHS = {
  judgement: { key: 'totalRounds', def: 7, options: [[3, 'Short · 3'], [7, 'Standard · 7'], [11, 'Long · 11']] },
  dehla: { key: 'totalRounds', def: 7, options: [[3, 'Short · 3'], [7, 'Standard · 7'], [11, 'Long · 11']] },
  spades: { key: 'targetScore', def: 300, options: [[200, 'Short · 200'], [300, 'Standard · 300'], [500, 'Long · 500']] },
  hearts: { key: 'targetScore', def: 100, options: [[50, 'Short · 50'], [100, 'Standard · 100']] },
  bridge: { key: 'totalRounds', def: 8, options: [[4, 'Short · 4'], [8, 'Standard · 8'], [12, 'Long · 12']] },
  badam: { key: 'totalRounds', def: 5, options: [[3, 'Short · 3'], [5, 'Standard · 5'], [7, 'Long · 7']] },
  cabo: { key: 'targetScore', def: 100, options: [[50, 'Short · 50'], [100, 'Standard · 100'], [200, 'Long · 200']] },
  teendopaanch: { key: 'totalRounds', def: 6, options: [[3, 'Short · 3'], [6, 'Standard · 6'], [9, 'Long · 9']] },
};

function matchLengthText(gameType, info) {
  const players = PLAYER_COUNTS[gameType] && info.playerCount ? `${info.playerCount} players · ` : '';
  if (MATCH_LENGTHS[gameType] && MATCH_LENGTHS[gameType].key === 'targetScore') return `${players}to ${info.targetScore} points`;
  if (['bridge', 'badam', 'teendopaanch'].includes(gameType)) return `${players}${plural(info.totalRounds, 'deal')}`;
  return plural(info.totalRounds, 'round');
}

function roundWord(gameType) {
  if (['bridge', 'badam', 'cabo', 'teendopaanch'].includes(gameType)) return 'Deal';
  if (gameType === 'spades' || gameType === 'hearts') return 'Hand';
  return 'Round';
}
const countedRounds = (g) => ['judgement', 'dehla', 'bridge', 'badam', 'teendopaanch'].includes(g);

// ─── Cards & suits ──────────────────────────────────────────────────────────
const SUIT_NAMES = { spades: 'Spades', hearts: 'Hearts', diamonds: 'Diamonds', clubs: 'Clubs' };
const SUIT_SINGULAR = { spades: 'Spade', hearts: 'Heart', diamonds: 'Diamond', clubs: 'Club' };
const RANK_NAMES = { A: 'Ace', K: 'King', Q: 'Queen', J: 'Jack' };
const RANK_VALUES = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14 };
const RED_SUITS = new Set(['hearts', 'diamonds']);
const REACTIONS = ['laugh', 'cry', 'well_played', 'angry', 'fire'];
const REACTION_LABELS = { laugh: 'Laugh', cry: 'Sad', well_played: 'Well played', angry: 'Angry', fire: 'On fire', waiting: 'Waiting' };
const PHRASES = { nice: 'Nice one!', thanks: 'Thanks, partner!', sorry: 'Sorry, partner', oops: 'Oops', hurry: 'Your turn!', gg: 'Good game' };

// ─── DOM helpers ────────────────────────────────────────────────────────────
const byId = (id) => document.getElementById(id);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const isTouch = window.matchMedia('(hover: none)').matches;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const HI_UNITS = { card: 'पत्ते', trick: 'हाथ', point: 'अंक', deal: 'बाज़ी', round: 'राउंड', pull: 'खिंचाई', match: 'मैच', ten: 'दहले', bag: 'बैग', overtrick: 'अतिरिक्त हाथ', seat: 'सीट' };
function plural(n, one, many = `${one}s`) {
  if (I18N.lang === 'hi' && HI_UNITS[one]) return `${n} ${n === 1 && one === 'card' ? 'पत्ता' : HI_UNITS[one]}`;
  return `${n} ${n === 1 ? one : many}`;
}

/** "Deal 3 of 6" (or "Deal 3" when the match isn't a set number of deals). */
function roundLabel(state) {
  const word = t(roundWord(state.gameType));
  return countedRounds(state.gameType) ? t('{word} {n} of {total}', { word, n: state.roundNumber, total: state.totalRounds }) : `${word} ${state.roundNumber}`;
}

function avatarHTML(id, cls = '') {
  const ch = Art.CHARACTERS[id] || Art.CHARACTERS.strategist;
  return `<span class="av ${cls}" role="img" aria-label="${ch.label}">${Art.avatar(id)}</span>`;
}

/** A suit symbol in its colour; with a name if asked. */
function suitHTML(suit, withName = false) {
  if (!suit) return '';
  const colour = RED_SUITS.has(suit) ? 'red' : 'black';
  return `<span class="${colour}">${Art.pip(suit)}</span>${withName ? ` ${SUIT_NAMES[suit]}` : ''}`;
}

function cardName(card) {
  if (card.rank === 'JK') return `${card.suit === 'red' ? 'Red' : 'Black'} Joker`;
  return `${RANK_NAMES[card.rank] || card.rank} of ${SUIT_NAMES[card.suit]}`;
}

const cardFromId = (id) => {
  const [rank, suit] = id.split('_');
  return { rank, suit };
};

/** A small face-up card. */
function miniCardHTML(card, cls = '') {
  return `<span class="mini ${cls}" role="img" aria-label="${escapeHTML(cardName(card))}">${Art.card(card)}</span>`;
}
const cardShortHTML = (id) => miniCardHTML(cardFromId(id));

/** A card written as text: "9" plus its suit symbol. */
function cardText(card) {
  if (card.rank === 'JK') return 'Joker';
  return `${card.rank}${suitHTML(card.suit)}`;
}

function fillIcons(root = document) {
  for (const el of $$('[data-icon]', root)) {
    if (el.dataset.iconDone) continue;
    el.dataset.iconDone = '1';
    el.insertAdjacentHTML('afterbegin', Art.icon(el.dataset.icon));
  }
}

const BRAND_MARK = `<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="5" y="6" width="15" height="21" rx="3" transform="rotate(-12 12 16)" fill="#e8643c"/><rect x="12" y="5" width="15" height="21" rx="3" transform="rotate(8 20 16)" fill="#fbf8f1"/><g transform="translate(15.5 10.5) scale(.09)" fill="#1c1e26"><path d="M50 6C60 26 94 42 94 66c0 15-11 25-25 25-8 0-14-4-17-9l6 17H42l6-17c-3 5-9 9-17 9C17 91 6 81 6 66 6 42 40 26 50 6z"/></g></svg>`;

// ─── Screens ────────────────────────────────────────────────────────────────
const SCREENS = ['welcome', 'home', 'games', 'setup', 'joinScreen', 'waitingRoom', 'table', 'stats'];
const BACK_TO = { games: 'home', setup: 'games', welcome: 'home', stats: 'home' };
let currentScreen = null;

function showScreen(name) {
  for (const s of SCREENS) byId(s).classList.toggle('active', s === name);
  currentScreen = name;
  document.body.classList.toggle('in-table', name === 'table');
  const back = BACK_TO[name] && !(name === 'welcome' && !profileComplete());
  byId('btnBack').classList.toggle('hidden', !back);
  if (name !== 'table') window.scrollTo(0, 0);
}

byId('btnBack').addEventListener('click', () => {
  const to = BACK_TO[currentScreen];
  if (to === 'home') renderHome();
  if (to) showScreen(to);
});

// ─── Toasts, modals, sheets ─────────────────────────────────────────────────
let toastTimer = null;
function showToast(msg, duration = 2800) {
  const el = byId('toast');
  if (!msg) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), duration);
}

function showError(id, msg) {
  const el = byId(id);
  el.textContent = msg;
  el.classList.remove('hidden');
}
const hideError = (id) => byId(id).classList.add('hidden');

const modalReturnFocus = new Map();
function openModal(id) {
  const modal = byId(id);
  if (modal.classList.contains('hidden')) modalReturnFocus.set(id, document.activeElement);
  modal.classList.remove('hidden');
  const focusable = modal.querySelector('[data-autofocus], .btn-primary:not([disabled]), button:not([disabled]), input');
  if (focusable && !isTouch) setTimeout(() => focusable.focus({ preventScroll: true }), 40);
}

function closeModal(id) {
  const modal = byId(id);
  if (!modal || modal.classList.contains('hidden')) return;
  modal.classList.add('hidden');
  const back = modalReturnFocus.get(id);
  if (back && back.focus && document.contains(back)) back.focus({ preventScroll: true });
  modalReturnFocus.delete(id);
}

document.addEventListener('click', (e) => {
  const closer = e.target.closest('[data-close-modal]');
  if (closer) closeModal(closer.closest('.modal, .sheet').id);
});
/**
 * The app's own confirmation dialog (instead of the browser's confirm()): resolves
 * true if the player chose `ok`, false for `cancel`, the backdrop or Escape.
 */
let confirmResolve = null;
function askConfirm({ title, body = '', ok = 'OK', cancel = 'Cancel', danger = false, icon = 'help' }) {
  if (confirmResolve) confirmResolve(false);
  byId('confirmIcon').innerHTML = Art.icon(icon);
  byId('confirmIcon').classList.toggle('danger', danger);
  byId('confirmTitle').textContent = title;
  byId('confirmBody').textContent = body;
  const okBtn = byId('confirmOk');
  okBtn.textContent = ok;
  okBtn.className = `btn btn-lg ${danger ? 'btn-danger' : 'btn-primary'}`;
  byId('confirmCancel').textContent = cancel;
  openModal('confirmModal');
  setTimeout(() => byId('confirmCancel').focus({ preventScroll: true }), 60);
  return new Promise((resolve) => { confirmResolve = resolve; });
}
function settleConfirm(answer) {
  closeModal('confirmModal');
  const resolve = confirmResolve;
  confirmResolve = null;
  if (resolve) resolve(answer);
}
byId('confirmOk').addEventListener('click', () => settleConfirm(true));
byId('confirmCancel').addEventListener('click', () => settleConfirm(false));
byId('confirmModal').querySelector('.modal-backdrop').addEventListener('click', () => settleConfirm(false));

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (confirmResolve) return settleConfirm(false);
  for (const id of ['rulesModal', 'settingsModal', 'friendsModal', 'replayModal']) closeModal(id);
  byId('gameDetail').classList.remove('open');
  closeTablePopovers();
});

// ═══════════════════════════════════════════════════════════ SETTINGS
const SETTINGS_KEY = 'cg_settings';
const settings = { music: false, sfx: true, vibrate: true, felt: 'green', back: 'lattice', fourColour: false, largeCards: false, autoPass: true };
try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch (_) { /* defaults */ }
if (!['lattice', 'crimson', 'midnight', 'ochre'].includes(settings.back)) settings.back = 'lattice';

const FELTS = [['green', '#1f4d3a', 'Green'], ['blue', '#1e4566', 'Blue'], ['maroon', '#5a2733', 'Maroon'], ['charcoal', '#33393b', 'Charcoal']];
const BACKS = [['lattice', 'Green lattice'], ['crimson', 'Crimson'], ['midnight', 'Midnight'], ['ochre', 'Ochre']];

function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (_) { /* private mode */ }
}

function applySettings() {
  document.body.dataset.felt = settings.felt;
  document.documentElement.style.setProperty('--back', Art.back(settings.back));
  Art.setFourColour(settings.fourColour);
  document.body.classList.toggle('large-cards', settings.largeCards);
  byId('setMusic').checked = settings.music;
  byId('setSfx').checked = settings.sfx;
  byId('setVibrate').checked = settings.vibrate;
  byId('setFourColour').checked = settings.fourColour;
  byId('setLargeCards').checked = settings.largeCards;
  byId('setAutoPass').checked = settings.autoPass;
  byId('feltPicker').innerHTML = FELTS.map(([v, c, label]) => `<button type="button" role="radio" class="swatch${settings.felt === v ? ' selected' : ''}" aria-checked="${settings.felt === v}" data-value="${v}" aria-label="${label}" style="background:${c}"></button>`).join('');
  byId('backPicker').innerHTML = BACKS.map(([v, label]) => `<button type="button" role="radio" class="swatch${settings.back === v ? ' selected' : ''}" aria-checked="${settings.back === v}" data-value="${v}" aria-label="${label}" style="background-image:${Art.back(v)}"></button>`).join('');
  if (settings.music) Music.start();
  else Music.stop();
  if (lastState && currentScreen === 'table' && typeof renderTable === 'function') {
    byId('hand').dataset.sig = '';
    renderTable(lastState, { force: true });
  }
}

for (const [id, key] of [['setMusic', 'music'], ['setSfx', 'sfx'], ['setVibrate', 'vibrate'], ['setFourColour', 'fourColour'], ['setLargeCards', 'largeCards'], ['setAutoPass', 'autoPass']]) {
  byId(id).addEventListener('change', (e) => {
    settings[key] = e.target.checked;
    if (key === 'music') unlockAudio();
    if (key === 'vibrate' && settings.vibrate) vibrate(30);
    saveSettings();
    applySettings();
  });
}
for (const [pickerId, key] of [['feltPicker', 'felt'], ['backPicker', 'back']]) {
  byId(pickerId).addEventListener('click', (e) => {
    const b = e.target.closest('[data-value]');
    if (!b) return;
    settings[key] = b.dataset.value;
    saveSettings();
    applySettings();
  });
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-open-settings]')) openModal('settingsModal');
});

function vibrate(pattern) {
  if (settings.vibrate && navigator.vibrate) {
    try { navigator.vibrate(pattern); } catch (_) { /* unsupported */ }
  }
}

// ═══════════════════════════════════════════════════════════════ SOUND
let audioCtx = null;
let sfxGain = null;
let musicGain = null;
let noiseBuffer = null;

function ensureAudio() {
  if (audioCtx) return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  audioCtx = new Ctx();
  sfxGain = audioCtx.createGain();
  sfxGain.gain.value = 0.5;
  sfxGain.connect(audioCtx.destination);
  musicGain = audioCtx.createGain();
  musicGain.gain.value = 0;
  const lowpass = audioCtx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 1400;
  musicGain.connect(lowpass);
  lowpass.connect(audioCtx.destination);
  noiseBuffer = audioCtx.createBuffer(1, audioCtx.sampleRate * 0.25, audioCtx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  loadSamples();
}

// Recorded card sounds (Kenney "Casino Audio", CC0). Until they load, or if they
// can't, the synthesized sounds below stand in.
const SAMPLE_FILES = ['play-1', 'play-2', 'play-3', 'slide-1', 'slide-2', 'slide-3', 'shuffle', 'fan', 'collect'];
const samples = {};
function loadSamples() {
  for (const name of SAMPLE_FILES) {
    fetch(`/sounds/${name}.wav`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
      .then((buf) => new Promise((resolve, reject) => audioCtx.decodeAudioData(buf, resolve, reject)))
      .then((decoded) => { samples[name] = decoded; })
      .catch(() => {});
  }
}

/** Plays a recording (a random take of `names`); false if none has loaded yet. */
function sample(names, { vol = 1, when = 0 } = {}) {
  if (!audioCtx || audioCtx.state !== 'running') return false;
  const ready = [].concat(names).filter((n) => samples[n]);
  if (!ready.length) return false;
  const src = audioCtx.createBufferSource();
  src.buffer = samples[ready[Math.floor(Math.random() * ready.length)]];
  src.playbackRate.value = 0.94 + Math.random() * 0.12;
  const gain = audioCtx.createGain();
  gain.gain.value = vol;
  src.connect(gain);
  gain.connect(sfxGain);
  src.start(audioCtx.currentTime + when);
  return true;
}

function unlockAudio() {
  ensureAudio();
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  if (settings.music) Music.start();
}

/** A soft papery snap: filtered noise, the sound of a card on cloth. */
function snap({ when = 0, freq = 2600, q = 0.9, vol = 0.5, length = 0.09 } = {}) {
  if (!audioCtx || audioCtx.state !== 'running' || !noiseBuffer) return;
  const t0 = audioCtx.currentTime + when;
  const src = audioCtx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = audioCtx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = q;
  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + length);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(sfxGain);
  src.start(t0);
  src.stop(t0 + length + 0.02);
}

function tone({ freq, type = 'sine', duration = 0.15, vol = 0.12, when = 0, attack = 0.015, out = null }) {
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
    case 'card': if (!sample(['play-1', 'play-2', 'play-3'], { vol: 1.1 })) { snap({ freq: 2400, vol: 0.55 }); snap({ when: 0.02, freq: 900, vol: 0.25, length: 0.06 }); } break;
    case 'cardOther': if (!sample(['slide-1', 'slide-2', 'slide-3'], { vol: 0.8 })) snap({ freq: 2100, vol: 0.4 }); break;
    case 'deal':
      if (sample('shuffle', { vol: 0.9 })) for (let i = 0; i < 5; i++) sample(['slide-1', 'slide-2', 'slide-3'], { vol: 0.45, when: 0.75 + i * 0.11 });
      else for (let i = 0; i < 8; i++) snap({ when: i * 0.07, freq: 2800 + (i % 3) * 300, vol: 0.28, length: 0.05 });
      break;
    case 'collect': if (!sample('collect', { vol: 0.75 })) snap({ freq: 1500, q: 0.6, vol: 0.35, length: 0.16 }); break;
    case 'fan': if (!sample('fan', { vol: 0.7 })) snap({ freq: 3000, vol: 0.2, length: 0.12 }); break;
    case 'click': snap({ freq: 3600, vol: 0.18, length: 0.03 }); break;
    case 'yourTurn': tone({ freq: 660, vol: 0.09 }); tone({ freq: 990, vol: 0.07, when: 0.11, duration: 0.22 }); break;
    case 'warning': tone({ freq: 520, type: 'triangle', duration: 0.08, vol: 0.06 }); tone({ freq: 520, type: 'triangle', duration: 0.08, vol: 0.06, when: 0.16 }); break;
    case 'roundOver': tone({ freq: 523, vol: 0.09 }); tone({ freq: 659, vol: 0.08, when: 0.12 }); tone({ freq: 784, vol: 0.07, when: 0.24, duration: 0.3 }); break;
    case 'gameOver': [392, 523, 659, 784].forEach((f, i) => tone({ freq: f, type: 'triangle', vol: 0.09, when: i * 0.11, duration: 0.3 })); break;
    case 'reaction': tone({ freq: 880, vol: 0.05, duration: 0.08 }); break;
    default: break;
  }
}

/** Gentle ambience: slow, soft chords (off by default). */
const Music = {
  timer: null,
  step: 0,
  chords: [[220.0, 261.63, 329.63], [174.61, 220.0, 261.63], [196.0, 246.94, 293.66], [164.81, 207.65, 246.94]],
  start() {
    ensureAudio();
    if (!audioCtx || this.timer) return;
    musicGain.gain.cancelScheduledValues(audioCtx.currentTime);
    musicGain.gain.linearRampToValueAtTime(0.05, audioCtx.currentTime + 2);
    const play = () => {
      const chord = this.chords[this.step % this.chords.length];
      for (const f of chord) tone({ freq: f, duration: 4.6, vol: 0.5, attack: 1.4, out: musicGain });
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
  if (e.target.closest('.btn, .choice, .game-tile, .action-card, .segmented button, .avatar-btn')) playSfx('click');
});

// ═══════════════════════════════════════════════════════════════ PROFILE
const PROFILE_KEY = 'cg_profile';

function loadProfile() {
  try {
    const p = JSON.parse(localStorage.getItem(PROFILE_KEY) || '{}');
    return { name: typeof p.name === 'string' ? p.name : '', avatar: Art.CHARACTERS[p.avatar] ? p.avatar : 'strategist' };
  } catch (_) {
    return { name: '', avatar: 'strategist' };
  }
}

function saveProfile(name, avatar) {
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify({ name, avatar })); } catch (_) { /* private mode */ }
  document.dispatchEvent(new CustomEvent('cardarena:profile', { detail: { name, avatar } }));
}

const playerName = () => byId('playerName').value.trim();
const profileComplete = () => Boolean(playerName());

function renderAvatarPicker(container) {
  container.innerHTML = Object.entries(Art.CHARACTERS).map(([id, ch]) => `
    <button type="button" class="avatar-btn" role="radio" aria-checked="false" data-avatar="${id}" aria-label="${ch.label}" title="${ch.label}">
      ${avatarHTML(id)}
    </button>`).join('');
  container.addEventListener('click', (e) => {
    const btn = e.target.closest('.avatar-btn');
    if (btn) selectAvatar(btn.dataset.avatar);
  });
  container.addEventListener('keydown', (e) => {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    const ids = Object.keys(Art.CHARACTERS);
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
    const next = ids[(ids.indexOf(selectedAvatar) + step + ids.length) % ids.length];
    selectAvatar(next);
    container.querySelector(`[data-avatar="${next}"]`).focus();
    e.preventDefault();
  });
}

function selectAvatar(id) {
  if (!Art.CHARACTERS[id]) return;
  selectedAvatar = id;
  for (const btn of $$('.avatar-btn')) {
    const on = btn.dataset.avatar === id;
    btn.classList.toggle('selected', on);
    btn.setAttribute('aria-checked', String(on));
    btn.tabIndex = on ? 0 : -1;
  }
  byId('helloAvatar').innerHTML = Art.avatar(id);
}

function setPlayerName(name, { onlyIfEmpty = false } = {}) {
  for (const input of [byId('playerName'), byId('joinName')]) {
    if (onlyIfEmpty && input.value.trim()) continue;
    input.value = name;
  }
  renderHome();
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

// ─── Welcome ────────────────────────────────────────────────────────────────
let afterWelcome = null;

function openWelcome(next = null) {
  afterWelcome = next;
  byId('btnWelcomeDone').textContent = profileComplete() ? 'Save' : 'Continue';
  showScreen('welcome');
  if (!isTouch) setTimeout(() => byId('playerName').focus(), 60);
}

byId('btnWelcomeDone').addEventListener('click', () => {
  if (!readName('playerName', 'nameError')) return;
  const next = afterWelcome;
  afterWelcome = null;
  if (next) next();
  else {
    renderHome();
    showScreen('home');
  }
});
byId('playerName').addEventListener('keydown', (e) => { if (e.key === 'Enter') byId('btnWelcomeDone').click(); });

// ═══════════════════════════════════════════════════════════════ HOME
function renderHome() {
  const name = playerName();
  byId('helloTitle').textContent = name ? t('Hi {name}, ready to play?', { name }) : t('Ready to play?');
  byId('helloAvatar').innerHTML = Art.avatar(selectedAvatar);
  const art = (ids) => ids.map((id) => avatarHTML(id, 'av-xl')).join('');
  byId('home').querySelector('.ac-friends').innerHTML = art([selectedAvatar, 'bluffer', 'shark', 'captain'].filter((v, i, a) => a.indexOf(v) === i).slice(0, 4));
  byId('home').querySelector('.ac-practice').innerHTML = `${miniCardHTML({ rank: 'A', suit: 'spades' })}${miniCardHTML({ rank: 'K', suit: 'hearts' })}<span class="bot">${Art.icon('bot')}</span>`;
  byId('home').querySelector('.ac-join').innerHTML = `${miniCardHTML({ rank: '7', suit: 'hearts' })}${miniCardHTML({ rank: 'JK', suit: 'red' })}`;
}

byId('btnEditProfile').addEventListener('click', () => openWelcome());
byId('actFriends').addEventListener('click', () => startFlow('friends'));
byId('actPractice').addEventListener('click', () => startFlow('practice'));

function startFlow(nextMode) {
  mode = nextMode;
  byId('gamesStep').textContent = mode === 'practice' ? 'Practise with AI' : 'Play with friends';
  renderGames();
  showScreen('games');
}

byId('actJoin').addEventListener('submit', (e) => {
  e.preventDefault();
  const code = readJoinCode();
  if (!code) return;
  const go = () => socket.emit('joinRoom', { roomId: code, playerName: playerName(), avatar: selectedAvatar }, (res) => {
    if (res.error) {
      showScreen('home');
      return showError('lobbyError', res.error);
    }
    hideError('lobbyError');
    enterRoom(res.roomId, res.seat, false);
  });
  if (!profileComplete()) openWelcome(go);
  else go();
});

byId('btnWatch').addEventListener('click', () => {
  const code = readJoinCode();
  if (code) watchTable(code, 'lobbyError');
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

function watchTable(code, errorId) {
  socket.emit('watchRoom', { roomId: code }, (res) => {
    if (res.error) return showError(errorId, res.error);
    hideError(errorId);
    enterRoom(res.roomId, null, true);
  });
}

// ═══════════════════════════════════════════════════════════ CHOOSE A GAME
function renderGames() {
  byId('gameGrid').innerHTML = GAME_ORDER.map((g) => `
    <button type="button" class="game-tile${g === selectedGame ? ' selected' : ''}" role="radio" aria-checked="${g === selectedGame}" data-game="${g}">
      ${Art.gameMark(g)}
      <span><span class="gt-name">${GAMES[g].name}</span><span class="gt-meta">${GAMES[g].players}</span></span>
    </button>`).join('');
  renderGameDetail();
}

function renderGameDetail() {
  const g = GAMES[selectedGame];
  byId('gameDetail').innerHTML = `
    <div class="gd-head">${Art.gameMark(selectedGame)}<div><h2>${g.name}</h2><span class="muted small">${g.players}</span></div>
      <button class="icon-btn gd-close" type="button" aria-label="Close" data-gd-close>${Art.icon('close')}</button></div>
    <p class="gd-pitch">${g.pitch}</p>
    <div class="gd-facts"><span class="tag">${Art.icon('clock')}${g.time}</span><span class="tag">${g.level}</span></div>
    <div class="gd-actions">
      <button class="btn btn-primary btn-lg" type="button" data-gd="continue">Continue</button>
      <button class="btn btn-quiet" type="button" data-gd="tutorial">${Art.icon('sparkle')}${t('Learn with a tutorial')}</button>
      <button class="btn btn-quiet" type="button" data-gd="rules">How to play</button>
      <button class="btn btn-quiet" type="button" data-gd="demo">${Art.icon('eye')}Watch a demo game</button>
    </div>`;
}

byId('gameGrid').addEventListener('click', (e) => {
  const tile = e.target.closest('[data-game]');
  if (!tile) return;
  selectedGame = tile.dataset.game;
  for (const t of $$('.game-tile')) {
    const on = t === tile;
    t.classList.toggle('selected', on);
    t.setAttribute('aria-checked', String(on));
  }
  renderGameDetail();
  byId('gameDetail').classList.add('open');
});

byId('gameDetail').addEventListener('click', (e) => {
  if (e.target.closest('[data-gd-close]')) byId('gameDetail').classList.remove('open');
  const b = e.target.closest('[data-gd]');
  if (!b) return;
  if (b.dataset.gd === 'rules') openRules(selectedGame);
  if (b.dataset.gd === 'continue') {
    byId('gameDetail').classList.remove('open');
    renderSetup();
    showScreen('setup');
  }
  if (b.dataset.gd === 'tutorial') {
    byId('gameDetail').classList.remove('open');
    startTutorial(selectedGame);
  }
  if (b.dataset.gd === 'demo') {
    socket.emit('startSimulation', { gameType: selectedGame, ...lengthPayload(), aiSpeed: 'normal' }, (res) => {
      if (res.error) return showToast(res.error);
      enterRoom(res.roomId, null, true);
    });
  }
});

// ═══════════════════════════════════════════════════════════ TABLE OPTIONS
const selectedLength = {};
const selectedPlayers = {};
let selectedAiSpeed = null;
let selectedTurnSeconds = null;

const lengthValue = (g = selectedGame) => selectedLength[g] ?? MATCH_LENGTHS[g].def;
const playersValue = (g = selectedGame) => selectedPlayers[g] ?? DEFAULT_PLAYERS[g] ?? 4;
const aiSpeedValue = () => selectedAiSpeed || (mode === 'practice' ? 'relaxed' : 'normal');
const timerOptions = () => (mode === 'practice' ? [[0, 'No limit'], [30, '30s'], [60, '60s']] : [[15, '15s'], [30, '30s'], [60, '60s']]);
const turnSecondsValue = () => (selectedTurnSeconds !== null && timerOptions().some(([v]) => v === selectedTurnSeconds) ? selectedTurnSeconds : timerOptions()[mode === 'practice' ? 0 : 1][0]);

function lengthPayload() {
  return { [MATCH_LENGTHS[selectedGame].key]: lengthValue(), playerCount: playersValue() };
}

function segmentedHTML(options, current) {
  return options.map(([value, label]) => {
    const on = value === current;
    const text = String(label).replace(/^(Short|Standard|Long|No limit)/, (w) => t(w));
    return `<button type="button" role="radio" aria-checked="${on}" data-value="${value}"${on ? ' class="selected"' : ''}>${text}</button>`;
  }).join('');
}

function segmented(containerId, onChange) {
  byId(containerId).addEventListener('click', (e) => {
    const b = e.target.closest('[data-value]');
    if (!b) return;
    for (const other of $$('[data-value]', byId(containerId))) {
      const on = other === b;
      other.classList.toggle('selected', on);
      other.setAttribute('aria-checked', String(on));
    }
    onChange(b.dataset.value);
  });
}

function renderSetup() {
  const g = selectedGame;
  byId('setupStep').textContent = mode === 'practice' ? 'Practise with AI' : 'Play with friends';
  byId('setupTitle').textContent = GAMES[g].name;
  byId('setupLead').textContent = mode === 'practice'
    ? 'You and AI players. Take your time: there\'s no clock unless you want one.'
    : 'Choose the options, then invite friends from the table. Empty seats can be filled with AI players.';
  const counts = PLAYER_COUNTS[g];
  byId('playersRow').classList.toggle('hidden', !counts || counts.length < 2);
  if (counts && counts.length > 1) byId('playerPicker').innerHTML = segmentedHTML(counts.map((n) => [n, String(n)]), playersValue());
  byId('lengthLabel').textContent = MATCH_LENGTHS[g].key === 'targetScore' ? 'Play to' : g === 'bridge' || g === 'badam' || g === 'teendopaanch' ? 'Deals' : 'Rounds';
  byId('lengthPicker').innerHTML = segmentedHTML(MATCH_LENGTHS[g].options, lengthValue());
  updateLengthHelp();
  for (const b of $$('[data-value]', byId('aiSpeedPicker'))) {
    const on = b.dataset.value === aiSpeedValue();
    b.classList.toggle('selected', on);
    b.setAttribute('aria-checked', String(on));
  }
  updateAiHelp();
  byId('timerPicker').innerHTML = segmentedHTML(timerOptions(), turnSecondsValue());
  byId('timerHelp').textContent = mode === 'practice' ? 'With no limit, the game waits for you.' : 'If time runs out, a sensible move is made for you.';
  byId('advanced').querySelector('summary').textContent = `Time per turn: ${turnSecondsValue() ? `${turnSecondsValue()}s` : 'no limit'}`;
  byId('btnCreate').textContent = mode === 'practice' ? 'Start practice' : 'Create table';
}

function updateLengthHelp() {
  const n = lengthValue();
  const help = {
    judgement: `${n} rounds. The first pair to win ${Math.floor(n / 2) + 1} takes the match.`,
    dehla: `${n} rounds. The pair that wins the most rounds takes the match.`,
    spades: `First pair to ${n} points wins. Every 10 overtricks (bags) cost 100.`,
    hearts: `The game ends when someone reaches ${n} points. Lowest score wins.`,
    bridge: `${n} deals, scored like duplicate. The partnership with the most points wins.`,
    badam: `${n} deals. Cards left in your hand count against you; lowest total wins.`,
    cabo: `The game ends when someone reaches ${n} points. Lowest score wins.`,
    teendopaanch: `${n} deals, so everyone deals equally. Highest total over target wins.`,
  };
  byId('lengthHelp').textContent = help[selectedGame];
}

function updateAiHelp() {
  const text = { relaxed: 'AI players take a few seconds over each move, so you can follow along.', normal: 'AI players move at an everyday pace.', quick: 'AI players move briskly: for players who know the game.' };
  byId('aiSpeedHelp').textContent = text[aiSpeedValue()];
}

segmented('playerPicker', (v) => { selectedPlayers[selectedGame] = Number(v); });
segmented('lengthPicker', (v) => { selectedLength[selectedGame] = Number(v); updateLengthHelp(); });
segmented('aiSpeedPicker', (v) => { selectedAiSpeed = v; updateAiHelp(); });
segmented('timerPicker', (v) => {
  selectedTurnSeconds = Number(v);
  byId('advanced').querySelector('summary').textContent = `Time per turn: ${selectedTurnSeconds ? `${selectedTurnSeconds}s` : 'no limit'}`;
});
byId('btnSetupRules').addEventListener('click', () => openRules(selectedGame));

byId('btnCreate').addEventListener('click', () => {
  const create = () => socket.emit('createRoom', {
    playerName: playerName(),
    gameType: selectedGame,
    ...lengthPayload(),
    avatar: selectedAvatar,
    turnSeconds: turnSecondsValue(),
    aiSpeed: aiSpeedValue(),
    practice: mode === 'practice',
  }, (res) => {
    if (res.error) return showToast(res.error);
    enterRoom(res.roomId, res.seat, false);
  });
  if (!profileComplete()) openWelcome(create);
  else create();
});

/** A tutorial is a practice table (relaxed AI, no clock, shortest match) with the
 * coach on: every tip, and a suggested move on each of your turns. */
function startTutorial(game) {
  selectedGame = game;
  mode = 'practice';
  const go = () => socket.emit('createRoom', {
    playerName: playerName(),
    gameType: game,
    [MATCH_LENGTHS[game].key]: MATCH_LENGTHS[game].options[0][0],
    playerCount: DEFAULT_PLAYERS[game] || 4,
    avatar: selectedAvatar,
    turnSeconds: 0,
    aiSpeed: 'relaxed',
    practice: true,
  }, (res) => {
    if (res.error) return showToast(res.error);
    try { sessionStorage.setItem('cg_tutorial', res.roomId); } catch (_) { /* private mode */ }
    enterRoom(res.roomId, res.seat, false);
  });
  if (!profileComplete()) openWelcome(go);
  else go();
}

// ═══════════════════════════════════════════════════════════ INVITE LINK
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
  const details = `${GAME_NAMES[room.gameType] || 'Card game'} · ${matchLengthText(room.gameType, room)} · ${room.turnSeconds ? `${room.turnSeconds}s turns` : 'no time limit'}`;
  byId('joinEyebrow').textContent = 'You\'re invited';
  if (room.status === 'waiting' && room.openSeats > 0) {
    title.textContent = `Join ${host} table`;
    meta.textContent = `${details} · ${plural(room.openSeats, 'seat')} open`;
    form.classList.remove('hidden');
    watch.classList.remove('hidden');
    if (!isTouch) byId('joinName').focus();
    const params = new URLSearchParams(location.search);
    if (params.get('autojoin') === '1') {
      history.replaceState(null, '', location.pathname);
      const started = Date.now();
      const tryJoin = () => {
        if (currentScreen !== 'joinScreen') return;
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
  const name = readName('joinName', 'joinNameError');
  if (!name) return;
  socket.emit('joinRoom', { roomId: joinCode, playerName: name, avatar: selectedAvatar }, (res) => {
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
    sessionStorage.removeItem('cg_tutorial');
    sessionStorage.removeItem('cg_room');
    sessionStorage.removeItem('cg_name');
  } catch (_) { /* private mode */ }
}

function enterRoom(roomId, seat, spectator) {
  myRoomId = roomId;
  mySeat = spectator ? null : seat;
  amSpectator = Boolean(spectator);
  lastState = null;
  readySent = false;
  if (typeof resetTable === 'function') resetTable();
  if (typeof resetExtras === 'function') resetExtras();
  if (!spectator) persistSession(playerName() || byId('joinName').value.trim());
  history.replaceState(null, '', `/t/${roomId}`);
  byId('spectatorPill').classList.toggle('hidden', !spectator);
  closeModal('gameOverModal');
  showScreen('waitingRoom');
}

/** Really leave: tell the server (so no AI-held seat waits for us), forget the session. */
async function leaveTable({ confirmFirst } = {}) {
  if (confirmFirst && !amSpectator && lastState && lastState.phase !== 'waiting' && lastState.phase !== 'game_over') {
    const practice = lastState.isPractice;
    const sure = await askConfirm({
      title: t('Leave the table?'),
      body: practice
        ? t('This practice game ends when you leave.')
        : t('An AI player takes your seat so the others can keep playing.'),
      ok: t('Leave table'),
      cancel: t('Keep playing'),
      danger: true,
      icon: 'leave',
    });
    if (!sure) return;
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

// ═══════════════════════════════════════════════════════════ LOBBY
const tableSize = () => (lastState && lastState.players ? lastState.players.length : 4);
const myTeam = () => (mySeat === null ? 0 : mySeat % 2);

/** Where a seat sits around a table: you at the bottom, the rest clockwise. Returns
 * the angle in degrees (90 = bottom) and the seat's place counting from you. */
function seatAngle(seat, n = tableSize()) {
  const ref = mySeat !== null ? mySeat : 0;
  const r = (seat - ref + n) % n;
  return { r, deg: 90 + (r * 360) / n };
}

/** Percent position on an ellipse centred in a box. */
function onEllipse(deg, rx, ry, cx = 50, cy = 50) {
  const a = (deg * Math.PI) / 180;
  return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
}

function teamName(state, team) {
  const names = [team, team + 2].map((s) => {
    const p = state.players[s];
    if (s === mySeat) return 'You';
    return p ? p.name : 'Open seat';
  });
  if (names[1] === 'You') names.reverse();
  return `${names[0]} & ${names[1]}`;
}

const inviteURL = () => `${location.origin}/t/${myRoomId}`;

function renderWaitingRoom(state) {
  const host = state.hostSeat !== null ? state.players[state.hostSeat] : null;
  const iAmHost = state.hostSeat !== null && state.hostSeat === mySeat;
  const open = state.players.filter((p) => p === null).length;
  const game = GAME_NAMES[state.gameType];
  const solo = isSolo(state.gameType);
  const n = state.players.length;

  byId('tlTitle').textContent = iAmHost ? 'Your table' : `${host ? host.name : 'The'}'s table`;
  byId('tlMeta').textContent = `${game} · ${matchLengthText(state.gameType, { ...state, playerCount: n })}${state.isPractice ? ' · practice' : ''}`;
  byId('waitingCenterIcon').innerHTML = Art.gameMark(state.gameType);
  byId('displayRoomCode').textContent = myRoomId;
  byId('inviteLink').value = inviteURL();
  byId('btnWhatsApp').href = `https://wa.me/?text=${encodeURIComponent(`Join my ${game} table on CardArena: ${inviteURL()}`)}`;
  byId('btnShare').classList.toggle('hidden', !navigator.share);
  byId('inviteCard').classList.toggle('hidden', open === 0 && !iAmHost);

  const seatsHTML = state.players.map((p, seat) => {
    const { deg } = seatAngle(seat, n);
    const pos = onEllipse(deg, 42, 40);
    const mine = seat === mySeat;
    const style = `left:${pos.x}%;top:${pos.y}%`;
    if (!p) {
      const canSit = !amSpectator && mySeat !== null;
      return `<div class="lseat" style="${style}">
        <span class="lseat-empty">${Art.icon('plus')}</span>
        <span class="lseat-name muted">Open seat</span>
        <span class="lseat-actions">
          ${canSit ? `<button class="btn btn-quiet" type="button" data-sit="${seat}">Sit here</button>` : ''}
          ${iAmHost ? `<button class="btn btn-quiet" type="button" data-addbot="${seat}">${Art.icon('bot')}Add AI</button>` : ''}
        </span></div>`;
    }
    const tags = [
      mine ? '<span class="tag tag-you">You</span>' : '',
      seat === state.hostSeat ? '<span class="tag tag-host">Host</span>' : '',
      p.isBot ? `<span class="tag">${Art.icon('bot')}AI</span>` : '',
      !solo && mySeat !== null && seat === (mySeat + 2) % 4 ? '<span class="tag">Partner</span>' : '',
    ].join('');
    return `<div class="lseat${mine ? ' mine' : ''}" style="${style}">
      ${avatarHTML(p.avatar)}
      <span class="lseat-name">${escapeHTML(p.name)}</span>
      <span class="lseat-tags">${tags}</span>
      ${iAmHost && p.isBot ? `<span class="lseat-actions"><button class="btn btn-quiet" type="button" data-removebot="${seat}">Remove</button></span>` : ''}
    </div>`;
  }).join('');
  byId('lobbySeats').innerHTML = seatsHTML;

  const partner = mySeat !== null && !solo ? state.players[(mySeat + 2) % 4] : null;
  byId('teamNote').textContent = solo
    ? 'Every player for themselves.'
    : mySeat === null ? 'Partners sit opposite each other.'
      : partner ? `${partner.name} is your partner, opposite you.` : 'Whoever sits opposite you is your partner.';

  const fill = byId('btnFillBots');
  const start = byId('btnStartGame');
  fill.classList.toggle('hidden', !iAmHost || open === 0);
  start.classList.toggle('hidden', !iAmHost);
  start.disabled = open > 0;
  let status;
  if (amSpectator) status = 'You\'re watching. The game starts when the host is ready.';
  else if (iAmHost) status = open > 0 ? `${plural(open, 'seat')} open. Share the link, or fill the seats with AI players.` : 'Everyone\'s here.';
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

// ─── Friends at the table ──────────────────────────────────────────────────
function presenceText(p) {
  if (!p || !p.online) return 'Offline';
  const game = p.gameType ? GAME_NAMES[p.gameType] : '';
  switch (p.activity) {
    case 'lobby': return p.table === myRoomId ? 'At your table' : `Setting up ${game || 'a game'}`;
    case 'playing': return `Playing ${game}`.trim();
    case 'watching': return 'Watching a game';
    default: return 'Online';
  }
}

function canInviteFromHere() {
  return Boolean(myRoomId && !amSpectator && lastState && lastState.phase === 'waiting' && lastState.players.some((p) => p === null));
}

const recentlyInvited = new Map();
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

async function goToTable(code) {
  const busy = myRoomId && !amSpectator && lastState && !['waiting', 'game_over'].includes(lastState.phase);
  if (busy && !(await askConfirm({
    title: t('Join your friend?'),
    body: t('You\'ll leave this game, and an AI player takes your seat.'),
    ok: t('Join friend'),
    cancel: t('Keep playing'),
    icon: 'users',
  }))) return;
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
    list.innerHTML = '<li class="friend-empty">Add friends from your account menu, and they\'ll show up here to invite.</li>';
    return;
  }
  const order = { lobby: 0, idle: 1, watching: 2, playing: 3, offline: 4 };
  const friends = [...data.friends].sort((a, b) => (order[a.presence.activity] ?? 5) - (order[b.presence.activity] ?? 5) || a.name.localeCompare(b.name));
  const openSeats = lastState.players.filter((p) => p === null).length;
  for (const f of friends) {
    const li = document.createElement('li');
    li.className = 'friend-item';
    const justInvited = Date.now() - (recentlyInvited.get(f.code) || 0) < 20000;
    li.innerHTML = `${avatarHTML(Art.CHARACTERS[f.avatar] ? f.avatar : 'strategist', 'av-sm')}
      <div class="friend-body"><strong>${escapeHTML(f.name)}</strong>
      <span><i class="presence-dot ${f.presence.online ? 'online' : ''}" aria-hidden="true"></i>${escapeHTML(presenceText(f.presence))}</span></div>
      <div class="friend-actions"></div>`;
    const actions = li.querySelector('.friend-actions');
    if (f.presence.table === myRoomId) {
      actions.innerHTML = '<span class="friend-status">Here</span>';
    } else {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-quiet btn-sm';
      b.textContent = justInvited ? 'Invited' : 'Invite';
      b.disabled = !f.presence.online || justInvited || openSeats === 0;
      b.addEventListener('click', async () => {
        b.disabled = true;
        if (await inviteFriend(f.code, f.name)) b.textContent = 'Invited';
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
    if (currentScreen !== 'waitingRoom') {
      clearInterval(friendInviteTimer);
      friendInviteTimer = null;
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
    if (currentScreen !== 'waitingRoom') showScreen('waitingRoom');
    renderWaitingRoom(state);
    startFriendInvitePolling();
    const filledBefore = prev && prev.phase === 'waiting' ? prev.players.filter(Boolean).length : -1;
    if (filledBefore !== -1 && filledBefore !== state.players.filter(Boolean).length) refreshFriendInvites();
    return;
  }
  if (currentScreen !== 'table') showScreen('table');
  handleTransitions(prev, state);
  renderTable(state);
  if (typeof afterState === 'function') afterState(prev, state);
});

socket.on('gameOver', ({ winningTeam, winningSeats, scores }) => {
  if (typeof recordMatch === 'function') recordMatch(lastState, { winningTeam, winningSeats });
  renderGameOver(winningTeam, scores, winningSeats);
});
socket.on('rematchStarted', ({ by, swapped }) => {
  closeModal('gameOverModal');
  resetTable();
  showToast(`${by} started a new match${swapped ? ' with partners swapped' : ''}. Good luck!`, 3200);
});

// ═══════════════════════════════════════════════════════════ CONNECTION
let reconnecting = false;
socket.on('disconnect', () => {
  if (myRoomId) {
    reconnecting = true;
    byId('reconnectBar').classList.remove('hidden');
  }
});
socket.on('connect', () => {
  byId('reconnectBar').classList.add('hidden');
  if (!myRoomId) return;
  if (amSpectator) {
    socket.emit('watchRoom', { roomId: myRoomId }, () => {});
    return;
  }
  let savedName = '';
  try { savedName = sessionStorage.getItem('cg_name') || ''; } catch (_) { /* private mode */ }
  socket.emit('reconnectRoom', { roomId: myRoomId, playerName: savedName }, (res) => {
    if (!res || res.error) showToast('Couldn\'t rejoin. The game may have ended.', 4000);
    else if (reconnecting) showToast('Back in the game.');
    reconnecting = false;
  });
});

/** First load: /t/CODE goes to the table (rejoining if this tab was in it); a first
 * visit asks for a name; otherwise home. */
function route() {
  const match = location.pathname.match(/^\/t\/([A-Za-z0-9]{4,8})\/?$/);
  let savedRoom = null;
  let savedName = '';
  try {
    savedRoom = sessionStorage.getItem('cg_room');
    savedName = sessionStorage.getItem('cg_name') || '';
  } catch (_) { /* private mode */ }

  if (!match) {
    clearSession();
    renderHome();
    if (profileComplete()) showScreen('home');
    else openWelcome();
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

// ═══════════════════════════════════════════════════════════ START UP
byId('brand').querySelector('.brand-mark').innerHTML = BRAND_MARK;
byId('lbGames').innerHTML = GAME_ORDER.map((g, i) => `<button type="button" role="radio" data-lb-game="${g}" aria-checked="${i === 0}"${i === 0 ? ' class="selected"' : ''}>${GAMES[g].name}</button>`).join('');
fillIcons();
renderAvatarPicker(byId('avatarPicker'));
renderAvatarPicker(byId('joinAvatarPicker'));
{
  const p = loadProfile();
  byId('playerName').value = p.name;
  byId('joinName').value = p.name;
  selectAvatar(p.avatar);
}

// Exposed for account.js (signed-in profile and friends).
window.CardArena = {
  AVATARS: Art.CHARACTERS,
  avatarHTML,
  selectAvatar,
  setPlayerName,
  getAvatar: () => selectedAvatar,
  canInvite: () => canInviteFromHere(),
  inviteFriend: (code, name) => inviteFriend(code, name),
  goToTable: (code) => goToTable(code),
  presenceText: (p) => presenceText(p),
  currentTable: () => myRoomId,
  confirm: (opts) => askConfirm(opts),
};

document.addEventListener('DOMContentLoaded', () => {
  I18N.watch();
  applySettings();
  route();
});

// Language and tips (settings sheet)
for (const b of $$('[data-value]', byId('langPicker'))) {
  const on = b.dataset.value === I18N.lang;
  b.classList.toggle('selected', on);
  b.setAttribute('aria-checked', String(on));
}
byId('langPicker').addEventListener('click', (e) => {
  const b = e.target.closest('[data-value]');
  if (b && b.dataset.value !== I18N.lang) I18N.setLang(b.dataset.value);
});
byId('btnResetTips').addEventListener('click', () => {
  try { localStorage.setItem('cg_tips_seen', '[]'); } catch (_) { /* private mode */ }
  if (typeof tipsSeen !== 'undefined') tipsSeen.clear();
  showToast(I18N.lang === 'hi' ? 'सुझाव अगली बार फिर दिखेंगे।' : 'Tips will show again next time you play.');
});

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
