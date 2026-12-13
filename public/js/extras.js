'use strict';

// ═══════════════════════════════════════════════════════════════════════════
// Extras around the table: first-play tips and the tutorial coach, practice
// undo and "suggest a move", deal replays, and stats with achievements (kept on
// this device). Shares globals with client.js and table.js; client.js calls
// afterState() after every table update and recordMatch() at the end of a match.
// ═══════════════════════════════════════════════════════════════════════════

const L = (en, hi) => (I18N.lang === 'hi' && hi ? hi : en);

// ─────────────────────────────────────────────────────────── TIPS & COACH
const TIPS_KEY = 'cg_tips_seen';
let tipsSeen = new Set();
try { tipsSeen = new Set(JSON.parse(localStorage.getItem(TIPS_KEY) || '[]')); } catch (_) { /* fresh */ }
const saveTips = () => { try { localStorage.setItem(TIPS_KEY, JSON.stringify([...tipsSeen])); } catch (_) { /* private mode */ } };

/** Shown, in order, the first time you sit down to each game. */
const INTRO_TIPS = {
  judgement: [
    L('Bid how many of the 13 tricks your pair can take (6 to 13). The pair with the higher total calls trump.', 'बोली लगाएँ कि आपकी जोड़ी 13 में से कितने हाथ बनाएगी (6 से 13)। ज़्यादा जोड़ वाली जोड़ी ट्रंप चुनती है।'),
    L('Follow the suit that was led if you can. The highest trump wins; otherwise the highest card of the suit led.', 'हो सके तो वही रंग चलें। सबसे ऊँचा ट्रंप जीतता है; नहीं तो चले गए रंग का सबसे ऊँचा पत्ता।'),
    L('Your playable cards lift and glow orange. On a phone, tap once to lift a card and again to play it.', 'चल सकने वाले पत्ते उठे हुए और नारंगी चमकते हैं। फ़ोन पर एक बार टैप करके उठाएँ, दोबारा टैप करके चलें।'),
  ],
  dehla: [
    L('There is no trump at first: the first player who can\'t follow suit sets it with the suit they play.', 'शुरू में कोई ट्रंप नहीं: जो पहला खिलाड़ी रंग नहीं चल पाता, वह जो रंग डालता है वही ट्रंप बनता है।'),
    L('Capture three of the four 10s in the tricks your pair wins to take the round.', 'राउंड जीतने के लिए अपनी जोड़ी के जीते हाथों में चार में से तीन दहले पकड़ें।'),
  ],
  badam: [
    L('The 7 of Hearts starts. Each suit is built outward from its 7, one card at a time.', 'पान की सत्ती से शुरुआत। हर रंग अपनी सत्ती से एक-एक पत्ता आगे-पीछे बढ़ता है।'),
    L('Only the ends of each row matter: the big, gold-ringed cards. The orange slots next to them are where your cards fit.', 'हर पंक्ति के सिर्फ़ सिरे मायने रखते हैं: बड़े, सुनहरे घेरे वाले पत्ते। उनके पास के नारंगी खाने में आपके पत्ते लगते हैं।'),
    L('If nothing fits you pass. Cards left in your hand when someone goes out count against you.', 'कुछ न बैठे तो पास। किसी के पत्ते ख़त्म होने पर आपके बचे पत्ते आपके ख़िलाफ़ गिने जाते हैं।'),
  ],
  teendopaanch: [
    L('Everyone has a target: 5, 3 or 2 tricks, shown as the ring of segments round each player. Gold segments are tricks won.', 'सबका एक लक्ष्य है: 5, 3 या 2 हाथ, जो हर खिलाड़ी के चारों ओर खंडों के घेरे में दिखता है। सुनहरे खंड जीते हुए हाथ हैं।'),
    L('Beat your target and next deal you draw cards blind from whoever fell short, then give back any card you like.', 'लक्ष्य पार करें तो अगली बाज़ी में पीछे रहे खिलाड़ी से बिना देखे पत्ते खींचें, फिर अपनी पसंद का कोई भी पत्ता लौटाएँ।'),
  ],
  cabo: [
    L('Each turn: pick cards to discard (one card, a set, or a run of 3+ in a suit), then draw from the deck or the last discard.', 'हर बारी: फेंकने के पत्ते चुनें (एक पत्ता, सेट, या एक रंग में 3+ का रन), फिर गड्डी या पिछले फेंके पत्तों से उठाएँ।'),
    L('Jokers are worth 0 but only go out on their own. Call Cabo when your hand is 9 or less and you think it\'s the lowest.', 'जोकर 0 के हैं पर सिर्फ़ अकेले फेंके जाते हैं। हाथ 9 या कम हो और लगे कि सबसे कम है, तब काबो बोलें।'),
  ],
  spades: [
    L('Spades are always trump. Bid the tricks you expect to take; your bid adds to your partner\'s.', 'हुकुम हमेशा ट्रंप है। जितने हाथ बनाने की उम्मीद है, उतनी बोली लगाएँ; आपकी बोली साथी की बोली में जुड़ती है।'),
    L('Overtricks are bags: ten of them cost 100 points, so aim to make your bid, not beat it by a lot.', 'ज़्यादा हाथ बैग हैं: दस बैग पर 100 अंक कटते हैं, इसलिए बोली पूरी करें, बहुत ज़्यादा नहीं।'),
  ],
  hearts: [
    L('Avoid hearts (1 point each) and the Queen of Spades (13). Lowest score wins.', 'पान (हर एक 1 अंक) और हुकुम की बेगम (13) से बचें। सबसे कम अंक जीतता है।'),
    L('Before each hand, pick three cards to pass. High spades and high hearts are good to pass.', 'हर हाथ से पहले देने के लिए तीन पत्ते चुनें। ऊँचे हुकुम और ऊँचे पान देना अच्छा रहता है।'),
  ],
  bridge: [
    L('Bid in two taps: first a level (tricks over six), then a suit or no trump. Pass when you have said enough.', 'दो टैप में बोली: पहले स्तर (छह से ऊपर के हाथ), फिर रंग या नो-ट्रंप। जब काफ़ी कह दिया हो, पास करें।'),
    L('If you declare, your partner\'s cards go face up as the dummy, and you play them too.', 'अगर आप डिक्लेयरर हैं, तो साथी के पत्ते डमी बनकर खुल जाते हैं और उन्हें भी आप ही चलते हैं।'),
  ],
};
const PRACTICE_TIP = L('Practice table: use Undo to take back a move, and Suggest to see what an AI player would do.', 'अभ्यास टेबल: चाल वापस लेने के लिए "वापस लें", और AI क्या करता, यह देखने के लिए "सुझाव" दबाएँ।');

/** Shown once, the first time a situation comes up. */
const MOMENT_TIPS = [
  { id: 'tdp-pull', game: 'teendopaanch', when: (s) => s.phase === 'pulling' && isMyAction(s) && s.pull && s.pull.step === 'take', text: L('Your pull: tap any face-down card to draw it. Then pick one of your cards to give back.', 'आपकी खिंचाई: कोई भी उल्टा पत्ता टैप करके खींचें। फिर लौटाने के लिए अपना एक पत्ता चुनें।') },
  { id: 'tdp-trump', game: 'teendopaanch', when: (s) => s.phase === 'trump_selection' && isMyAction(s), text: L('You need 5 tricks, so you call trump. Pick the suit you hold most, especially with high cards.', 'आपको 5 हाथ चाहिए, इसलिए ट्रंप आप चुनेंगे। वह रंग चुनें जिसके पत्ते सबसे ज़्यादा और ऊँचे हों।') },
  { id: 'cabo-call', game: 'cabo', when: (s) => s.phase === 'playing' && isMyAction(s) && s.canCabo, text: L('Your hand is low enough to call Cabo. Call only if you think everyone else holds more.', 'आपका हाथ काबो बोलने लायक़ कम है। तभी बोलें जब लगे कि बाक़ी सबके पास ज़्यादा है।') },
  { id: 'badam-pass', game: 'badam', when: (s) => s.phase === 'playing' && isMyAction(s) && s.canPass, text: L('Nothing fits, so you pass. (Settings can pass for you automatically.)', 'कुछ नहीं बैठता, इसलिए पास। (सेटिंग्स में अपने-आप पास चालू कर सकते हैं।)') },
  { id: 'bridge-dummy', game: 'bridge', when: (s) => s.phase === 'playing' && s.declarerSeat === mySeat && s.dummySeat !== null && s.dummySeat !== undefined, text: L('You are the declarer: the dummy\'s cards are face up near its seat. Tap them when it\'s the dummy\'s turn.', 'आप डिक्लेयरर हैं: डमी के पत्ते उसकी सीट के पास खुले हैं। डमी की बारी पर उन्हें टैप करें।') },
  { id: 'hearts-pass', game: 'hearts', when: (s) => s.phase === 'passing' && isMyAction(s) && !passSent, text: L('Tap three cards in your hand, then press Pass. The Queen of Spades and high hearts are good to get rid of.', 'अपने हाथ के तीन पत्ते टैप करें, फिर "ये तीन दें" दबाएँ। हुकुम की बेगम और ऊँचे पान देना अच्छा है।') },
];

let coachQueue = [];
let coachGame = null;

function tutorialRoom() {
  try { return sessionStorage.getItem('cg_tutorial'); } catch (_) { return null; }
}
const inTutorial = () => Boolean(myRoomId) && tutorialRoom() === myRoomId;

function showCoach() {
  const el = byId('coach');
  const tip = coachQueue[0];
  if (!tip) {
    el.classList.add('hidden');
    return;
  }
  const total = tip.total || 1;
  el.innerHTML = `
    <div class="coach-head">${Art.icon('sparkle')}<span>${inTutorial() ? t('Tutorial') : t('Tip')}${total > 1 ? ` · ${tip.n} / ${total}` : ''}</span></div>
    <p>${tip.text}</p>
    <div class="coach-actions">
      ${coachQueue.length > 1 ? `<button type="button" class="btn btn-quiet btn-sm" data-coach="skip">${t('Skip tips')}</button>` : ''}
      <button type="button" class="btn btn-primary btn-sm" data-coach="next">${coachQueue.length > 1 ? t('Next') : t('Got it')}</button>
    </div>`;
  el.classList.remove('hidden');
}

byId('coach').addEventListener('click', (e) => {
  const b = e.target.closest('[data-coach]');
  if (!b) return;
  if (b.dataset.coach === 'skip') coachQueue = [];
  else coachQueue.shift();
  showCoach();
});

function queueTips(state) {
  if (mySeat === null || amSpectator) return;
  const g = state.gameType;
  const tutorial = inTutorial();
  // Intro tips: once per game (always in a tutorial).
  if (coachGame !== `${myRoomId}|${g}`) {
    coachGame = `${myRoomId}|${g}`;
    const intro = `intro-${g}`;
    if (tutorial || !tipsSeen.has(intro)) {
      const list = [...(INTRO_TIPS[g] || [])];
      if (state.isPractice && (tutorial || !tipsSeen.has('practice'))) {
        list.push(PRACTICE_TIP);
        tipsSeen.add('practice');
      }
      coachQueue = list.map((text, i) => ({ text, n: i + 1, total: list.length }));
      tipsSeen.add(intro);
      saveTips();
      showCoach();
      return;
    }
  }
  for (const m of MOMENT_TIPS) {
    if (m.game !== g || (tipsSeen.has(m.id) && !tutorial) || coachQueue.some((q) => q.id === m.id)) continue;
    if (!m.when(state)) continue;
    if (tutorial && tipsSeen.has(`${m.id}@${myRoomId}`)) continue;
    tipsSeen.add(m.id);
    tipsSeen.add(`${m.id}@${myRoomId}`);
    saveTips();
    coachQueue.push({ id: m.id, text: m.text });
    showCoach();
  }
}

// ─────────────────────────────────────────────────────────── PRACTICE TOOLS
let suggestKey = null;

function renderPracticeTools(state) {
  const bar = byId('ptools');
  const show = state.isPractice && mySeat !== null && !amSpectator && !['waiting', 'game_over'].includes(state.phase);
  bar.classList.toggle('hidden', !show);
  if (!show) return;
  byId('btnUndo').disabled = !state.canUndo;
  byId('btnSuggest').disabled = !(isMyAction(state) && !(state.phase === 'passing' && passSent));
}

byId('btnUndo').addEventListener('click', () => {
  socket.emit('undo', {}, (res) => {
    if (!res || res.error) return showToast(t((res && res.error) || 'Nothing to undo'));
    passSelection = [];
    passSent = false;
    caboSelection = [];
    pullPick = null;
    liftedCardId = null;
    bridgeLevel = null;
    replayUndo();
    showToast(t('Move taken back'), 1600);
    if (lastState) renderTable(lastState, { force: true });
  });
});

byId('btnSuggest').addEventListener('click', () => askSuggestion());

function askSuggestion(quiet = false) {
  const state = lastState;
  if (!state || !isMyAction(state)) return;
  socket.emit('suggestMove', {}, (res) => {
    if (!res || res.error || !res.suggestion) {
      if (!quiet) showToast((res && res.error) || 'No suggestion right now');
      return;
    }
    if (lastState !== state) return; // the table moved on
    const label = showSuggestion(state, res.suggestion);
    if (label) {
      if (inTutorial()) setCoachLine(`${t('Coach')}: ${label}`);
      else showToast(t('Suggested: {move}', { move: label }), 3200);
    }
  });
}

/** Highlights what the AI would do; returns a short description of it. */
function showSuggestion(state, sg) {
  const mark = (sel, root = document) => {
    const el = root.querySelector(sel);
    if (el) el.classList.add('suggested');
    return el;
  };
  const cardLabel = (id) => cardName(cardFromId(id));
  const markCard = (id) => {
    mark(`[data-id="${id}"]`, byId('hand')) || mark(`[data-play="${id}"]`, byId('feltCenter')) || mark(`[data-dummy="${id}"]`, byId('stage'));
    mark(`[data-play="${id}"]`, byId('feltCenter'));
    return t('play the {card}', { card: cardLabel(id) });
  };
  if (sg.cardId) return markCard(sg.cardId);
  if (sg.pass) {
    passSelection = [...sg.pass];
    renderHand(state);
    renderPanel(state);
    return `pass ${sg.pass.map(cardLabel).join(', ')}`;
  }
  if (sg.suit) {
    mark(`[data-suit="${sg.suit}"]`, byId('panel'));
    return t('call {suit} trump', { suit: t(SUIT_NAMES[sg.suit]) });
  }
  if (sg.bid !== undefined && sg.bid !== null) {
    if (state.gameType === 'bridge') {
      if (/^[1-7]/.test(sg.bid)) {
        bridgeLevel = Number(sg.bid[0]);
        renderPanel(state);
        mark(`[data-level="${bridgeLevel}"]`, byId('panel'));
      }
      mark(`[data-call="${sg.bid}"]`, byId('panel'));
      return sg.bid === 'P' ? 'Pass' : sg.bid === 'X' ? 'Double' : sg.bid === 'XX' ? 'Redouble' : t('bid {bid}', { bid: sg.bid.replace('N', 'NT') });
    }
    mark(`[data-bid="${sg.bid}"]`, byId('panel'));
    return t('bid {bid}', { bid: bidText(state, sg.bid) });
  }
  const a = sg.action;
  if (!a) return '';
  switch (a.type) {
    case 'play': return markCard(a.cardId);
    case 'pass': mark('[data-act="pass"]', byId('panel')); return t('Pass');
    case 'cabo': mark('[data-act="cabo"]', byId('panel')); return L('call Cabo', 'काबो बोलें');
    case 'trump': mark(`[data-suit="${a.suit}"]`, byId('panel')); return t('call {suit} trump', { suit: t(SUIT_NAMES[a.suit]) });
    case 'pull': mark(`[data-pull-index="${a.index}"]`, byId('panel')); return L('draw any card: it\'s blind luck', 'कोई भी पत्ता खींचें: यह क़िस्मत है');
    case 'give':
      pullPick = a.cardId;
      renderHand(state);
      renderPanel(state);
      markCard(a.cardId);
      return L(`give the ${cardLabel(a.cardId)}`, `${cardLabel(a.cardId)} दें`);
    case 'discard': {
      caboSelection = [...a.cardIds];
      renderHand(state);
      renderCenter(state);
      renderPanel(state);
      for (const id of a.cardIds) mark(`[data-id="${id}"]`, byId('hand'));
      mark(`[data-take="${a.take}"]`, byId('feltCenter'));
      return `discard ${a.cardIds.map(cardLabel).join(', ')}, then ${a.take === 'deck' ? 'draw from the deck' : `take the ${cardLabel(a.take)}`}`;
    }
    default: return '';
  }
}

// Tutorial: the coach line above the dock, with a suggestion on every turn.
function setCoachLine(html) {
  const el = byId('coachLine');
  el.innerHTML = `<span class="cl-text">${Art.icon('sparkle')}<span>${html}</span></span><button type="button" class="link" data-end-tutorial>${t('End tutorial')}</button>`;
  el.classList.remove('hidden');
}
byId('coachLine').addEventListener('click', (e) => {
  if (!e.target.closest('[data-end-tutorial]')) return;
  try { sessionStorage.removeItem('cg_tutorial'); } catch (_) { /* private mode */ }
  byId('coachLine').classList.add('hidden');
  coachQueue = [];
  showCoach();
});

function tutorialTurn(state) {
  if (!inTutorial()) {
    byId('coachLine').classList.add('hidden');
    return;
  }
  if (!isMyAction(state) || (state.phase === 'passing' && passSent)) {
    if (byId('coachLine').classList.contains('hidden')) setCoachLine(L('Watch the other players. Your turn is next soon.', 'बाक़ी खिलाड़ियों को देखें। आपकी बारी जल्द आएगी।'));
    return;
  }
  const key = `${state.roundNumber}|${state.phase}|${state.currentSeat}|${(state.currentTrick || []).length}|${state.moveCount ?? ''}|${(state.history || []).length}|${(state.auction || []).length}|${state.pull ? state.pull.step : ''}|${JSON.stringify(state.discard || null)}`;
  if (suggestKey === key) return;
  suggestKey = key;
  setTimeout(() => askSuggestion(true), 700);
}

// ─────────────────────────────────────────────────────────── REPLAYS
// Each deal is recorded as it happens (the server only keeps the last few tricks).
let rec = null;
let lastReplay = null;

function newRecording(state) {
  return {
    key: `${myRoomId}|${state.roundNumber}`,
    gameType: state.gameType,
    roundNumber: state.roundNumber,
    players: state.players.map((p) => (p ? { name: p.name, avatar: p.avatar } : null)),
    me: mySeat,
    n: state.players.length,
    hand: [],
    trump: null,
    events: [],
    done: false,
    title: '',
  };
}

function recordState(prev, next) {
  if (!next || next.phase === 'waiting') return;
  const key = `${myRoomId}|${next.roundNumber}`;
  if (!rec || rec.key !== key) {
    if (rec && rec.events.length) lastReplay = rec;
    rec = newRecording(next);
    prev = null;
  }
  const seat = mySeat === null ? 0 : mySeat;
  const hand = (next.hands[seat] || []).filter((c) => !c.hidden);
  if (next.phase === 'playing' && !rec.events.length && hand.length >= rec.hand.length) rec.hand = hand.map((c) => ({ ...c }));
  if (next.trumpSuit) rec.trump = next.trumpSuit;
  if (next.contract) rec.contract = next.contract;
  const g = next.gameType;
  if (g === 'badam') {
    const before = prev ? prev.moveCount ?? (prev.history || []).length : 0;
    const now = next.moveCount ?? (next.history || []).length;
    if (now > before) for (const m of (next.history || []).slice(-(now - before))) rec.events.push({ kind: 'move', seat: m.seat, type: m.type, card: m.card });
  } else if (g === 'cabo') {
    const m = next.lastMove;
    if (m && m.type === 'discard' && (!prev || JSON.stringify(prev.lastMove) !== JSON.stringify(m))) rec.events.push({ kind: 'cabo', seat: m.seat, discarded: m.discarded, took: m.took, drew: m.drew || null });
  } else {
    const done = next.phase === 'trick_pause' && (!prev || prev.phase !== 'trick_pause');
    if (done && (next.currentTrick || []).length) rec.events.push({ kind: 'trick', cards: next.currentTrick.map((x) => ({ seat: x.seat, card: x.card })), winner: next.lastTrickWinner });
    else if (prev && prev.phase === 'playing' && ['round_end', 'game_over'].includes(next.phase)) {
      const last = (next.trickHistory || [])[(next.trickHistory || []).length - 1];
      const recorded = rec.events.filter((e) => e.kind === 'trick').pop();
      const same = recorded && last && JSON.stringify(recorded.cards.map((x) => x.card)) === JSON.stringify(last.trick.map((x) => x.card));
      if (last && !same) rec.events.push({ kind: 'trick', cards: last.trick.map((x) => ({ seat: x.seat, card: x.card })), winner: last.winner });
    }
    if (g === 'teendopaanch' && prev) {
      for (const p of (next.pullLog || []).slice((prev.pullLog || []).length)) rec.events.push({ kind: 'pull', seat: p.from, to: p.to, took: p.took || null, gave: p.gave || null });
    }
  }
  if (['round_end', 'game_over'].includes(next.phase) && !rec.done) {
    rec.done = true;
    try { rec.title = roundEndContent(next).title; } catch (_) { rec.title = ''; }
    lastReplay = rec;
  }
}

/** Undo puts the table back to just before your last move: forget it and what followed. */
function replayUndo() {
  if (!rec || mySeat === null) return;
  for (let i = rec.events.length - 1; i >= 0; i--) {
    const e = rec.events[i];
    const mine = e.kind === 'trick' ? e.cards.some((x) => x.seat === mySeat) : e.seat === mySeat;
    if (mine) {
      rec.events.length = i;
      return;
    }
  }
}

// Frames: what the felt shows after each step.
function replayFrames(r) {
  const frames = [{ caption: t('Start of the deal'), cards: [], played: new Set(), layout: {}, center: null }];
  const name = (s) => (s === r.me ? t('You') : (r.players[s] ? r.players[s].name : `Player ${s + 1}`));
  const played = new Set();
  const layout = {};
  let trickNo = 0;
  for (const e of r.events) {
    if (e.kind === 'trick') {
      trickNo++;
      for (let i = 1; i <= e.cards.length; i++) {
        const c = e.cards[i - 1];
        played.add(cid(c.card));
        frames.push({ caption: `${L('Trick', 'हाथ')} ${trickNo} · ${escapeHTML(name(c.seat))}: ${cardText(c.card)}`, cards: e.cards.slice(0, i), played: new Set(played), active: c.seat });
      }
      frames.push({ caption: `${L('Trick', 'हाथ')} ${trickNo} · ${escapeHTML(t('{name} takes the trick', { name: name(e.winner) }))}`, cards: e.cards, winner: e.winner, played: new Set(played), active: e.winner });
    } else if (e.kind === 'move') {
      if (e.type === 'play') {
        played.add(cid(e.card));
        const v = BADAM_ORD[e.card.rank];
        const row = layout[e.card.suit];
        layout[e.card.suit] = row ? { lo: Math.min(row.lo, v), hi: Math.max(row.hi, v) } : { lo: v, hi: v };
      }
      frames.push({ caption: `${escapeHTML(name(e.seat))}: ${e.type === 'play' ? cardText(e.card) : t('Pass')}`, layout: JSON.parse(JSON.stringify(layout)), played: new Set(played), active: e.seat, last: e.type === 'play' ? cid(e.card) : null });
    } else if (e.kind === 'cabo') {
      const took = e.took === 'deck' ? (e.drew ? `drew ${cardText(e.drew)}` : 'drew from the deck') : `took ${cardText(e.took)}`;
      frames.push({ caption: `${escapeHTML(name(e.seat))}: ${e.discarded.map(cardText).join(' ')}, ${took}`, center: e.discarded, played: new Set(played), active: e.seat });
    } else if (e.kind === 'pull') {
      const known = e.gave ? ` (${cardText(e.took)} ⇄ ${cardText(e.gave)})` : '';
      frames.push({ caption: `${escapeHTML(name(e.seat))} → ${escapeHTML(name(e.to))}: ${L('pull', 'खिंचाई')}${known}`, cards: [], played: new Set(played), active: e.seat });
    }
  }
  if (r.title) frames.push({ ...frames[frames.length - 1], caption: `<b>${escapeHTML(r.title)}</b>`, end: true });
  return frames;
}

let replayState = null;

function openReplay(r) {
  if (!r || !r.events.length) return showToast(L('Nothing to replay yet.', 'अभी दोबारा देखने को कुछ नहीं।'));
  replayState = { r, frames: replayFrames(r), i: 0, timer: null };
  byId('replayTitle').textContent = `${t('Replay')} · ${GAME_NAMES[r.gameType]} · ${t(roundWord(r.gameType))} ${r.roundNumber}`;
  const scrub = byId('replayScrub');
  scrub.max = String(replayState.frames.length - 1);
  scrub.value = '0';
  drawReplay();
  openModal('replayModal');
}

function drawReplay() {
  const { r, frames, i } = replayState;
  const f = frames[i];
  const felt = byId('replayFelt');
  const pos = (s, rx, ry) => {
    const ref = r.me === null ? 0 : r.me;
    const k = (s - ref + r.n) % r.n;
    return onEllipse(90 + (k * 360) / r.n, rx, ry, 50, 50);
  };
  const seats = r.players.map((p, s) => {
    const at = pos(s, 43, 38);
    return `<div class="rp-seat${f.active === s ? ' active' : ''}${f.winner === s ? ' win' : ''}" style="left:${at.x}%;top:${at.y}%">${avatarHTML(p ? p.avatar : 'strategist', 'av-sm')}<span>${escapeHTML(s === r.me ? t('You') : (p ? p.name : ''))}</span></div>`;
  }).join('');
  let center = '';
  if (r.gameType === 'badam') {
    center = `<div class="rp-lanes">${SUITS_ORDER.map((suit) => {
      const row = (f.layout || {})[suit];
      if (!row) return `<div class="rp-lane"><span class="lane-suit">${suitHTML(suit)}</span><span class="muted small">–</span></div>`;
      const cards = [];
      for (let v = row.lo; v <= row.hi; v++) {
        const id = `${BADAM_RANK[v]}_${suit}`;
        cards.push(`<span class="${v === row.lo || v === row.hi ? 'end' : 'mid'}${f.last === id ? ' last' : ''}">${miniCardHTML(cardFromId(id))}</span>`);
      }
      return `<div class="rp-lane"><span class="lane-suit">${suitHTML(suit)}</span><span class="rp-run">${cards.join('')}</span></div>`;
    }).join('')}</div>`;
  } else if (f.center) {
    center = `<div class="rp-discard">${f.center.map((c) => miniCardHTML(c)).join('')}</div>`;
  } else {
    center = (f.cards || []).map((x) => {
      const at = pos(x.seat, 20, 22);
      return `<span class="rp-card${f.winner === x.seat ? ' win' : ''}" style="left:${at.x}%;top:${at.y}%">${miniCardHTML(x.card)}</span>`;
    }).join('');
  }
  const trump = r.trump ? `<span class="rp-trump">${suitHTML(r.trump)} ${L('trump', 'ट्रंप')}</span>` : '';
  felt.innerHTML = `${trump}${seats}${center}`;
  byId('replayCaption').innerHTML = f.caption;
  byId('replayStep').textContent = `${i} / ${frames.length - 1}`;
  byId('replayScrub').value = String(i);
  const hand = r.hand.length ? r.hand : [];
  byId('replayHand').innerHTML = hand.length
    ? `<span class="field-label">${t('Your hand')}</span><div class="rp-hand">${sortHand(hand, r.trump).map((c) => `<span class="${f.played.has(cid(c)) ? 'gone' : ''}">${miniCardHTML(c)}</span>`).join('')}</div>`
    : '';
  byId('replayPlay').innerHTML = Art.icon(replayState.timer ? 'pause' : 'play');
  byId('replayPlay').setAttribute('aria-label', replayState.timer ? t('Pause') : t('Play'));
}

function replayGo(i) {
  if (!replayState) return;
  replayState.i = Math.max(0, Math.min(replayState.frames.length - 1, i));
  drawReplay();
}

function replayToggle() {
  if (!replayState) return;
  if (replayState.timer) {
    clearInterval(replayState.timer);
    replayState.timer = null;
  } else {
    if (replayState.i >= replayState.frames.length - 1) replayState.i = 0;
    replayState.timer = setInterval(() => {
      if (replayState.i >= replayState.frames.length - 1) return replayToggle();
      replayGo(replayState.i + 1);
      playSfx('cardOther');
    }, 850);
  }
  drawReplay();
}

byId('replayModal').addEventListener('click', (e) => {
  const b = e.target.closest('[data-rp]');
  if (!b || !replayState) return;
  const k = b.dataset.rp;
  if (k === 'first') replayGo(0);
  if (k === 'prev') replayGo(replayState.i - 1);
  if (k === 'next') replayGo(replayState.i + 1);
  if (k === 'last') replayGo(replayState.frames.length - 1);
  if (k === 'play') return replayToggle();
});
byId('replayScrub').addEventListener('input', (e) => replayGo(Number(e.target.value)));
byId('replayModal').addEventListener('keydown', (e) => {
  if (!replayState) return;
  if (e.key === 'ArrowRight') replayGo(replayState.i + 1);
  if (e.key === 'ArrowLeft') replayGo(replayState.i - 1);
});
new MutationObserver(() => {
  if (byId('replayModal').classList.contains('hidden') && replayState && replayState.timer) {
    clearInterval(replayState.timer);
    replayState.timer = null;
  }
}).observe(byId('replayModal'), { attributes: true, attributeFilter: ['class'] });

byId('btnReplay').addEventListener('click', () => openReplay(rec && rec.done ? rec : lastReplay));
byId('btnReplayLast').addEventListener('click', () => openReplay(rec && rec.events.length ? rec : lastReplay));

// ─────────────────────────────────────────────────────────── STATS & ACHIEVEMENTS
const STATS_KEY = 'cg_stats';
function loadStats() {
  try {
    const s = JSON.parse(localStorage.getItem(STATS_KEY) || 'null');
    if (s && s.games) return { streak: 0, bestStreak: 0, history: [], achievements: {}, ...s };
  } catch (_) { /* fresh */ }
  return { games: {}, streak: 0, bestStreak: 0, history: [], achievements: {} };
}
let stats = loadStats();
const saveStats = () => { try { localStorage.setItem(STATS_KEY, JSON.stringify(stats)); } catch (_) { /* private mode */ } };

const ACHIEVEMENTS = [
  { id: 'first_win', icon: 'trophy', name: L('First win', 'पहली जीत'), desc: L('Win a match', 'एक मैच जीतें') },
  { id: 'streak_3', icon: 'sparkle', name: L('Hat-trick', 'हैट्रिक'), desc: L('Win three matches in a row', 'लगातार तीन मैच जीतें') },
  { id: 'wins_10', icon: 'crown', name: L('Regular', 'नियमित'), desc: L('Win 10 matches', '10 मैच जीतें') },
  { id: 'matches_25', icon: 'clock', name: L('Marathon', 'मैराथन'), desc: L('Finish 25 matches', '25 मैच पूरे करें') },
  { id: 'explorer', icon: 'cards', name: L('Explorer', 'खोजी'), desc: L('Finish a match of all eight games', 'आठों खेलों का एक-एक मैच पूरा करें') },
  { id: 'all_rounder', icon: 'deck', name: L('All-rounder', 'ऑलराउंडर'), desc: L('Win in four different games', 'चार अलग खेलों में जीतें') },
  { id: 'friends', icon: 'users', name: L('Taash night', 'ताश की रात'), desc: L('Finish a match with friends at the table', 'दोस्तों के साथ एक मैच पूरा करें') },
  { id: 'moon', icon: 'sparkle', name: L('Shoot the moon', 'चाँद पर निशाना'), desc: L('Take every heart and the Q♠ in Hearts', 'हार्ट्स में सारे पान और हुकुम की बेगम ले लें') },
  { id: 'nil', icon: 'check', name: L('Nothing doing', 'शून्य का कमाल'), desc: L('Make a Nil bid in Spades', 'स्पेड्स में निल की बोली पूरी करें') },
  { id: 'slam', icon: 'crown', name: L('Slam!', 'स्लैम!'), desc: L('Make a six- or seven-level contract in Bridge', 'ब्रिज में छह या सात स्तर का कॉन्ट्रैक्ट पूरा करें') },
  { id: 'four_tens', icon: 'trophy', name: L('All four tens', 'चारों दहले'), desc: L('Capture all four 10s in Dehla Pakad', 'दहला पकड़ में चारों दहले पकड़ें') },
  { id: 'badam_out', icon: 'play', name: L('First out', 'सबसे पहले'), desc: L('Go out first in Badam Satti', 'बदाम सत्ती में सबसे पहले पत्ते ख़त्म करें') },
  { id: 'cabo_call', icon: 'check', name: L('Bold call', 'साहसी बोली'), desc: L('Win a deal by calling Cabo', 'काबो बोलकर बाज़ी जीतें') },
  { id: 'tdp_over', icon: 'plus', name: L('Overachiever', 'लक्ष्य से आगे'), desc: L('Beat your Teen Do Paanch target by 2 or more', 'तीन दो पाँच में लक्ष्य से 2 या ज़्यादा हाथ आगे रहें') },
];

function unlock(id) {
  if (stats.achievements[id]) return;
  const a = ACHIEVEMENTS.find((x) => x.id === id);
  if (!a) return;
  stats.achievements[id] = Date.now();
  saveStats();
  const el = byId('achvToast');
  el.innerHTML = `<span class="achv-icon">${Art.icon(a.icon)}</span><span><small>${t('Achievement unlocked')}</small><strong>${a.name}</strong><span>${a.desc}</span></span>`;
  el.classList.remove('hidden', 'out');
  playSfx('roundOver');
  clearTimeout(el._t);
  el._t = setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.classList.add('hidden'), 300);
  }, 4200);
}

let lastRoundCounted = null;
function checkRoundAchievements(state) {
  if (mySeat === null || amSpectator) return;
  const key = `${myRoomId}|${state.roundNumber}`;
  if (lastRoundCounted === key) return;
  lastRoundCounted = key;
  const s = state.lastRoundSummary || {};
  const us = myTeam();
  switch (state.gameType) {
    case 'hearts': if (s.shooter === mySeat) unlock('moon'); break;
    case 'cabo': if (s.caller === mySeat && s.success) unlock('cabo_call'); break;
    case 'badam': if (s.winner === mySeat) unlock('badam_out'); break;
    case 'teendopaanch': if ((s.diffs || [])[mySeat] >= 2) unlock('tdp_over'); break;
    case 'spades': {
      const team = (s.teams || [])[us];
      if (team && (team.nils || []).some((x) => x.seat === mySeat && x.made)) unlock('nil');
      break;
    }
    case 'bridge': if (s.contract && s.contract.level >= 6 && s.declarerTricks >= s.need && s.contract.declarer % 2 === us) unlock('slam'); break;
    case 'dehla': if (((s.teamTensCaptured || state.teamTensCaptured || [])[us]) === 4) unlock('four_tens'); break;
    default: break;
  }
}

/** Called by client.js when a match ends. */
function recordMatch(state, { winningTeam, winningSeats }) {
  if (!state || mySeat === null || amSpectator) return;
  const key = `${myRoomId}|${state.roundNumber}|${JSON.stringify(state.scores || state.roundWins || state.teamScore)}`;
  try {
    if (sessionStorage.getItem('cg_last_match') === key) return;
    sessionStorage.setItem('cg_last_match', key);
  } catch (_) { /* private mode */ }
  const solo = isSolo(state.gameType);
  const won = solo ? (winningSeats || []).includes(mySeat) : winningTeam === myTeam();
  const g = (stats.games[state.gameType] = stats.games[state.gameType] || { played: 0, won: 0 });
  g.played++;
  if (won) g.won++;
  stats.streak = won ? stats.streak + 1 : 0;
  stats.bestStreak = Math.max(stats.bestStreak, stats.streak);
  const humans = state.players.filter((p) => p && !p.isBot).length;
  stats.history.unshift({ g: state.gameType, won, at: Date.now(), practice: Boolean(state.isPractice), humans });
  stats.history.length = Math.min(stats.history.length, 30);
  saveStats();
  const total = Object.values(stats.games).reduce((a, x) => a + x.played, 0);
  const wins = Object.values(stats.games).reduce((a, x) => a + x.won, 0);
  if (won) unlock('first_win');
  if (stats.streak >= 3) unlock('streak_3');
  if (wins >= 10) unlock('wins_10');
  if (total >= 25) unlock('matches_25');
  if (GAME_ORDER.every((x) => stats.games[x] && stats.games[x].played)) unlock('explorer');
  if (GAME_ORDER.filter((x) => stats.games[x] && stats.games[x].won).length >= 4) unlock('all_rounder');
  if (humans > 1) unlock('friends');
}

function renderStats() {
  const games = stats.games;
  const total = Object.values(games).reduce((a, x) => a + x.played, 0);
  const wins = Object.values(games).reduce((a, x) => a + x.won, 0);
  const rate = total ? Math.round((wins / total) * 100) : 0;
  const tile = (label, value, sub = '') => `<div class="stat-tile"><span class="st-label">${label}</span><strong>${value}</strong>${sub ? `<span class="st-sub">${sub}</span>` : ''}</div>`;
  byId('statTiles').innerHTML = tile(t('Matches'), total) + tile(t('Wins'), wins) + tile(t('Win rate'), total ? `${rate}%` : '–') + tile(t('Best streak'), stats.bestStreak, stats.streak > 1 ? L(`${stats.streak} in a row now`, `अभी लगातार ${stats.streak}`) : '');
  byId('statGames').innerHTML = GAME_ORDER.map((g) => {
    const s = games[g] || { played: 0, won: 0 };
    const pct = s.played ? Math.round((s.won / s.played) * 100) : 0;
    return `<div class="sg-row${s.played ? '' : ' none'}">${Art.gameMark(g)}<span class="sg-name">${GAME_NAMES[g]}</span>
      <span class="sg-meter" role="img" aria-label="${GAME_NAMES[g]}: ${s.won} of ${s.played} won"><span style="width:${pct}%"></span></span>
      <span class="sg-num">${s.played ? `<b>${pct}%</b> · ${s.won}/${s.played}` : '–'}</span></div>`;
  }).join('');
  const got = ACHIEVEMENTS.filter((a) => stats.achievements[a.id]).length;
  byId('achvCount').textContent = `${got} / ${ACHIEVEMENTS.length}`;
  byId('achvGrid').innerHTML = ACHIEVEMENTS.map((a) => {
    const on = stats.achievements[a.id];
    return `<div class="achv${on ? ' on' : ''}"><span class="achv-icon">${Art.icon(a.icon)}</span><span><strong>${a.name}</strong><span>${a.desc}</span>${on ? `<small>${new Date(on).toLocaleDateString()}</small>` : ''}</span></div>`;
  }).join('');
  byId('statRecent').innerHTML = stats.history.length
    ? stats.history.slice(0, 12).map((h) => `<li>${Art.gameMark(h.g)}<span class="sr-name">${GAME_NAMES[h.g]}<small>${h.practice ? t('Practice') : h.humans > 1 ? t('With friends') : ''} · ${new Date(h.at).toLocaleDateString()}</small></span><span class="sr-res ${h.won ? 'won' : 'lost'}">${h.won ? t('Won') : t('Lost')}</span></li>`).join('')
    : `<li class="empty"><strong>${t('No matches yet')}</strong><span>${t('Play a match and your record shows up here.')}</span></li>`;
}

function openStats() {
  renderStats();
  showScreen('stats');
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-open-stats]')) openStats();
});
byId('btnResetStats').addEventListener('click', async () => {
  const sure = await askConfirm({
    title: L('Reset your stats?', 'आँकड़े मिटाएँ?'),
    body: L('Your match record and achievements on this device will be cleared.', 'इस डिवाइस पर आपका मैच रिकॉर्ड और उपलब्धियाँ मिट जाएँगी।'),
    ok: L('Reset stats', 'आँकड़े मिटाएँ'),
    cancel: L('Keep them', 'रहने दें'),
    danger: true,
    icon: 'refresh',
  });
  if (!sure) return;
  stats = { games: {}, streak: 0, bestStreak: 0, history: [], achievements: {} };
  saveStats();
  renderStats();
});

// ─────────────────────────────────────────────────────────── HOOKS
/** Called by client.js after every table update. */
function afterState(prev, state) {
  recordState(prev, state);
  if (state.phase === 'round_end' && (!prev || prev.phase !== 'round_end')) checkRoundAchievements(state);
  renderPracticeTools(state);
  queueTips(state);
  tutorialTurn(state);
  byId('btnReplay').classList.toggle('hidden', !(rec && rec.events.length));
}

/** A fresh table: forget the coach state from the last one. */
function resetExtras() {
  coachQueue = [];
  coachGame = null;
  suggestKey = null;
  rec = null;
  showCoach();
  byId('coachLine').classList.add('hidden');
  byId('ptools').classList.add('hidden');
}
