'use strict';

// ═══════════════════════════════════════════════════════════════════════════
// The card table: seats around the felt, the middle of the table (tricks, the
// Badam Satti lanes, the Cabo piles), your hand, the decision panel docked above
// it, the side panel (scores, round, last moves), motion and results.
// Shares globals with client.js (state, helpers, sound).
// ═══════════════════════════════════════════════════════════════════════════

let liftedCardId = null;      // touch: first tap lifts a card, second plays it
let passSelection = [];       // Hearts: cards picked to pass
let passSent = false;
let caboSelection = [];       // Cabo: cards picked to discard
let pullPick = null;          // Teen Do Paanch: the card picked to give
let bridgeLevel = null;       // Bridge: first tap of a bid picks the level
let lastPullRect = null;      // Teen Do Paanch: where the face-down card you drew was
let lastGiveRect = null;      // ...and the card you gave
let warnedDeadline = null;
let lastMyPlay = null;        // { id, rect } of the card you just played, for its flight
let autoPassKey = null;
let prevCenterIds = new Set();
let collectTimer = null;

const ACTION_PHASES = ['bidding', 'playing', 'trump_selection', 'pulling'];
const SUITS_ORDER = ['spades', 'hearts', 'diamonds', 'clubs'];
const BADAM_ORD = { A: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13 };
const BADAM_RANK = Object.fromEntries(Object.entries(BADAM_ORD).map(([r, v]) => [v, r]));
const caboPoints = (c) => (c.rank === 'JK' ? 0 : Math.min(10, BADAM_ORD[c.rank]));
const STRAINS = ['C', 'D', 'H', 'S', 'N'];
const STRAIN_SUIT = { C: 'clubs', D: 'diamonds', H: 'hearts', S: 'spades', N: null };
const PASS_WORDS = { left: 'left', right: 'right', across: 'across' };
const cid = (c) => `${c.rank}_${c.suit}`;

function resetTable() {
  liftedCardId = null;
  passSelection = [];
  passSent = false;
  caboSelection = [];
  pullPick = null;
  bridgeLevel = null;
  lastMyPlay = null;
  prevCenterIds = new Set();
  clearTimeout(collectTimer);
  byId('seats').innerHTML = '';
  byId('feltCenter').innerHTML = '';
  byId('hand').dataset.sig = '';
}

// ─── Who is doing what ──────────────────────────────────────────────────────
const actorOf = (state) => (state.actorSeat !== undefined && state.actorSeat !== null ? state.actorSeat : state.currentSeat);

function isPending(state, seat) {
  if (seat === null || seat === undefined) return false;
  if (state.phase === 'passing') return !(state.passedSeats || []).includes(seat);
  return actorOf(state) === seat && ACTION_PHASES.includes(state.phase);
}
const isMyAction = (state) => mySeat !== null && isPending(state, mySeat);
const seatList = (state) => state.players.map((_, s) => s);

function seatName(state, seat) {
  if (seat === mySeat) return t('You');
  const p = state.players[seat];
  return p ? p.name : `Player ${seat + 1}`;
}
function shortName(state, seat, max = 9) {
  const name = seatName(state, seat);
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}
const bidText = (state, bid) => (state.gameType === 'spades' && bid === 0 ? 'Nil' : String(bid));
const teamTricks = (state, team) => (state.tricks[team] || 0) + (state.tricks[team + 2] || 0);
const teamScores = (state) => state.roundWins || state.teamScore || [0, 0];
const avatarOf = (state, seat) => (state.players[seat] ? state.players[seat].avatar : 'strategist');

function soloStandings(state, scores = state.scores) {
  const sc = scores || seatList(state).map(() => 0);
  const dir = HIGH_WINS.has(state.gameType) ? -1 : 1;
  return seatList(state).sort((a, b) => dir * (sc[a] - sc[b]) || a - b);
}

function announce(text) {
  const el = byId('srLive');
  el.textContent = '';
  setTimeout(() => { el.textContent = text; }, 30);
}

// Bridge calls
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

// ═══════════════════════════════════════════════════════════ GEOMETRY
const STAGE_CY = 47;

/** Seats sit on an ellipse around the felt; narrower on phones so side seats fit. */
function seatStagePos(seat, state) {
  const { deg } = seatAngle(seat, state.players.length);
  const phone = window.innerWidth <= 640;
  return onEllipse(deg, phone ? 37 : 44, 37, 50, STAGE_CY);
}

/** Where a seat's card lands in the middle of the felt (percent of the felt). */
function trickPos(seat, state) {
  const { deg } = seatAngle(seat, state.players.length);
  // Close to the middle: the cards are large, and must stay clear of the seats.
  return window.innerWidth <= 640 ? onEllipse(deg, 15, 16, 50, 50) : onEllipse(deg, 17, 11, 50, 56);
}

function seatRect(seat) {
  const el = byId('seats').querySelector(`[data-seat="${seat}"] .seat-av`);
  return el ? el.getBoundingClientRect() : null;
}

// ═══════════════════════════════════════════════════════════ RENDER
function renderTable(state, { force = false } = {}) {
  renderTopBar(state);
  renderSeats(state);
  renderCenter(state, force);
  renderDummy(state);
  renderTrump(state);
  renderHand(state, force);
  renderTurnHint(state);
  renderPanel(state, force);
  renderSide(state);
  renderRoundEnd(state);
  if (state.phase !== 'game_over') closeModal('gameOverModal');
}

function renderTopBar(state) {
  byId('tGame').textContent = GAME_NAMES[state.gameType];
  byId('tMark').innerHTML = byId('tMark').dataset.g === state.gameType ? byId('tMark').innerHTML : Art.gameMark(state.gameType);
  byId('tMark').dataset.g = state.gameType;
  byId('tRound').textContent = roundLabel(state);
  // Compact score (shown when the side panel is a drawer).
  let pill;
  if (isSolo(state.gameType)) {
    const order = soloStandings(state);
    const me = mySeat === null ? order[0] : mySeat;
    const place = order.indexOf(me) + 1;
    pill = `${Art.icon('trophy')}<span>${mySeat === null ? `${shortName(state, order[0])} leads` : `${place}${['st', 'nd', 'rd'][place - 1] || 'th'} · ${(state.scores || [])[me] ?? 0}`}</span>`;
  } else {
    const s = teamScores(state);
    const us = myTeam();
    const unit = ['judgement', 'dehla'].includes(state.gameType) ? t('Rounds') : t('Points');
    pill = `<small>${unit}</small><span class="us">${s[us]}</span><span class="muted">–</span><span class="them">${s[1 - us]}</span>`;
  }
  byId('btnScores').innerHTML = pill;
}

// ─── Seats ──────────────────────────────────────────────────────────────────
function seatMeta(state, s) {
  const chips = [];
  const tricks = state.tricks ? state.tricks[s] || 0 : 0;
  const bid = state.bids ? state.bids[s] : null;
  const hasBid = bid !== null && bid !== undefined;
  const playing = !['bidding', 'passing', 'trump_selection'].includes(state.phase);
  switch (state.gameType) {
    case 'judgement':
      // Bids set the pairs' targets (shown in the scores); once play starts, tricks count.
      if (!playing && hasBid) chips.push(`<span class="chip bid">Bid ${bid}</span>`);
      else if (playing) chips.push(`<span class="chip">${plural(tricks, 'trick')}</span>`);
      break;
    case 'spades':
      // Each player's own bid matters in Spades: show tricks against it.
      if (playing && hasBid) chips.push(`<span class="chip bid${bid !== 0 && tricks >= bid ? ' made' : ''}">${bid === 0 ? `Nil · ${tricks}` : `${tricks} of ${bid}`}</span>`);
      else if (hasBid) chips.push(`<span class="chip bid">Bid ${bidText(state, bid)}</span>`);
      break;
    case 'dehla':
      if (playing) chips.push(`<span class="chip">${plural(tricks, 'trick')}</span>`);
      break;
    case 'hearts': {
      const hp = (state.handPoints || [])[s] || 0;
      if (state.phase === 'passing') chips.push(`<span class="chip">${(state.passedSeats || []).includes(s) ? 'Passed' : 'Choosing'}</span>`);
      else if (hp) chips.push(`<span class="chip">${suitHTML('hearts')} ${hp}</span>`);
      break;
    }
    case 'bridge':
      if (state.phase === 'bidding' || !state.contract) {
        const calls = (state.auction || []).filter((a) => a.seat === s);
        if (calls.length) chips.push(`<span class="chip">${callHTML(calls[calls.length - 1].call)}</span>`);
      } else {
        if (s === state.contract.declarer) chips.push('<span class="chip bid">Declarer</span>');
        if (s === state.contract.dummy) chips.push('<span class="chip">Dummy</span>');
        chips.push(`<span class="chip">${plural(tricks, 'trick')}</span>`);
      }
      break;
    case 'badam': {
      const last = [...(state.history || [])].reverse().find((m) => m.seat === s);
      if (last && last.type === 'pass' && state.phase === 'playing') chips.push('<span class="chip">Passed</span>');
      break;
    }
    case 'cabo':
      break;
    case 'teendopaanch': {
      const target = (state.targets || [])[s];
      const counting = !['trump_selection', 'pulling'].includes(state.phase);
      chips.push(`<span class="chip bid${counting && tricks >= target ? ' made' : ''}">${counting ? `${tricks} of ${target}` : `Needs ${target}`}</span>`);
      break;
    }
    default: break;
  }
  return chips.join('');
}

function renderSeats(state) {
  const host = byId('seats');
  const n = state.players.length;
  if (host.childElementCount !== n || host.dataset.n !== String(n) || host.dataset.me !== String(mySeat)) {
    host.dataset.n = String(n);
    host.dataset.me = String(mySeat);
    host.innerHTML = seatList(state).map((s) => `<div class="seat" data-seat="${s}"></div>`).join('');
  }
  const solo = isSolo(state.gameType);
  const ring = 2 * Math.PI * 34;
  for (const el of host.children) {
    const s = Number(el.dataset.seat);
    const p = state.players[s];
    const pos = seatStagePos(s, state);
    el.style.left = `${pos.x}%`;
    el.style.top = `${pos.y}%`;
    const mine = s === mySeat;
    const name = mine ? 'You' : (p ? p.name : 'Open seat');
    const dealer = state.dealerSeat === s && ['bridge', 'judgement', 'spades', 'hearts', 'teendopaanch', 'cabo', 'badam'].includes(state.gameType);
    const trumpMark = state.gameType === 'teendopaanch' && state.trumpSuit && s === state.trumpCallerSeat;
    const known = state.gameType === 'cabo' && !mine ? ((state.knownHeld || [])[s] || []) : [];
    const knownHTML = known.length ? `<div class="seat-known" title="Cards everyone saw them take">${known.map((id) => miniCardHTML(cardFromId(id), 'mini-xs')).join('')}</div>` : '';
    const target = targetRingHTML(state, s);
    // Badam and Cabo: how many cards each player holds, as a badge on the avatar.
    const count = (state.handCounts || [])[s] || 0;
    const countHTML = BOARD_GAMES.has(state.gameType) && !mine ? `<span class="seat-count" title="${plural(count, 'card')}"><i aria-hidden="true"></i>${count}</span>` : '';
    const sig = `${countHTML}|${name}|${p && p.avatar}|${p && p.isBot}|${seatMeta(state, s)}|${knownHTML}|${dealer}|${trumpMark}|${target}`;
    if (el.dataset.sig !== sig) {
      el.dataset.sig = sig;
      el.innerHTML = `
        <button type="button" class="seat-av" data-react="${s}" ${mine ? 'disabled' : ''} aria-label="${escapeHTML(name)}${mine ? '' : ': send a reaction'}">
          ${target}
          <svg class="seat-ring" viewBox="0 0 76 76" aria-hidden="true"><circle class="track" cx="38" cy="38" r="34"/><circle class="bar" cx="38" cy="38" r="34" stroke-dasharray="${ring}" stroke-dashoffset="0"/></svg>
          ${avatarHTML(p ? p.avatar : 'strategist')}${countHTML}
          ${trumpMark ? `<span class="seat-mark trump" title="Called trump">${Art.pip(state.trumpSuit, '13px')}</span>` : dealer ? '<span class="seat-mark" title="Dealer">D</span>' : ''}
        </button>
        <div class="seat-name">${p && p.isBot ? Art.icon('bot') : ''}<span>${escapeHTML(name)}</span></div>
        <div class="seat-meta">${seatMeta(state, s)}</div>
        ${knownHTML}`;
    }
    el.classList.toggle('me', mine);
    el.classList.toggle('team-us', !solo && s % 2 === myTeam());
    el.classList.toggle('team-them', !solo && s % 2 !== myTeam());
    const active = state.phase === 'passing' ? isPending(state, s) : ACTION_PHASES.includes(state.phase) && actorOf(state) === s;
    el.classList.toggle('active', active);
  }
  tickSeats(state);
}

/**
 * Teen Do Paanch: a ring of segments round the avatar, one per trick of the target
 * (5, 3 or 2). Won tricks fill in gold; once the target is met the ring turns green,
 * and tricks beyond it add extra segments.
 */
function targetRingHTML(state, s) {
  if (state.gameType !== 'teendopaanch' || !state.targets) return '';
  const target = state.targets[s] || 0;
  const took = ['trump_selection', 'pulling'].includes(state.phase) ? 0 : (state.tricks || [])[s] || 0;
  const n = Math.max(target, took);
  if (!n) return '';
  const r = 36;
  const c = 2 * Math.PI * r;
  const gap = n > 1 ? 3.2 : 0;
  const seg = c / n - gap;
  const made = took >= target;
  const arcs = [];
  for (let i = 0; i < n; i++) {
    const cls = i < took ? (i >= target ? 'over' : made ? 'made' : 'won') : 'todo';
    arcs.push(`<circle class="${cls}" cx="40" cy="40" r="${r}" stroke-dasharray="${seg.toFixed(2)} ${(c - seg).toFixed(2)}" stroke-dashoffset="${(-(c / n) * i - gap / 2).toFixed(2)}"/>`);
  }
  return `<svg class="target-ring" viewBox="0 0 80 80" role="img" aria-label="${took} of ${target} tricks">${arcs.join('')}</svg>`;
}

function tickSeats(state) {
  const limit = state.turnDurationMs || 30000;
  const remain = state.turnDeadlineTs ? Math.max(0, state.turnDeadlineTs - Date.now()) : limit;
  const progress = state.turnDeadlineTs ? Math.max(0, Math.min(1, remain / limit)) : 1;
  const ring = 2 * Math.PI * 34;
  for (const el of byId('seats').children) {
    const bar = el.querySelector('.bar');
    if (!bar) continue;
    bar.style.strokeDashoffset = String(ring * (1 - progress));
    el.classList.toggle('urgent', el.classList.contains('active') && state.turnDeadlineTs && remain <= 5000);
  }
}

// ─── Bubbles and the move log ───────────────────────────────────────────────
function showBubble(seat, html, ms = 2400) {
  const el = byId('seats').querySelector(`[data-seat="${seat}"]`);
  if (!el) return;
  const old = el.querySelector('.bubble');
  if (old) old.remove();
  const b = document.createElement('div');
  b.className = 'bubble';
  b.innerHTML = html;
  el.appendChild(b);
  setTimeout(() => {
    b.classList.add('out');
    setTimeout(() => b.remove(), 260);
  }, ms);
}

/** Moves aren't listed on screen (the table shows them as they happen); a short
 * version is read out to screen-reader users. */
function addLog(state, seat, html, plain) {
  if (plain) announce(plain);
}

// ─── Trump: a card on the felt ──────────────────────────────────────────────
/** What the trump card on the felt shows: a suit (or a Bridge contract), a label,
 * and a short note. `pending` while trump isn't known yet. */
function trumpInfo(state) {
  const by = (s) => (s === null || s === undefined ? '' : t('Called by {name}', { name: s === mySeat ? t('you') : seatName(state, s) }));
  switch (state.gameType) {
    case 'judgement':
      if (state.trumpSuit) return { suit: state.trumpSuit, label: t('Trump'), note: by(state.trumpChooserSeat) };
      return { pending: true, label: t('Trump'), note: state.phase === 'trump_selection' ? t('Being chosen') : t('After the bids') };
    case 'dehla':
      if (state.trumpSuit) return { suit: state.trumpSuit, label: t('Trump') };
      return { pending: true, label: t('Trump'), note: t('Not set yet') };
    case 'spades': return { suit: 'spades', label: t('Trump'), note: state.spadesBroken ? t('Broken') : t('Always') };
    case 'hearts': return { suit: 'hearts', label: t('Hearts'), note: state.heartsBroken ? t('Broken') : t('Not broken'), muted: !state.heartsBroken };
    case 'bridge': {
      const c = state.contract;
      if (c && state.phase !== 'bidding') return { suit: STRAIN_SUIT[c.strain], text: `${c.level}${c.strain === 'N' ? 'NT' : ''}`, label: t('Contract'), note: t('{name} needs {n}', { name: seatName(state, c.declarer), n: c.level + 6 }) };
      return { pending: true, label: t('Contract'), note: t('Auction') };
    }
    case 'teendopaanch':
      if (state.trumpSuit) return { suit: state.trumpSuit, label: t('Trump'), note: by(state.trumpCallerSeat) };
      return { pending: true, label: t('Trump'), note: t('Being called') };
    default: return null;
  }
}

/** A suit symbol in its printed colour, for light backgrounds. */
const inkPip = (suit, size) => `<span style="color:${Art.suitColour(suit)};display:inline-flex">${Art.pip(suit, size)}</span>`;

function renderTrump(state) {
  const el = byId('trumpPlaque');
  const info = trumpInfo(state);
  if (!info || state.phase === 'waiting') {
    el.classList.add('hidden');
    el.dataset.sig = '';
    return;
  }
  const sig = JSON.stringify(info);
  el.classList.remove('hidden');
  if (el.dataset.sig === sig) return;
  el.dataset.sig = sig;
  const face = info.pending ? '<span class="tp-q">?</span>'
    : `${info.text ? `<span class="tp-level">${info.text}</span>` : ''}${info.suit ? inkPip(info.suit, info.text ? '26px' : '38px') : ''}`;
  el.className = `trump-plaque${info.pending ? ' pending' : ''}${info.muted ? ' muted' : ''}`;
  el.innerHTML = `<span class="tp-card" aria-hidden="true">${face}</span><span class="tp-text"><strong>${info.label}</strong>${info.note ? `<span>${escapeHTML(info.note)}</span>` : ''}</span>`;
  el.setAttribute('aria-label', `${info.label}: ${info.pending ? info.note : (info.text || '') + (info.suit ? SUIT_NAMES[info.suit] : ' no trump')}`);
}

/** The moment trump is decided: a large card in the middle of the felt, briefly. */
function revealTrump(state, info) {
  if (currentScreen !== 'table') return;
  const felt = byId('felt');
  const old = felt.querySelector('.trump-reveal');
  if (old) old.remove();
  const el = document.createElement('div');
  el.className = 'trump-reveal';
  const suitName = info.suit ? t(SUIT_NAMES[info.suit]) : '';
  const headline = state.gameType === 'bridge'
    ? `${info.text}${info.suit ? ` ${suitName}` : ''}`
    : t('{suit} are trump', { suit: suitName });
  el.innerHTML = `<span class="tr-card">${info.text ? `<span class="tp-level">${info.text}</span>` : ''}${info.suit ? inkPip(info.suit, info.text ? '40px' : '64px') : ''}</span>
    <strong>${escapeHTML(headline)}</strong>${info.note ? `<span>${escapeHTML(info.note)}</span>` : ''}`;
  felt.appendChild(el);
  playSfx('reveal');
  setTimeout(() => el.classList.add('out'), 2200);
  setTimeout(() => el.remove(), 2700);
  const plaque = byId('trumpPlaque');
  plaque.classList.remove('pop');
  void plaque.offsetWidth;
  plaque.classList.add('pop');
}

function renderCenter(state, force) {
  const center = byId('feltCenter');
  if (state.gameType === 'badam') return renderBadam(state, center, force);
  if (state.gameType === 'cabo') return renderCabo(state, center, force);
  const trick = state.currentTrick || [];
  const winner = state.phase === 'trick_pause' ? state.lastTrickWinner : null;
  const sig = `${trick.map((t) => `${t.seat}:${cid(t.card)}`).join(',')}|${winner}|${force}`;
  if (center.dataset.sig === sig) return;
  center.dataset.sig = sig;
  clearTimeout(collectTimer);
  const cards = trick.filter((t) => t.card && !t.card.hidden).map((t) => {
    const pos = trickPos(t.seat, state);
    const rot = ((t.seat * 7) % 11) - 5;
    return `<div class="card tcard${winner === t.seat ? ' winner' : ''}" data-id="${cid(t.card)}" data-from="${t.seat}" style="left:${pos.x}%;top:${pos.y}%;--rot:${rot}deg" role="img" aria-label="${escapeHTML(seatName(state, t.seat))}: ${escapeHTML(cardName(t.card))}">${Art.card(t.card, true)}</div>`;
  }).join('');
  center.innerHTML = cards;
  animateNewCards(center, (el) => Number(el.dataset.from));
  if (winner !== null && winner !== undefined) {
    // Sweep the trick to whoever won it.
    collectTimer = setTimeout(() => {
      const pos = trickPos(winner, state);
      const out = onEllipse(seatAngle(winner, state.players.length).deg, 62, 70, 50, 50);
      for (const el of center.querySelectorAll('.tcard')) {
        el.classList.add('collect');
        el.style.left = `${out.x}%`;
        el.style.top = `${out.y}%`;
      }
      void pos;
      playSfx('collect');
    }, 1500);
  }
}

/** Cards that just appeared fly in from whoever played them. */
function animateNewCards(container, seatOf) {
  const els = [...container.querySelectorAll('[data-id]')];
  const now = new Set(els.map((e) => e.dataset.id));
  if (reducedMotion.matches) {
    prevCenterIds = now;
    return;
  }
  for (const el of els) {
    if (prevCenterIds.has(el.dataset.id)) continue;
    let from = null;
    if (lastMyPlay && lastMyPlay.id === el.dataset.id) from = lastMyPlay.rect;
    else {
      const seat = seatOf(el);
      if (seat !== null && seat !== undefined && !Number.isNaN(seat)) from = seatRect(seat);
    }
    if (!from) continue;
    const to = el.getBoundingClientRect();
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    el.animate([{ translate: `${dx}px ${dy}px`, scale: 0.7, opacity: 0.4 }, { translate: '0 0', scale: 1, opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  prevCenterIds = now;
}

// Badam Satti: four suit lanes.
function renderBadam(state, center, force) {
  const layout = state.layout || {};
  const legal = new Set(isMyAction(state) ? state.legalCards || [] : []);
  const sig = `${JSON.stringify(layout)}|${[...legal].join(',')}|${force}`;
  if (center.dataset.sig === sig) return;
  center.dataset.sig = sig;
  const ghost = (suit, v) => {
    const id = `${BADAM_RANK[v]}_${suit}`;
    const yours = legal.has(id);
    return `<span class="ghost${yours ? ' yours' : ''}" ${yours ? `role="button" tabindex="0" data-play="${id}" aria-label="Play ${escapeHTML(cardName(cardFromId(id)))}"` : 'aria-hidden="true"'}>${BADAM_RANK[v]}</span>`;
  };
  // Only the two end cards of a row matter (cards go on next to them), so they sit
  // apart and are ringed in gold; the cards between them fold into a dimmer fan.
  const cell = (suit, v, cls) => {
    const id = `${BADAM_RANK[v]}_${suit}`;
    return `<span class="lc ${cls}"><span class="card" data-id="${id}" role="img" aria-label="${escapeHTML(cardName(cardFromId(id)))}">${Art.card(cardFromId(id), true)}</span></span>`;
  };
  const lanes = SUITS_ORDER.map((suit) => {
    const row = layout[suit];
    let run = '';
    if (!row) run = ghost(suit, 7);
    else {
      const mids = [];
      for (let v = row.lo + 1; v < row.hi; v++) mids.push(cell(suit, v, 'mid'));
      const lo = cell(suit, row.lo, `end${row.lo > 1 ? ' open' : ''}`);
      const hi = row.hi > row.lo ? cell(suit, row.hi, `end${row.hi < 13 ? ' open' : ''}`) : '';
      run = `${row.lo > 1 ? ghost(suit, row.lo - 1) : '<span class="ghost-gap"></span>'}<span class="lane-cards">${lo}${mids.length ? `<span class="lane-mid" title="${mids.length} cards between">${mids.join('')}</span>` : ''}${hi}</span>${row.hi < 13 ? ghost(suit, row.hi + 1) : '<span class="ghost-gap"></span>'}`;
    }
    return `<div class="lane${row ? '' : ' closed'}"><span class="lane-suit">${suitHTML(suit)}</span><div class="lane-run">${run}</div></div>`;
  }).join('');
  center.innerHTML = `<div class="lanes">${lanes}</div>`;
  sizeLanes(center);
  const by = state.lastMove && state.lastMove.type === 'play' ? state.lastMove.seat : null;
  animateNewCards(center, () => by);
}

/**
 * Lanes keep clear of the seats above and below them (their names and card counts),
 * then cards are as large as a lane allows while the longest run still fits across.
 * In units of --lw: two ghosts, two end cards, and a middle fan of up to 1 + 10 × 0.32.
 */
function sizeLanes(center) {
  const lanes = center.querySelector('.lanes');
  if (!lanes) return;
  lanes.style.top = '';
  lanes.style.bottom = '';
  const box = center.getBoundingClientRect();
  const base = lanes.getBoundingClientRect();
  let top = base.top;
  let bottom = base.bottom;
  for (const seat of byId('seats').children) {
    const r = seat.getBoundingClientRect();
    if (!r.width || r.right < base.left + 8 || r.left > base.right - 8) continue;
    const mid = (r.top + r.bottom) / 2;
    if (mid < (base.top + base.bottom) / 2) top = Math.max(top, r.bottom + 6);
    else bottom = Math.min(bottom, r.top - 6);
  }
  if (bottom - top < base.height * 0.6) {
    top = base.top;
    bottom = base.bottom;
  }
  lanes.style.top = `${top - box.top}px`;
  lanes.style.bottom = `${box.bottom - bottom}px`;
  const height = bottom - top;
  const byHeight = ((height / 4) * 0.97) / 1.4;
  const byWidth = (lanes.clientWidth - 70) / 8.3;
  lanes.style.setProperty('--lw', `${Math.max(20, Math.min(byHeight, byWidth, 84))}px`);
}
window.addEventListener('resize', () => sizeLanes(byId('feltCenter')));

// Cabo: the deck and the last discard.
function renderCabo(state, center, force) {
  const myTurn = state.phase === 'playing' && isMyAction(state);
  const selected = myTurn ? caboSelected(state) : [];
  const ready = myTurn && Boolean(caboCombo(selected)) && selected.length < (state.hands[mySeat] || []).length;
  const d = state.discard;
  const takeable = new Set(d ? d.takeable : []);
  const sig = `${state.deckCount}|${JSON.stringify(d)}|${ready}|${force}`;
  if (center.dataset.sig === sig) return;
  center.dataset.sig = sig;
  const pile = d ? d.cards.map((c) => {
    const id = cid(c);
    const can = ready && takeable.has(id);
    return `<div class="card take${can ? ' can' : ''}${takeable.has(id) ? '' : ' buried'}" data-id="${id}" ${can ? `role="button" tabindex="0" data-take="${id}" aria-label="Take ${escapeHTML(cardName(c))}"` : `role="img" aria-label="${escapeHTML(cardName(c))}"`}>${Art.card(c, true)}</div>`;
  }).join('') : '';
  const by = d && d.by !== null && d.by !== undefined ? `${escapeHTML(shortName(state, d.by))}'s discard` : 'Face up';
  const deckCan = ready && state.deckCount > 0;
  center.innerHTML = `
    <div class="piles">
      <div class="pile">
        <div class="deck take${deckCan ? ' can' : ''}" ${deckCan ? 'role="button" tabindex="0" data-take="deck" aria-label="Draw from the deck"' : ''}>
          <span class="card back"></span><span class="card back"></span><span class="card back"></span>
          <span class="deck-count">${state.deckCount}</span>
        </div>
        <span class="pile-label">Deck</span>
      </div>
      <div class="pile">
        <div class="discard">${pile}</div>
        <span class="pile-label">${by}${d && d.kind === 'run' ? ' · ends only' : ''}</span>
      </div>
    </div>`;
  animateNewCards(center, () => (d ? d.by : null));
}

byId('feltCenter').addEventListener('click', (e) => {
  const play = e.target.closest('[data-play]');
  if (play && lastState) {
    playSfx('card');
    lastMyPlay = { id: play.dataset.play, rect: play.getBoundingClientRect() };
    socket.emit('playCard', { cardId: play.dataset.play }, (res) => res && res.error && showToast(res.error));
    return;
  }
  const take = e.target.closest('[data-take]');
  if (take) takeFromPile(take.dataset.take);
});
byId('feltCenter').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const t = e.target.closest('[data-take], [data-play]');
  if (!t) return;
  e.preventDefault();
  t.click();
});

// ─── Bridge dummy ───────────────────────────────────────────────────────────
function dummyVisible(state) {
  if (state.gameType !== 'bridge') return null;
  const d = state.dummySeat;
  if (d === null || d === undefined || d === mySeat) return null;
  if (!['playing', 'trick_pause'].includes(state.phase)) return null;
  if (mySeat === null && seatAngle(d, 4).r === 0) return null;
  return d;
}

function renderDummy(state) {
  let el = byId('stage').querySelector('.dummy');
  const d = dummyVisible(state);
  if (d === null) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.className = 'dummy';
    byId('stage').appendChild(el);
  }
  const cards = (state.hands[d] || []).filter((c) => !c.hidden);
  const canPlay = mySeat !== null && state.phase === 'playing' && state.currentSeat === d && actorOf(state) === mySeat;
  const legal = new Set(canPlay ? state.legalCards || [] : []);
  const sig = `${d}|${cards.map(cid).join(',')}|${canPlay}|${[...legal].join(',')}`;
  const pos = seatStagePos(d, state);
  el.style.left = `${pos.x + (50 - pos.x) * 0.45}%`;
  el.style.top = `${pos.y + (STAGE_CY - pos.y) * 0.45}%`;
  if (el.dataset.sig === sig) return;
  el.dataset.sig = sig;
  const sorted = sortHand(cards, state.trumpSuit);
  const groups = [...new Set(sorted.map((c) => c.suit))].map((suit) => `<div class="dummy-suit">${sorted.filter((c) => c.suit === suit).map((c) => {
    const id = cid(c);
    const playable = legal.has(id);
    return `<div class="card${playable ? ' playable' : canPlay ? ' unplayable' : ''}" data-dummy="${id}" ${playable ? 'role="button" tabindex="0"' : 'role="img"'} aria-label="${escapeHTML(cardName(c))} from the dummy">${Art.card(c, true)}</div>`;
  }).join('')}</div>`).join('');
  el.innerHTML = `<span class="dummy-label">Dummy · ${escapeHTML(seatName(state, d))}${canPlay ? ' · your play' : ''}</span>${groups}`;
}

byId('stage').addEventListener('click', (e) => {
  const card = e.target.closest('[data-dummy]');
  if (card && lastState) {
    if (!card.classList.contains('playable')) {
      showToast(actorOf(lastState) === mySeat ? illegalReason(lastState, card.dataset.dummy) : 'Wait for your turn.');
      return;
    }
    playSfx('card');
    lastMyPlay = { id: card.dataset.dummy, rect: card.getBoundingClientRect() };
    socket.emit('playCard', { cardId: card.dataset.dummy }, (res) => res && res.error && showToast(res.error));
    return;
  }
  const react = e.target.closest('[data-react]');
  if (react && !react.disabled) openReactionPicker(Number(react.dataset.react), react);
});

// ═══════════════════════════════════════════════════════════ YOUR HAND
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

const choosingPass = (state) => state.gameType === 'hearts' && state.phase === 'passing' && isMyAction(state) && !passSent;
const choosingPull = (state) => state.gameType === 'teendopaanch' && state.phase === 'pulling' && isMyAction(state) && state.pull && state.pull.step === 'give';
const caboTurn = (state) => state.gameType === 'cabo' && state.phase === 'playing' && isMyAction(state);

function renderHand(state, force) {
  const handEl = byId('hand');
  const seatToShow = mySeat === null ? 0 : mySeat;
  const raw = (state.hands[seatToShow] || []).filter((c) => !c.hidden);
  const hand = BOARD_GAMES.has(state.gameType) ? raw : sortHand(raw, state.trumpSuit);
  const legal = new Set(state.legalCards || []);
  const cabo = caboTurn(state);
  const pulling = choosingPull(state);
  const passing = choosingPass(state);
  const selecting = cabo || pulling || passing;
  const isMyTurn = mySeat !== null && state.phase === 'playing' && state.currentSeat === mySeat && actorOf(state) === mySeat && !cabo;
  let picked = new Set(passing ? passSelection : (state.phase === 'passing' ? state.myPass || [] : []));
  if (cabo) picked = new Set(caboSelection);
  if (pulling && pullPick) picked = new Set([pullPick]);
  const received = new Set(state.phase === 'passing' ? [] : state.receivedCards || []);
  if (state.pull && state.pull.taken) received.add(cid(state.pull.taken));

  const compact = hand.length > 13;
  const phone = window.innerWidth <= 640;
  const perRow = compact ? (phone ? 9 : 13) : (phone ? 8 : 16);
  const rowCount = Math.max(1, Math.ceil(hand.length / perRow));
  const size = Math.ceil(hand.length / rowCount) || 1;

  const sig = `${hand.map(cid).join(',')}|${isMyTurn ? [...legal].sort().join(',') : state.phase}|${liftedCardId}|${selecting}|${[...picked].join(',')}|${[...received].join(',')}|${window.innerWidth}|${force}`;
  if (handEl.dataset.sig === sig) return;
  handEl.dataset.sig = sig;
  handEl.classList.toggle('my-turn', isMyTurn);
  handEl.classList.toggle('selecting', selecting);
  handEl.classList.toggle('compact', compact);

  // Overlap so a row always fits the width.
  const cw = parseFloat(getComputedStyle(handEl).getPropertyValue('--cw')) * (settings.largeCards ? 1.16 : 1);
  const width = Math.min(handEl.clientWidth || window.innerWidth, 1100) - 24;
  // A tidy fan: at least a third of each card tucked under the next, more if the row is long.
  const fit = size > 1 ? (width - cw) / (size - 1) - cw : 0;
  handEl.style.setProperty('--overlap', `${Math.max(Math.min(fit, -cw * 0.34), -cw * 0.74)}px`);

  const rows = [];
  for (let i = 0; i < hand.length; i += size) rows.push(hand.slice(i, i + size));
  handEl.innerHTML = rows.map((row) => {
    let prev = null;
    return `<div class="hand-row">${row.map((card) => {
      const id = cid(card);
      const playable = selecting || (isMyTurn && legal.has(id));
      const cls = [
        'card',
        isMyTurn ? (playable ? 'playable' : 'unplayable') : '',
        prev && prev !== card.suit ? 'gap' : '',
        liftedCardId === id ? 'lifted' : '',
        picked.has(id) ? 'picked' : '',
        received.has(id) ? 'received' : '',
      ].filter(Boolean).join(' ');
      prev = card.suit;
      return `<div class="${cls}" data-id="${id}" role="button" tabindex="${playable ? 0 : -1}" aria-disabled="${!playable}" aria-pressed="${picked.has(id)}" aria-label="${escapeHTML(cardName(card))}${isMyTurn && !playable ? ' (can\'t play now)' : ''}">${Art.card(card)}</div>`;
    }).join('')}</div>`;
  }).join('');
}

byId('hand').addEventListener('click', (e) => {
  const el = e.target.closest('.card[data-id]');
  if (el && lastState) onCardTap(el, lastState);
});
byId('hand').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const el = e.target.closest('.card[data-id]');
  if (!el || !lastState) return;
  e.preventDefault();
  onCardTap(el, lastState, true);
});
window.addEventListener('resize', () => {
  if (lastState && currentScreen === 'table') renderHand(lastState);
});

function illegalReason(state, id) {
  const suit = id.split('_')[1];
  if (state.gameType === 'badam') {
    if (!(state.history || []).some((m) => m.type === 'play')) return 'The 7 of Hearts starts the deal.';
    return 'That card doesn\'t fit yet: play a 7, or the next card up or down in a row.';
  }
  const trick = state.currentTrick || [];
  const led = trick.length ? trick[0].card.suit : null;
  if (led && suit !== led) return `You have a ${SUIT_SINGULAR[led]}, so you must follow suit.`;
  if (state.gameType === 'hearts' && (state.trickHistory || []).length === 0) {
    if (!led) return 'The 2 of Clubs leads the first trick.';
    return 'No hearts or Queen of Spades on the first trick.';
  }
  if (state.gameType === 'hearts' && !led && suit === 'hearts') return 'Hearts aren\'t broken yet. Lead another suit.';
  if (state.gameType === 'spades' && !led && suit === 'spades') return 'Spades aren\'t broken yet. Lead another suit.';
  return 'You can\'t play that card now.';
}

function onCardTap(el, state, fromKeyboard = false) {
  if (amSpectator || mySeat === null) return;
  const id = el.dataset.id;
  if (choosingPass(state)) {
    const i = passSelection.indexOf(id);
    if (i !== -1) passSelection.splice(i, 1);
    else if (passSelection.length < 3) passSelection.push(id);
    else return showToast('That\'s three already. Tap a picked card to put it back.');
    renderHand(state);
    renderPanel(state);
    return;
  }
  if (caboTurn(state)) {
    const i = caboSelection.indexOf(id);
    if (i === -1) caboSelection.push(id);
    else caboSelection.splice(i, 1);
    renderHand(state);
    renderCenter(state);
    renderPanel(state);
    return;
  }
  if (choosingPull(state)) {
    pullPick = pullPick === id ? null : id;
    renderHand(state);
    renderPanel(state);
    return;
  }
  const playable = el.classList.contains('playable');
  if (!playable) {
    if (state.phase === 'playing' && state.currentSeat === mySeat && actorOf(state) === mySeat) showToast(illegalReason(state, id));
    else if (state.gameType === 'bridge' && state.phase === 'playing' && state.dummySeat === mySeat) showToast('You\'re the dummy this deal: your partner plays your cards.');
    else if (state.gameType === 'bridge' && state.phase === 'playing' && actorOf(state) === mySeat) showToast('It\'s the dummy\'s turn: play one of its cards.');
    else if (state.phase === 'playing') showToast('Wait for your turn.');
    return;
  }
  if (isTouch && !fromKeyboard && liftedCardId !== id) {
    liftedCardId = id;
    renderHand(state);
    return;
  }
  liftedCardId = null;
  lastMyPlay = { id, rect: el.getBoundingClientRect() };
  playSfx('card');
  vibrate(12);
  socket.emit('playCard', { cardId: id }, (res) => res && res.error && showToast(res.error));
}

document.addEventListener('click', (e) => {
  if (liftedCardId && !e.target.closest('.card')) {
    liftedCardId = null;
    if (lastState && currentScreen === 'table') renderHand(lastState);
  }
});

// ═══════════════════════════════════════════════════════════ TURN HINT
function secondsLeft(state) {
  if (!state.turnDeadlineTs) return null;
  return Math.max(0, Math.ceil((state.turnDeadlineTs - Date.now()) / 1000));
}

function turnText(state) {
  const name = (s) => seatName(state, s);
  const actor = actorOf(state);
  const mine = mySeat !== null && actor === mySeat;
  switch (state.phase) {
    case 'passing':
      if (!isMyAction(state) || passSent) return t('Waiting for everyone to pass…');
      return t('Pick three cards to pass to {name}', { name: name(state.passTargetSeat) });
    case 'bidding':
      if (state.gameType === 'bridge') return mine ? t('Your call') : t('{name} is thinking…', { name: name(actor) });
      return mine ? t('Your bid') : t('{name} is bidding…', { name: name(state.currentSeat) });
    case 'bidding_pause':
      return state.gameType === 'bridge' && state.contract ? `Contract: ${contractPlain(state.contract)} by ${name(state.contract.declarer)}` : t('Adding up the bids…');
    case 'trump_selection':
      if (state.gameType === 'teendopaanch') return mine ? t('You need 5: call trump from your first five cards') : t('{name} is calling trump…', { name: name(state.currentSeat) });
      return mine ? t('Choose trump') : t('{name} is choosing trump…', { name: name(state.currentSeat) });
    case 'pulling': {
      const p = state.pull;
      if (!p) return '';
      if (p.step === 'give') return mine ? t('Give {name} any card', { name: name(p.to) }) : t('{name} is choosing a card to give {to}…', { name: name(p.from), to: p.to === mySeat ? t('you') : name(p.to) });
      return mine ? t('Draw a card from {name}', { name: name(p.to) }) : t('{name} is drawing a card from {to}…', { name: name(p.from), to: p.to === mySeat ? t('you') : name(p.to) });
    }
    case 'trick_pause': return state.lastTrickWinner === mySeat ? t('You take the trick') : t('{name} takes the trick', { name: name(state.lastTrickWinner) });
    case 'round_end': return t('{word} over', { word: t(roundWord(state.gameType)) });
    case 'game_over': return t('Match over');
    case 'playing': {
      if (state.gameType === 'badam') {
        if (!mine) return t('{name} is playing…', { name: name(state.currentSeat) });
        if (state.canPass) return settings.autoPass ? t('No card fits: passing…') : t('No card fits: pass');
        if (!(state.history || []).some((m) => m.type === 'play')) return t('Your turn: start with the 7 of Hearts');
        return t('Your turn: tap a highlighted card');
      }
      if (state.gameType === 'cabo') return mine ? t('Your turn') : t('{name} is playing…', { name: name(state.currentSeat) });
      const fromDummy = state.gameType === 'bridge' && state.currentSeat !== actor;
      if (!mine) {
        if (fromDummy && state.dummySeat === mySeat) return t('{name} is playing your cards…', { name: name(actor) });
        return fromDummy ? t('{name} is playing from the dummy…', { name: name(actor) }) : t('{name} is playing…', { name: name(state.currentSeat) });
      }
      const who = fromDummy ? t("Dummy's turn") : t('Your turn');
      const trick = state.currentTrick || [];
      const led = trick.length ? trick[0].card.suit : null;
      if (!led) {
        if (state.gameType === 'hearts' && (state.trickHistory || []).length === 0) return t('{who}: lead the 2 of Clubs', { who });
        return t('{who}: lead any card', { who });
      }
      const hand = state.hands[state.currentSeat] || [];
      const suit = I18N.lang === 'hi' ? t(SUIT_NAMES[led]) : SUIT_NAMES[led].toLowerCase();
      return hand.some((c) => c.suit === led) ? t('{who}: follow {suit}', { who, suit }) : t('{who}: no {suit}, play any card', { who, suit });
    }
    default: return '';
  }
}

function renderTurnHint(state) {
  const el = byId('turnHint');
  // A decision panel says what to do; the hint line would only repeat it.
  if (panelMode(state)) {
    el.innerHTML = '';
    el.classList.remove('mine', 'urgent');
    return;
  }
  const mine = isMyAction(state) && !(state.phase === 'passing' && passSent);
  const secs = mine ? secondsLeft(state) : null;
  const text = turnText(state);
  el.innerHTML = text ? `<span>${escapeHTML(text)}</span>${secs !== null ? `<span class="secs">${secs}s</span>` : ''}` : '';
  el.classList.toggle('mine', mine);
  el.classList.toggle('urgent', mine && secs !== null && secs <= 5);
  if (mine && secs !== null && secs <= 5 && warnedDeadline !== state.turnDeadlineTs) {
    warnedDeadline = state.turnDeadlineTs;
    playSfx('warning');
    vibrate([40, 60, 40]);
  }
}

// ═══════════════════════════════════════════════════════════ DECISIONS
function panelMode(state) {
  if (!isMyAction(state)) return null;
  if (state.phase === 'bidding') return `bid-${state.gameType}`;
  if (state.phase === 'trump_selection') return 'trump';
  if (state.phase === 'passing' && !passSent) return 'pass';
  if (state.phase === 'pulling') return 'pull';
  if (state.gameType === 'cabo' && state.phase === 'playing') return 'cabo';
  if (state.gameType === 'badam' && state.canPass && !settings.autoPass) return 'badam-pass';
  return null;
}

function renderPanel(state, force = false) {
  const panel = byId('panel');
  const mode = panelMode(state);
  maybeAutoPass(state);
  if (!mode) {
    panel.classList.add('hidden');
    panel.dataset.key = '';
    return;
  }
  const key = `${mode}|${state.roundNumber}|${JSON.stringify(state.bids)}|${(state.auction || []).length}|${passSelection.join(',')}|${caboSelection.join(',')}|${pullPick}|${bridgeLevel}|${(state.pullLog || []).length}|${state.pull ? `${state.pull.step}${state.pull.choices}` : ''}|${state.myTotal}|${JSON.stringify(state.discard)}|${JSON.stringify(state.hint)}|${force}`;
  if (panel.dataset.key === key) return;
  panel.dataset.key = key;
  const builders = {
    'bid-judgement': judgementBidPanel,
    'bid-spades': spadesBidPanel,
    'bid-bridge': bridgeBidPanel,
    trump: trumpPanel,
    pass: passPanel,
    pull: pullPanel,
    cabo: caboPanel,
    'badam-pass': () => `<div class="panel-head"><h3>No card fits</h3></div><p class="panel-context">None of your cards can go on the layout right now.</p><div class="choice-row"><button class="btn btn-primary btn-lg" type="button" data-act="pass">Pass</button></div>`,
  };
  const timed = !['cabo', 'badam-pass'].includes(mode) && state.turnDeadlineTs;
  panel.innerHTML = builders[mode](state) + (timed ? '<div class="panel-timer"><span data-timer-fill></span></div>' : '');
  panel.classList.remove('hidden');
  tickPanel(state);
}

function tickPanel(state) {
  const panel = byId('panel');
  if (panel.classList.contains('hidden')) return;
  const limit = state.turnDurationMs || 60000;
  const remain = state.turnDeadlineTs ? Math.max(0, state.turnDeadlineTs - Date.now()) : limit;
  const fill = panel.querySelector('[data-timer-fill]');
  if (fill) fill.style.width = `${(remain / limit) * 100}%`;
  const secs = panel.querySelector('[data-secs]');
  if (secs) secs.textContent = state.turnDeadlineTs ? `${Math.ceil(remain / 1000)}s` : '';
}

function othersBids(state) {
  const bids = state.bids || [];
  return seatList(state).filter((s) => s !== mySeat).map((s) => {
    const who = !isSolo(state.gameType) && s === (mySeat + 2) % 4 ? `${shortName(state, s)} (partner)` : shortName(state, s);
    const b = bids[s];
    return `${escapeHTML(who)} <b>${b === null || b === undefined ? '–' : bidText(state, b)}</b>`;
  }).join(' · ');
}

const head = (title) => `<div class="panel-head"><h3>${title}</h3><span class="secs" data-secs></span></div>`;

function judgementBidPanel(state) {
  const hint = state.hint && state.hint.bid;
  const chips = [];
  for (let b = 6; b <= 13; b++) chips.push(`<button type="button" class="choice${hint === b ? ' suggested' : ''}" data-bid="${b}">${b}</button>`);
  return `${head('Your bid')}<p class="panel-context">How many of the 13 tricks can your pair take? ${othersBids(state)}</p>
    <div class="choice-row">${chips.join('')}</div>
    <div class="panel-foot"><span>${hint ? 'Green outline: what an AI player would bid.' : 'The higher pair total calls trump.'}</span></div>`;
}

function spadesBidPanel(state) {
  const hint = state.hint ? state.hint.bid : undefined;
  const partnerBid = (state.bids || [])[(mySeat + 2) % 4];
  const chips = [];
  for (let b = 0; b <= 13; b++) chips.push(`<button type="button" class="choice${b === 0 ? ' wide' : ''}${hint === b ? ' suggested' : ''}" data-bid="${b}" aria-label="${b === 0 ? 'Nil: take no tricks' : `Bid ${b}`}">${b === 0 ? 'Nil' : b}</button>`);
  let note = 'Your bid adds to your partner\'s.';
  if (partnerBid === 0) note = 'Your partner bid Nil, so your bid is the pair\'s whole contract.';
  else if (typeof partnerBid === 'number') note = `Your partner bid ${partnerBid}.`;
  return `${head('Your bid')}<p class="panel-context">How many tricks will you take? ${note} ${othersBids(state)}</p>
    <div class="choice-row">${chips.join('')}</div>
    <div class="panel-foot"><span>Nil: +100 if you take none, −100 if you take any.</span></div>`;
}

function auctionTableHTML(state, maxRows = 6) {
  const order = [1, 2, 3, 0];
  const cells = [];
  for (let i = 0; i < order.indexOf(state.dealerSeat); i++) cells.push('<td></td>');
  for (const { call } of state.auction || []) cells.push(`<td>${callHTML(call)}</td>`);
  if (state.phase === 'bidding') cells.push('<td class="auc-next">?</td>');
  const rows = [];
  for (let i = 0; i < cells.length; i += 4) rows.push(`<tr>${cells.slice(i, i + 4).join('')}</tr>`);
  const headRow = order.map((s) => `<th class="${s % 2 === myTeam() ? 'auc-us' : ''}">${escapeHTML(shortName(state, s, 7))}${s === state.dealerSeat ? ' (D)' : ''}</th>`).join('');
  return `<table class="auction"><thead><tr>${headRow}</tr></thead><tbody>${rows.slice(-maxRows).join('')}</tbody></table>`;
}

function bridgeBidPanel(state) {
  const legal = new Set(state.legalCalls || []);
  const hint = state.hint ? state.hint.bid : undefined;
  const levels = [1, 2, 3, 4, 5, 6, 7].filter((l) => STRAINS.some((s) => legal.has(`${l}${s}`)));
  if (bridgeLevel && !levels.includes(bridgeLevel)) bridgeLevel = null;
  const levelRow = levels.map((l) => `<button type="button" class="choice${bridgeLevel === l ? ' selected' : ''}${hint && hint[0] === String(l) && /^[1-7]/.test(hint) ? ' suggested' : ''}" data-level="${l}">${l}</button>`).join('');
  const strainRow = bridgeLevel
    ? STRAINS.map((s) => {
      const call = `${bridgeLevel}${s}`;
      return `<button type="button" class="choice wide${hint === call ? ' suggested' : ''}" data-call="${call}"${legal.has(call) ? '' : ' disabled'} aria-label="${bridgeLevel} ${s === 'N' ? 'no trump' : SUIT_NAMES[STRAIN_SUIT[s]]}">${bridgeLevel}${strainHTML(s)}</button>`;
    }).join('')
    : '<span class="muted small">Pick a level, then a suit or no trump.</span>';
  const specials = [['P', 'Pass', 'pass'], ['X', 'Double', 'dbl'], ['XX', 'Redouble', 'dbl']]
    .filter(([c]) => c === 'P' || legal.has(c))
    .map(([c, label, cls]) => `<button type="button" class="choice wide ${cls}${hint === c ? ' suggested' : ''}" data-call="${c}">${label}</button>`).join('');
  const v = state.vulnerable || [false, false];
  const vul = v[0] && v[1] ? 'Both vulnerable' : !v[0] && !v[1] ? 'Nobody vulnerable' : `${teamName(state, v[0] ? 0 : 1)} vulnerable`;
  return `${head('Your call')}${auctionTableHTML(state, 3)}
    <div class="choice-row" style="margin-top:10px">${specials}</div>
    <div class="choice-row" style="margin-top:8px">${levelRow}</div>
    <div class="choice-row" style="margin-top:8px">${strainRow}</div>
    <div class="panel-foot"><span>${escapeHTML(vul)}${hint ? ` · An AI player would call ${callHTML(hint)}` : ''}</span></div>`;
}

function trumpPanel(state) {
  const hand = state.hands[mySeat] || [];
  const hint = state.hint && state.hint.trump;
  const options = SUITS_ORDER.map((suit) => {
    const count = hand.filter((c) => c.suit === suit).length;
    return `<button type="button" class="choice suit-choice${hint === suit ? ' suggested' : ''}" data-suit="${suit}">${suitHTML(suit)}<span>${SUIT_NAMES[suit]}</span><small>${plural(count, 'card')}</small></button>`;
  }).join('');
  const bids = state.bids || [];
  const context = state.gameType === 'teendopaanch'
    ? 'You need 5 tricks this deal. Five more cards come after you call.'
    : `Your pair needs ${Math.max(bids[mySeat] || 0, bids[(mySeat + 2) % 4] || 0)} tricks. Pick the suit you're strongest in.`;
  return `${head('Call trump')}<p class="panel-context">${context}</p><div class="choice-row">${options}</div>`;
}

function passPanel(state) {
  const n = passSelection.length;
  const hint = state.hint && state.hint.pass;
  return `${head(`Pass three cards ${PASS_WORDS[state.passDirection] || ''}`)}
    <p class="panel-context">To <b>${escapeHTML(seatName(state, state.passTargetSeat))}</b>. Tap cards in your hand to pick them. Good passes: the Q♠, high spades without it, high hearts, or a short suit.</p>
    <div class="choice-row">
      <button type="button" class="btn btn-primary" data-act="pass-cards"${n === 3 ? '' : ' disabled'}>${n === 3 ? 'Pass these three' : `Pick ${3 - n} more`}</button>
      ${hint ? '<button type="button" class="btn btn-quiet" data-act="pass-hint">Use the suggestion</button>' : ''}
    </div>`;
}

function pullPanel(state) {
  const p = state.pull;
  const left = Object.entries(state.owedCounts || {}).filter(([k]) => Number(k.split('>')[0]) === mySeat).reduce((a, [, n]) => a + n, 0);
  const who = `<b>${escapeHTML(seatName(state, p.to))}</b>`;
  const more = left > 1 ? ` (${left} pulls to go)` : '';
  if (p.step === 'take') {
    const backs = Array.from({ length: p.choices }, (_, i) => `<button type="button" class="card back pull-back" data-pull-index="${i}" aria-label="Draw card ${i + 1} of ${p.choices}"></button>`).join('');
    return `${head(`Draw a card from ${escapeHTML(seatName(state, p.to))}`)}
      <p class="panel-context">You beat your target last deal${more}. Their cards are shuffled face down: pick any one. It's luck of the draw.</p>
      <div class="pull-row">${backs}</div>`;
  }
  const pick = pullPick ? cardFromId(pullPick) : null;
  const taken = p.taken ? `You drew the <b>${cardText(p.taken)}</b>. ` : '';
  return `${head(`Give ${escapeHTML(seatName(state, p.to))} a card`)}
    <p class="panel-context">${taken}Now give ${who} any card from your hand: your weakest, usually.</p>
    <div class="choice-row"><button type="button" class="btn btn-primary" data-act="give"${pick ? '' : ' disabled'}>${pick ? `Give ${cardText(pick)}` : 'Tap a card in your hand'}</button></div>`;
}

// Cabo: two steps, then the call.
function caboSelected(state) {
  const hand = (state.hands[mySeat] || []).filter((c) => !c.hidden);
  return caboSelection.map((id) => hand.find((c) => cid(c) === id)).filter(Boolean);
}

function caboCombo(cards) {
  if (!cards.length) return null;
  if (cards.length === 1) return { kind: 'single' };
  if (cards.some((c) => c.rank === 'JK')) return null;
  if (cards.every((c) => c.rank === cards[0].rank)) return { kind: 'set' };
  if (cards.length < 3 || !cards.every((c) => c.suit === cards[0].suit)) return null;
  const vals = cards.map((c) => BADAM_ORD[c.rank]).sort((x, y) => x - y);
  for (let i = 1; i < vals.length; i++) if (vals[i] !== vals[i - 1] + 1) return null;
  return { kind: 'run' };
}

function caboPanel(state) {
  const selected = caboSelected(state);
  const combo = caboCombo(selected);
  const keepsOne = selected.length < (state.hands[mySeat] || []).length;
  const pts = selected.reduce((a, c) => a + caboPoints(c), 0);
  let step1;
  if (!selected.length) step1 = 'Pick cards to discard: one card, a set, or a run of 3+ in one suit';
  else if (!combo) step1 = selected.some((c) => c.rank === 'JK') ? 'A joker can only be discarded on its own' : 'Those don\'t go together: a set is one rank, a run is 3+ in a row in one suit';
  else if (!keepsOne) step1 = 'Keep at least one card';
  else step1 = `${combo.kind === 'single' ? 'One card' : combo.kind === 'set' ? `A set of ${selected.length}` : `A run of ${selected.length}`}: −${pts}`;
  const ok = combo && keepsOne;
  return `<div class="tray">
    <div class="tray-total"><b>${state.myTotal}</b><span>your hand</span></div>
    <div class="tray-steps">
      <div class="tray-step ${ok ? 'done' : 'now'}"><i>${ok ? '✓' : '1'}</i><span>${step1}</span></div>
      <div class="tray-step ${ok ? 'now' : ''}"><i>2</i><span>${ok ? 'Now draw: tap the deck, or a highlighted discard' : 'Then draw from the deck or the last discard'}</span></div>
    </div>
    <button type="button" class="btn-cabo" data-act="cabo"${state.canCabo ? '' : ' disabled'} title="${state.canCabo ? 'Call when you think your hand is the lowest' : `Call with ${state.callLimit} or less`}">Cabo!</button>
  </div>`;
}

function takeFromPile(take) {
  const state = lastState;
  if (!state || !caboTurn(state)) return;
  const selected = caboSelected(state);
  if (!caboCombo(selected)) return showToast('First pick the cards to discard from your hand.');
  const cardIds = caboSelection.slice();
  const rects = cardIds.map((id) => byId('hand').querySelector(`[data-id="${id}"]`)).filter(Boolean).map((el) => el.getBoundingClientRect());
  if (rects[0]) lastMyPlay = { id: cardIds[0], rect: rects[0] };
  caboSelection = [];
  playSfx('card');
  sendAction({ type: 'discard', cardIds, take });
}

function sendAction(action) {
  socket.emit('gameAction', action, (res) => res && res.error && showToast(res.error));
}

function maybeAutoPass(state) {
  if (!(state.gameType === 'badam' && state.canPass && settings.autoPass && isMyAction(state))) return;
  const key = `${state.roundNumber}|${(state.history || []).length}`;
  if (autoPassKey === key) return;
  autoPassKey = key;
  setTimeout(() => {
    if (lastState && lastState.canPass && `${lastState.roundNumber}|${(lastState.history || []).length}` === key) sendAction({ type: 'pass' });
  }, 1100);
}

byId('panel').addEventListener('click', (e) => {
  const state = lastState;
  if (!state) return;
  const t = (sel) => e.target.closest(sel);
  const done = (res) => res && res.error && showToast(res.error);
  if (t('[data-bid]')) {
    byId('panel').classList.add('hidden');
    socket.emit('placeBid', { bid: Number(t('[data-bid]').dataset.bid) }, done);
  } else if (t('[data-level]')) {
    bridgeLevel = Number(t('[data-level]').dataset.level);
    renderPanel(state);
  } else if (t('[data-call]') && !t('[data-call]').disabled) {
    bridgeLevel = null;
    byId('panel').classList.add('hidden');
    socket.emit('placeBid', { bid: t('[data-call]').dataset.call }, done);
  } else if (t('[data-suit]')) {
    byId('panel').classList.add('hidden');
    if (state.gameType === 'teendopaanch') sendAction({ type: 'trump', suit: t('[data-suit]').dataset.suit });
    else socket.emit('chooseTrump', { suit: t('[data-suit]').dataset.suit }, done);
  } else if (t('[data-act="pass-hint"]') && state.hint && state.hint.pass) {
    passSelection = [...state.hint.pass];
    renderHand(state);
    renderPanel(state);
  } else if (t('[data-act="pass-cards"]') && passSelection.length === 3 && !passSent) {
    passSent = true;
    playSfx('card');
    socket.emit('passCards', { cardIds: [...passSelection] }, (res) => {
      if (res && res.error) {
        passSent = false;
        showToast(res.error);
      }
      if (lastState) renderTable(lastState);
    });
    renderTable(state);
  } else if (t('[data-pull-index]')) {
    const el = t('[data-pull-index]');
    playSfx('card');
    lastPullRect = el.getBoundingClientRect();
    byId('panel').classList.add('hidden');
    sendAction({ type: 'pull', index: Number(el.dataset.pullIndex) });
  } else if (t('[data-act="give"]') && pullPick) {
    const cardId = pullPick;
    const el = byId('hand').querySelector(`[data-id="${cardId}"]`);
    lastGiveRect = el ? el.getBoundingClientRect() : null;
    pullPick = null;
    playSfx('card');
    sendAction({ type: 'give', cardId });
  } else if (t('[data-act="cabo"]') && !t('[data-act="cabo"]').disabled) {
    caboSelection = [];
    sendAction({ type: 'cabo' });
  } else if (t('[data-act="pass"]')) {
    sendAction({ type: 'pass' });
  }
});

// ═══════════════════════════════════════════════════════════ SIDE PANEL
function progressRow(label, tag, value, target, unit, mine) {
  const pct = target ? Math.min(100, Math.round((value / target) * 100)) : 0;
  return `<div class="pr-row${mine ? ' mine' : ''}"><div class="pr-top"><span class="pr-name">${escapeHTML(label)}${tag ? ` <span class="tag">${tag}</span>` : ''}</span><span class="pr-value">${value} / ${target} ${unit}</span></div>
    <div class="pr-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${target}" aria-valuenow="${value}" aria-label="${escapeHTML(label)}"><span style="width:${pct}%"></span></div></div>`;
}
const textRow = (label, valueHTML, mine) => `<div class="pr-row${mine ? ' mine' : ''}"><div class="pr-top"><span class="pr-name">${escapeHTML(label)}</span><span class="pr-value">${valueHTML}</span></div></div>`;

function renderSide(state) {
  // Scores
  let html;
  if (isSolo(state.gameType)) {
    const scores = state.scores || seatList(state).map(() => 0);
    const order = soloStandings(state);
    const best = scores[order[0]];
    const someoneLeads = scores.some((v) => v !== best);
    html = order.map((s) => `<div class="sb-row${s === mySeat ? ' mine' : ''}">${avatarHTML(avatarOf(state, s), 'av-sm')}
      <span class="sb-name">${escapeHTML(seatName(state, s))}${someoneLeads && scores[s] === best ? ` <span class="sb-lead">${Art.icon('crown')}</span>` : ''}</span>
      <span class="sb-score">${scores[s]}</span></div>`).join('');
  } else {
    const scores = teamScores(state);
    // Judgement is won by the first pair to a number of rounds: show those as pips.
    const clinch = state.gameType === 'judgement' ? state.maxRoundWinsToClinch || Math.floor(state.totalRounds / 2) + 1 : 0;
    const pips = (n) => (clinch && clinch <= 8 ? `<span class="sb-pips" aria-hidden="true">${Array.from({ length: clinch }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>` : '');
    html = [myTeam(), 1 - myTeam()].map((t) => `<div class="sb-row ${t === myTeam() ? 'us' : 'them'}">
      <span class="sb-avs">${avatarHTML(avatarOf(state, t))}${avatarHTML(avatarOf(state, t + 2))}</span>
      <span class="sb-name">${escapeHTML(teamName(state, t))}${pips(scores[t])}</span><span class="sb-score">${scores[t]}</span></div>`).join('');
  }
  const goals = {
    judgement: `Rounds won · first to ${state.maxRoundWinsToClinch || Math.floor(state.totalRounds / 2) + 1} wins`,
    dehla: `Rounds won · most after ${state.totalRounds} rounds wins`,
    spades: `Points · first to ${state.targetScore} wins`,
    bridge: `Points · most after ${state.totalRounds} deals wins`,
    hearts: `Points · lowest wins when someone reaches ${state.targetScore}`,
    cabo: `Points · lowest wins when someone reaches ${state.targetScore}`,
    badam: `Penalty points · lowest after ${state.totalRounds} deals wins`,
    teendopaanch: `Tricks over target · highest after ${state.totalRounds} deals wins`,
  };
  byId('scoreGoal').textContent = goals[state.gameType] || '';
  byId('scoreBoard').innerHTML = html;

  // This round
  const tr = trumpInfo(state);
  const trumpTag = tr && !tr.pending && tr.suit && state.gameType !== 'hearts'
    ? `<span class="rt-trump">${tr.text ? `${tr.text} ` : ''}${inkPip(tr.suit, '14px')} ${state.gameType === 'bridge' ? '' : t('trump')}</span>` : '';
  byId('roundTitle').innerHTML = `<span>${escapeHTML(roundLabel(state))}</span>${trumpTag}`;
  byId('roundInfo').innerHTML = roundInfoHTML(state);
}

function roundInfoHTML(state) {
  const us = myTeam();
  switch (state.gameType) {
    case 'judgement': {
      if (state.contractTarget) {
        const c = state.contractTeam;
        const d = state.defenderTeam;
        return progressRow(teamName(state, c), 'called trump', teamTricks(state, c), state.contractTarget, 'tricks', c === us)
          + progressRow(teamName(state, d), 'defending', teamTricks(state, d), state.defenderTarget, 'tricks', d === us)
          + '<p class="rc-note">First pair to reach its target wins the round.</p>';
      }
      const bids = state.bids || [];
      return [0, 1].map((t) => {
        const made = [t, t + 2].map((s) => bids[s]).filter((b) => b !== null && b !== undefined);
        return textRow(teamName(state, t), made.length ? `bid ${made.join(' + ')}` : 'no bids yet', t === us);
      }).join('') + '<p class="rc-note">Each player bids 6–13; the higher pair total calls trump.</p>';
    }
    case 'dehla': {
      const tens = state.teamTensCaptured || [0, 0];
      const slots = [...Array(tens[us]).fill('us'), ...Array(tens[1 - us]).fill('them')];
      while (slots.length < 4) slots.push('');
      return `<div class="tens">${slots.map((c) => `<span class="${c}">10</span>`).join('')}</div>`
        + progressRow(teamName(state, us), '', tens[us], 3, 'tens', true) + progressRow(teamName(state, 1 - us), '', tens[1 - us], 3, 'tens', false)
        + '<p class="rc-note">Capture three of the four 10s to win the round. Two each is a draw.</p>';
    }
    case 'spades': {
      const bids = state.bids || [];
      const bags = state.teamBags || [0, 0];
      if (state.phase === 'bidding') {
        return [0, 1].map((t) => textRow(teamName(state, t), [t, t + 2].filter((s) => bids[s] !== null && bids[s] !== undefined).map((s) => `${escapeHTML(shortName(state, s))} ${bidText(state, bids[s])}`).join(' · ') || 'no bids yet', t === us)).join('')
          + `<p class="rc-note">Bags: ${bags[us]} for you, ${bags[1 - us]} for them. Ten bags cost 100.</p>`;
      }
      return [us, 1 - us].map((t) => {
        const contractSeats = [t, t + 2].filter((s) => bids[s] !== 0);
        const took = contractSeats.reduce((a, s) => a + (state.tricks[s] || 0), 0);
        const target = (state.teamBids || [])[t] ?? 0;
        const nils = [t, t + 2].filter((s) => bids[s] === 0).map((s) => `${escapeHTML(shortName(state, s))} Nil ${(state.tricks[s] || 0) === 0 ? 'safe' : 'broken'}`).join(', ');
        return progressRow(teamName(state, t), nils, took, target, 'tricks', t === us);
      }).join('') + `<p class="rc-note">Bags: ${bags[us]} for you, ${bags[1 - us]} for them. Ten bags cost 100.</p>`;
    }
    case 'hearts': {
      const hp = state.handPoints || [];
      return seatList(state).map((s) => textRow(seatName(state, s), `${plural(hp[s] || 0, 'point')}`, s === mySeat)).join('')
        + '<p class="rc-note">Hearts are 1 point each, the Q♠ is 13. Take all 26 to shoot the moon.</p>';
    }
    case 'bridge': {
      const v = state.vulnerable || [false, false];
      const vul = v[0] && v[1] ? 'Both sides vulnerable' : !v[0] && !v[1] ? 'Nobody vulnerable' : `${teamName(state, v[0] ? 0 : 1)} vulnerable`;
      if (!state.contract || state.phase === 'bidding') return `${auctionTableHTML(state)}<p class="rc-note">${escapeHTML(vul)}.</p>`;
      const c = state.contract;
      const decl = c.declarer % 2;
      const need = c.level + 6;
      return progressRow(teamName(state, decl), 'declaring', teamTricks(state, decl), need, 'tricks', decl === us)
        + progressRow(teamName(state, 1 - decl), 'defending', teamTricks(state, 1 - decl), 14 - need, 'to defeat', decl !== us)
        + `<p class="rc-note">${escapeHTML(vul)}.</p>`;
    }
    case 'badam': {
      const counts = state.handCounts || [];
      return seatList(state).map((s) => textRow(seatName(state, s), plural(counts[s] || 0, 'card'), s === mySeat)).join('')
        + '<p class="rc-note">Cards left when someone goes out count against you (A = 1 … K = 13).</p>';
    }
    case 'cabo': {
      const counts = state.handCounts || [];
      return seatList(state).map((s) => textRow(seatName(state, s), `${plural(counts[s] || 0, 'card')}${s === mySeat && state.myTotal !== null ? ` · ${state.myTotal}` : ''}`, s === mySeat)).join('')
        + `<p class="rc-note">A = 1, J/Q/K = 10, jokers 0. Call with ${state.callLimit} or less. Caught calling: +${state.penalty}.</p>`;
    }
    case 'teendopaanch': {
      const targets = state.targets || [];
      return seatList(state).map((s) => progressRow(seatName(state, s), `needs ${targets[s]}`, state.tricks[s] || 0, targets[s], 'tricks', s === mySeat)).join('')
        + '<p class="rc-note">Each trick over your target lets you pull a card next deal.</p>';
    }
    default: return '';
  }
}

byId('btnScores').addEventListener('click', () => {
  const open = byId('side').classList.toggle('open');
  byId('btnScores').setAttribute('aria-expanded', String(open));
});
byId('btnSideClose').addEventListener('click', () => byId('side').classList.remove('open'));
byId('btnLeaveGame').addEventListener('click', () => leaveTable({ confirmFirst: true }));

// ═══════════════════════════════════════════════════════════ WHAT HAPPENED
function handleTransitions(prev, next) {
  const newRound = !prev || prev.phase === 'waiting' || prev.phase === 'game_over' || prev.roundNumber !== next.roundNumber;
  if (newRound) {
    passSelection = [];
    passSent = false;
    caboSelection = [];
    pullPick = null;
    bridgeLevel = null;
    readySent = false;
    prevCenterIds = new Set();
    if (['bidding', 'playing', 'passing', 'trump_selection'].includes(next.phase)) {
      addLog(next, null, `<b>${roundWord(next.gameType)} ${next.roundNumber}</b> dealt`);
      setTimeout(() => dealAnimation(next), 60);
    }
  }
  if (!prev) return;

  // Trick games: each card played, and the trick's winner.
  const before = (prev.currentTrick || []).length;
  const after = (next.currentTrick || []).length;
  if (!newRound && after > before) {
    for (const t of next.currentTrick.slice(before)) {
      if (t.seat !== mySeat) playSfx('cardOther');
    }
  }
  if (next.phase === 'trick_pause' && prev.phase !== 'trick_pause' && next.lastTrickWinner !== null && next.lastTrickWinner !== undefined) {
    const w = next.lastTrickWinner;
    const cards = (next.currentTrick || []).map((t) => cardText(t.card)).join(' ');
    addLog(next, w, `<b>${escapeHTML(seatName(next, w))}</b> ${w === mySeat ? 'take' : 'takes'} the trick · ${cards}`, `${seatName(next, w)} takes the trick`);
  }

  // Bids (Judgement, Spades)
  if (next.bids && prev.bids && !newRound) {
    for (let s = 0; s < next.players.length; s++) {
      const was = prev.bids[s];
      const now = next.bids[s];
      if ((was === null || was === undefined) && now !== null && now !== undefined) {
        showBubble(s, `Bid ${bidText(next, now)}`);
        addLog(next, s, `<b>${escapeHTML(seatName(next, s))}</b> ${s === mySeat ? 'bid' : 'bids'} ${bidText(next, now)}`, `${seatName(next, s)} bids ${bidText(next, now)}`);
      }
    }
  }
  if (next.gameType === 'judgement' && prev.phase === 'trump_selection' && next.phase === 'playing') {
    addLog(next, next.trumpChooserSeat, `<b>${escapeHTML(seatName(next, next.trumpChooserSeat))}</b> called ${suitHTML(next.trumpSuit, true)}`);
    showBubble(next.trumpChooserSeat, `${suitHTML(next.trumpSuit)} trump`);
  }
  if (next.gameType === 'dehla' && !prev.trumpSuit && next.trumpSuit) addLog(next, null, `Trump is now ${suitHTML(next.trumpSuit, true)}`);
  if (next.gameType === 'spades' && !newRound && !prev.spadesBroken && next.spadesBroken) addLog(next, null, `${suitHTML('spades', true)} are broken`);
  if (next.gameType === 'hearts' && !newRound) {
    if (!prev.heartsBroken && next.heartsBroken) addLog(next, null, `${suitHTML('hearts', true)} are broken`);
    if (prev.phase === 'passing' && next.phase === 'playing' && (next.receivedCards || []).length) {
      const from = (mySeat + next.players.length - ({ left: 1, right: 3, across: 2 }[prev.passDirection] || 0)) % next.players.length;
      showToast(`${seatName(next, from)} passed you three cards (marked New).`, 3200);
    }
  }
  if (next.gameType === 'bridge') {
    const pa = prev.auction || [];
    const na = next.auction || [];
    if (!newRound && na.length > pa.length) {
      for (const { seat, call } of na.slice(pa.length)) {
        showBubble(seat, callHTML(call));
        addLog(next, seat, `<b>${escapeHTML(seatName(next, seat))}</b>: ${callHTML(call)}`);
      }
    }
    if (prev.phase === 'bidding' && next.phase === 'bidding_pause' && next.contract) {
      const c = next.contract;
      addLog(next, c.declarer, `Contract <b>${contractHTML(c)}</b> by ${escapeHTML(seatName(next, c.declarer))}: needs ${c.level + 6} tricks`);
    }
    if (prev.dummySeat === null && next.dummySeat !== null && next.dummySeat !== undefined) {
      if (next.declarerSeat === mySeat) showToast('The dummy is face up. You play its cards too: tap them when it\'s the dummy\'s turn.', 4200);
      else if (next.dummySeat === mySeat) showToast('You\'re the dummy this deal. Your partner plays your cards.', 4200);
    }
  }
  if (next.gameType === 'badam' && !newRound) {
    const moves = next.history || [];
    for (const m of moves.slice((prev.history || []).length)) {
      if (m.type === 'pass') {
        showBubble(m.seat, 'Pass', 1500);
        addLog(next, m.seat, `<b>${escapeHTML(seatName(next, m.seat))}</b> ${m.seat === mySeat ? 'pass' : 'passes'}`);
      } else {
        if (m.seat !== mySeat) playSfx('cardOther');
        addLog(next, m.seat, `<b>${escapeHTML(seatName(next, m.seat))}</b> ${m.seat === mySeat ? 'play' : 'plays'} ${cardText(m.card)}`);
      }
    }
  }
  if (next.gameType === 'cabo' && next.lastMove && JSON.stringify(next.lastMove) !== JSON.stringify(prev.lastMove) && next.lastMove.type === 'discard') {
    const m = next.lastMove;
    const took = m.took === 'deck' ? (m.drew ? `drew ${cardText(m.drew)}` : 'drew from the deck') : `took ${cardText(m.took)}`;
    if (m.seat !== mySeat) playSfx('cardOther');
    showBubble(m.seat, `${m.discarded.map(cardText).join(' ')}`, 2200);
    addLog(next, m.seat, `<b>${escapeHTML(seatName(next, m.seat))}</b> ${m.seat === mySeat ? 'discarded' : 'discards'} ${m.discarded.map(cardText).join(' ')}, ${took}`);
  }
  if (next.gameType === 'cabo' && prev.phase === 'playing' && next.phase !== 'playing' && next.lastRoundSummary) {
    const c = next.lastRoundSummary.caller;
    showBubble(c, 'Cabo!', 2600);
    addLog(next, c, `<b>${escapeHTML(seatName(next, c))}</b> ${c === mySeat ? 'call' : 'calls'} Cabo`);
  }
  if (next.gameType === 'teendopaanch') {
    if (prev.phase === 'trump_selection' && next.trumpSuit && !prev.trumpSuit) {
      showBubble(next.trumpCallerSeat, `${suitHTML(next.trumpSuit)} trump`);
      addLog(next, next.trumpCallerSeat, `<b>${escapeHTML(seatName(next, next.trumpCallerSeat))}</b> called ${suitHTML(next.trumpSuit, true)}`);
    }
    // A pull: the card drawn blind flies to the puller, then the card given flies back.
    const pp = prev.pull;
    const np = next.pull;
    if (pp && np && pp.step === 'take' && np.step === 'give' && pp.from === np.from && pp.to === np.to) {
      flyCard(np.to, np.from, np.from === mySeat ? np.taken : null, np.from === mySeat ? lastPullRect : null);
      if (np.from !== mySeat) showBubble(np.from, 'Drew a card', 1600);
      lastPullRect = null;
    }
    const log = next.pullLog || [];
    for (const p of log.slice((prev.pullLog || []).length)) {
      const knows = p.from === mySeat || p.to === mySeat;
      flyCard(p.from, p.to, knows ? p.gave : null, p.from === mySeat ? lastGiveRect : null);
      if (p.from === mySeat) lastGiveRect = null;
      if (p.gave && p.from === mySeat) {
        addLog(next, mySeat, `You drew ${cardText(p.took)} from ${escapeHTML(seatName(next, p.to))} and gave ${cardText(p.gave)}`, `You gave the ${cardName(p.gave)}`);
      } else if (p.gave && p.to === mySeat) {
        showToast(`${seatName(next, p.from)} drew your ${cardName(p.took)} and gave you the ${cardName(p.gave)}.`, 3800);
        addLog(next, p.from, `<b>${escapeHTML(seatName(next, p.from))}</b> drew your ${cardText(p.took)}, gave you ${cardText(p.gave)}`);
      } else {
        addLog(next, p.from, `<b>${escapeHTML(seatName(next, p.from))}</b> pulls a card from ${escapeHTML(seatName(next, p.to))} and gives one back`);
      }
    }
  }

  if (!newRound && !['spades', 'hearts'].includes(next.gameType)) {
    const was = trumpInfo(prev);
    const now = trumpInfo(next);
    if (now && !now.pending && (!was || was.pending)) revealTrump(next, now);
  }

  if (prev.phase !== 'round_end' && next.phase === 'round_end') playSfx('roundOver');

  // Your turn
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

// ─── The deal: cards fly from the dealer to every seat ──────────────────────
function dealAnimation(state) {
  if (reducedMotion.matches || currentScreen !== 'table') return;
  const layer = byId('reactionsLayer');
  const n = state.players.length;
  const dealer = state.dealerSeat ?? 0;
  const from = seatRect(dealer) || byId('felt').getBoundingClientRect();
  const handRect = byId('hand').getBoundingClientRect();
  const fx = from.left + from.width / 2;
  const fy = from.top + from.height / 2;
  playSfx('deal');
  let i = 0;
  for (let round = 0; round < 3; round++) {
    for (let k = 1; k <= n; k++) {
      const seat = (dealer + k) % n;
      const target = seat === mySeat ? handRect : seatRect(seat);
      if (!target) continue;
      const tx = target.left + target.width / 2;
      const ty = target.top + target.height / 2;
      const card = document.createElement('div');
      card.className = 'card back';
      card.style.cssText = `position:fixed;left:${fx - 20}px;top:${fy - 28}px;width:40px;z-index:75;`;
      layer.appendChild(card);
      card.animate([
        { transform: 'translate(0,0) rotate(0deg)', opacity: 0 },
        { opacity: 1, offset: 0.15 },
        { transform: `translate(${tx - fx}px, ${ty - fy}px) rotate(${(seat * 37) % 40 - 20}deg)`, opacity: 0.9 },
      ], { duration: 420, delay: i * 55, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' });
      setTimeout(() => card.remove(), 520 + i * 55);
      i++;
    }
  }
  const hand = byId('hand');
  hand.animate([{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: i * 55, fill: 'backwards', easing: 'ease-out' });
}

/** One card flies from one seat to another (your seat means your hand), face up if
 * you are allowed to see it. `fromRect` overrides where it starts. */
function flyCard(fromSeat, toSeat, face = null, fromRect = null) {
  if (currentScreen !== 'table') return;
  playSfx('cardOther');
  if (reducedMotion.matches) return;
  const rectOf = (seat) => (seat === mySeat ? byId('hand').getBoundingClientRect() : seatRect(seat));
  const a = fromRect || rectOf(fromSeat);
  const b = rectOf(toSeat);
  if (!a || !b) return;
  const w = 54;
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  const card = document.createElement('div');
  card.className = `card fly-card${face ? '' : ' back'}`;
  if (face) card.innerHTML = Art.card(face, true);
  card.style.cssText = `position:fixed;left:${ax - w / 2}px;top:${ay - w * 0.7}px;width:${w}px;z-index:75;`;
  byId('reactionsLayer').appendChild(card);
  const dx = b.left + b.width / 2 - ax;
  const dy = b.top + b.height / 2 - ay;
  card.animate([
    { transform: 'translate(0, 0) scale(0.9) rotate(0deg)', opacity: 0 },
    { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 40}px) scale(1.15) rotate(${dx > 0 ? 8 : -8}deg)`, opacity: 1, offset: 0.45 },
    { transform: `translate(${dx}px, ${dy}px) scale(0.85) rotate(0deg)`, opacity: 0.2 },
  ], { duration: 900, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' });
  setTimeout(() => card.remove(), 950);
}

// ═══════════════════════════════════════════════════════════ RESULTS
const signed = (n) => (n > 0 ? `+${n}` : String(n));

function resRow({ av, avs, title, sub, value, delta, good, mine, win, cards }) {
  const avHTML = avs ? `<span class="sb-avs">${avs.map((a) => avatarHTML(a)).join('')}</span>` : avatarHTML(av, 'av-md');
  return `<div class="res-row${mine ? ' mine' : ''}${win ? ' win' : ''}">${avHTML}
    <div class="res-main"><strong>${escapeHTML(title)}</strong>${sub ? `<span>${sub}</span>` : ''}${cards && cards.length ? `<div class="res-cards">${cards.map((c) => miniCardHTML(c)).join('')}</div>` : ''}</div>
    <div class="res-num">${value !== undefined ? `<b>${value}</b>` : ''}${delta !== undefined && delta !== null ? `<span class="delta ${good === true ? 'good' : good === false ? 'bad' : ''}">${delta}</span>` : ''}</div></div>`;
}

function roundEndContent(state) {
  const summary = state.lastRoundSummary || {};
  const list = seatList(state);
  const rows = [];
  let title = '';
  let note = '';
  const g = state.gameType;

  if (g === 'hearts') {
    const added = summary.added || state.handPoints || [];
    const totals = summary.scores || state.scores || [];
    if (summary.shooter !== null && summary.shooter !== undefined) title = summary.shooter === mySeat ? 'You shot the moon!' : `${seatName(state, summary.shooter)} shot the moon`;
    else {
      const best = Math.min(...added);
      const who = list.filter((s) => added[s] === best);
      title = who.length === 1 && who[0] === mySeat ? 'Best hand: yours' : `Best hand: ${who.map((s) => seatName(state, s)).join(' & ')}`;
    }
    for (const s of soloStandings(state, totals)) rows.push(resRow({ av: avatarOf(state, s), title: seatName(state, s), sub: added[s] ? `took ${plural(added[s], 'point')}` : 'clean hand', value: totals[s], delta: signed(added[s]), good: added[s] === 0, mine: s === mySeat }));
    note = `The game ends when someone reaches ${state.targetScore}. Lowest score wins.`;
  } else if (g === 'badam') {
    const pen = summary.penalties || [];
    const totals = summary.scores || state.scores || [];
    title = summary.winner === mySeat ? 'You went out first!' : `${seatName(state, summary.winner)} went out first`;
    for (const s of soloStandings(state, totals)) {
      const left = (summary.hands || [])[s] || [];
      rows.push(resRow({ av: avatarOf(state, s), title: seatName(state, s), sub: s === summary.winner ? 'out of cards' : `${plural(left.length, 'card')} left`, cards: left, value: totals[s], delta: signed(pen[s] || 0), good: !pen[s], mine: s === mySeat, win: s === summary.winner }));
    }
    note = `Lowest total after ${plural(state.totalRounds, 'deal')} wins.`;
  } else if (g === 'cabo') {
    const totals = summary.totals || [];
    const added = summary.added || [];
    const scores = summary.scores || state.scores || [];
    const caller = summary.caller;
    const caughtBy = list.filter((s) => s !== caller && totals[s] <= totals[caller]);
    title = summary.success
      ? (caller === mySeat ? `Cabo! You won the deal with ${totals[caller]}` : `${seatName(state, caller)} called Cabo with ${totals[caller]} and won`)
      : `${caller === mySeat ? 'You were' : `${seatName(state, caller)} was`} caught by ${caughtBy.map((s) => seatName(state, s)).join(' & ')}`;
    for (const s of soloStandings(state, scores)) rows.push(resRow({ av: avatarOf(state, s), title: seatName(state, s), sub: `hand ${totals[s]}${s === caller ? ' · called Cabo' : ''}`, cards: (summary.hands || [])[s] || [], value: scores[s], delta: signed(added[s] || 0), good: !added[s], mine: s === mySeat, win: s === caller && summary.success }));
    note = `The game ends when someone reaches ${state.targetScore}. Lowest score wins.`;
  } else if (g === 'teendopaanch') {
    const diffs = summary.diffs || [];
    const totals = summary.scores || state.scores || [];
    const best = Math.max(...diffs);
    const top = list.filter((s) => diffs[s] === best);
    title = best > 0 ? `${top.map((s) => seatName(state, s)).join(' & ')} beat ${top.length === 1 && top[0] === mySeat ? 'your' : 'their'} target` : 'Everyone made their target exactly';
    for (const s of soloStandings(state, totals)) rows.push(resRow({ av: avatarOf(state, s), title: seatName(state, s), sub: `needed ${summary.targets[s]}, took ${summary.tricks[s]}`, value: signed(totals[s]), delta: signed(diffs[s]), good: diffs[s] >= 0, mine: s === mySeat }));
    const owed = {};
    for (const o of summary.owed || []) owed[`${o.from}>${o.to}`] = (owed[`${o.from}>${o.to}`] || 0) + 1;
    const pulls = Object.entries(owed).map(([k, count]) => {
      const [from, to] = k.split('>').map(Number);
      return `${seatName(state, from)} ${from === mySeat ? 'pull' : 'pulls'} ${plural(count, 'card')} from ${seatName(state, to)}`;
    });
    note = pulls.length ? `Next deal: ${pulls.join('; ')}.` : 'No pulls next deal.';
  } else {
    const scores = teamScores(state);
    const us = myTeam();
    const pair = (t) => [avatarOf(state, t), avatarOf(state, t + 2)];
    if (g === 'bridge') {
      if (summary.passedOut || !summary.contract) {
        title = 'Passed out';
        note = 'All four players passed: no score this deal.';
      } else {
        const c = summary.contract;
        const diff = summary.declarerTricks - summary.need;
        title = diff >= 0 ? `${contractPlain(c)} made${diff > 0 ? `, ${plural(diff, 'overtrick')}` : ''}` : `${contractPlain(c)} down ${-diff}`;
        note = `${seatName(state, c.declarer)} needed ${summary.need} and took ${summary.declarerTricks}.`;
      }
      const pts = summary.teamRoundPoints || [0, 0];
      for (const t of [us, 1 - us]) rows.push(resRow({ avs: pair(t), title: teamName(state, t), sub: 'match points', value: scores[t], delta: pts[t] ? signed(pts[t]) : '0', good: pts[t] > 0 ? true : null, mine: t === us }));
    } else {
      const winner = summary.roundWinnerTeam;
      const word = roundWord(g).toLowerCase();
      title = winner === null || winner === undefined ? `${roundWord(g)} drawn` : `${teamName(state, winner).replace(/^You & /, 'You and ')} won the ${word}`;
      for (const t of [us, 1 - us]) {
        let sub = '';
        let delta;
        let good = null;
        if (g === 'spades') {
          const r = (summary.teams || [])[t];
          if (r) {
            const nils = r.nils.map((x) => `${shortName(state, x.seat)} Nil ${x.made ? 'made' : 'broken'}`).join(', ');
            sub = [r.contract ? `bid ${r.contract}, took ${r.made}` : '', nils, r.bags ? plural(r.bags, 'bag') : '', r.bagPenalty ? '−100 for 10 bags' : ''].filter(Boolean).join(' · ');
            delta = signed(r.points);
            good = r.points >= 0;
          }
        } else if (g === 'judgement' && state.contractTarget) {
          const target = t === state.contractTeam ? state.contractTarget : state.defenderTarget;
          const took = teamTricks(state, t);
          sub = `${t === state.contractTeam ? 'called trump' : 'defending'}: needed ${target}, took ${took}`;
          delta = took >= target ? 'Made it' : 'Short';
          good = took >= target;
        } else if (g === 'dehla') {
          const tens = summary.teamTensCaptured || state.teamTensCaptured || [0, 0];
          sub = `${plural(tens[t], 'ten')} · ${plural(teamTricks(state, t), 'trick')}`;
        }
        rows.push(resRow({ avs: pair(t), title: teamName(state, t), sub, value: scores[t], delta, good, mine: t === us, win: t === winner }));
      }
      note = g === 'spades' ? `First pair to ${state.targetScore} wins.` : countedRounds(g) ? `Rounds won · ${roundWord(g)} ${state.roundNumber} of ${state.totalRounds}` : '';
    }
  }
  return { title, rows, note };
}

function renderRoundEnd(state) {
  const modal = byId('roundEndModal');
  if (state.phase !== 'round_end') {
    if (!modal.classList.contains('hidden')) closeModal('roundEndModal');
    return;
  }
  const word = roundWord(state.gameType);
  byId('roundEndEyebrow').textContent = `${word} ${state.roundNumber}${countedRounds(state.gameType) ? ` of ${state.totalRounds}` : ''}`;
  const { title, rows, note } = roundEndContent(state);
  byId('roundEndTitle').textContent = title;
  byId('roundScores').innerHTML = `${rows.join('')}${note ? `<p class="res-note">${escapeHTML(note)}</p>` : ''}`;
  const btn = byId('btnReady');
  const humans = state.players.filter((p) => p && !p.isBot).length;
  const ready = (state.readySeats || []).length;
  btn.classList.toggle('hidden', amSpectator || mySeat === null);
  btn.disabled = readySent;
  btn.textContent = readySent ? (humans > 1 ? t('Waiting for others ({n} of {m})', { n: ready, m: humans }) : t('Dealing…')) : t(`Next ${word.toLowerCase()}`);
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

function renderGameOver(winningTeam, scores, winningSeats) {
  const state = lastState;
  if (!state) return;
  closeModal('roundEndModal');
  playSfx('gameOver');
  const game = GAME_NAMES[state.gameType];
  let title;
  let iWon = false;
  const rows = [];
  if (isSolo(state.gameType)) {
    const totals = scores || state.scores || [];
    const winners = winningSeats && winningSeats.length ? winningSeats : soloStandings(state).slice(0, 1);
    iWon = !amSpectator && winners.includes(mySeat);
    const others = winners.filter((s) => s !== mySeat).map((s) => seatName(state, s));
    if (iWon && !others.length) title = 'You won!';
    else if (iWon) title = `You share the win with ${others.join(' & ')}`;
    else title = `${others.join(' & ')} ${winners.length > 1 ? 'share the win' : 'wins'}`;
    byId('gameOverSub').textContent = `${game} · ${HIGH_WINS.has(state.gameType) ? 'highest' : 'lowest'} score wins`;
    soloStandings(state, totals).forEach((s, i) => rows.push(resRow({ av: avatarOf(state, s), title: `${i + 1}. ${seatName(state, s)}`, value: totals[s], mine: s === mySeat, win: winners.includes(s) })));
  } else {
    const draw = winningTeam !== 0 && winningTeam !== 1;
    iWon = !draw && !amSpectator && winningTeam === myTeam();
    const winners = draw ? '' : teamName(state, winningTeam);
    if (draw) title = 'It\'s a draw';
    else if (iWon) title = `${winners.replace(/^You & /, 'You and ')} won!`;
    else title = `${winners} ${amSpectator ? 'win the match' : 'took this one'}`;
    const byPoints = state.gameType === 'spades' || state.gameType === 'bridge';
    byId('gameOverSub').textContent = `${game} · ${Math.max(scores[0], scores[1])}–${Math.min(scores[0], scores[1])} in ${byPoints ? 'points' : 'rounds'}`;
    const us = amSpectator ? 0 : myTeam();
    for (const t of [us, 1 - us]) rows.push(resRow({ avs: [avatarOf(state, t), avatarOf(state, t + 2)], title: teamName(state, t), value: scores[t], mine: t === myTeam() && !amSpectator, win: t === winningTeam }));
  }
  byId('gameOverTitle').textContent = title;
  byId('gameOverArt').innerHTML = iWon || amSpectator ? Art.trophy : `<span style="display:flex;justify-content:center;gap:4px;padding-top:20px">${miniCardHTML({ rank: 'A', suit: 'spades' })}${miniCardHTML({ rank: 'K', suit: 'hearts' })}</span>`;
  byId('finalScores').innerHTML = rows.join('');
  const playerActions = !amSpectator && mySeat !== null;
  byId('btnRematch').classList.toggle('hidden', !playerActions);
  byId('btnSwapRematch').classList.toggle('hidden', !playerActions || isSolo(state.gameType));
  byId('btnPlayAgain').textContent = playerActions ? 'Leave table' : 'Back to home';
  renderRecordLine(state, iWon);
  openModal('gameOverModal');
  if (iWon && !reducedMotion.matches) confetti();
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
    box.innerHTML = `${iWon ? 'Nice win!' : 'Good game.'} <button type="button" class="link" id="btnRecordSignIn">Sign in</button> to keep a record of your matches.`;
    box.classList.remove('hidden');
    byId('btnRecordSignIn').addEventListener('click', () => account.openSignIn());
  }
}

byId('btnRematch').addEventListener('click', () => socket.emit('rematch', { swapPartners: false }, (res) => res && res.error && showToast(res.error)));
byId('btnSwapRematch').addEventListener('click', () => socket.emit('rematch', { swapPartners: true }, (res) => res && res.error && showToast(res.error)));
byId('btnPlayAgain').addEventListener('click', () => leaveTable());

function confetti() {
  const colours = ['#e8643c', '#e8c26a', '#82dbb3', '#fbf8f1', '#9fb8e8'];
  for (let i = 0; i < 60; i++) {
    const p = document.createElement('div');
    p.className = 'confetti';
    p.style.cssText = `left:${Math.random() * 100}vw;background:${colours[i % colours.length]};animation-duration:${(1.8 + Math.random() * 1.8).toFixed(2)}s;animation-delay:${(Math.random() * 0.8).toFixed(2)}s`;
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 4600);
  }
}

// ═══════════════════════════════════════════════════════════ HOW TO PLAY
const SCENES = {
  judgement: [['K_spades', 'Q_spades', '9_hearts', 'A_diamonds'], 'Bid 6–13 · the higher pair calls trump'],
  dehla: [['10_spades', '10_hearts', '10_diamonds', '10_clubs'], 'Capture three of the four 10s'],
  badam: [['5_hearts', '6_hearts', '7_hearts', '8_hearts', '9_hearts'], 'Build each suit out from its 7'],
  teendopaanch: [['A_spades', '7_hearts', 'K_clubs'], 'Targets of 5, 3 and 2 tricks'],
  cabo: [['A_clubs', '2_hearts', '2_spades', 'JK_red'], 'Get to 9 or less, then call Cabo'],
  spades: [['A_spades', 'K_spades', '4_hearts'], 'Spades are always trump'],
  hearts: [['Q_spades', 'A_hearts', '7_hearts'], 'Avoid hearts and the Q♠'],
  bridge: [['A_spades', 'K_hearts', 'Q_diamonds', 'J_clubs'], 'Bid a contract, play with the dummy face up'],
};

function openRules(game) {
  const r = RULES[game];
  if (!r) return;
  const [cards, note] = SCENES[game] || [[], ''];
  byId('rulesMark').innerHTML = Art.gameMark(game);
  byId('rulesTitle').textContent = t('How to play {game}', { game: GAME_NAMES[game] });
  byId('rulesBody').innerHTML = `
    <p class="rules-goal">${r.summary}</p>
    <div class="rules-scene">${cards.map((id) => miniCardHTML(cardFromId(id))).join('')}<span class="note">${note}</span></div>
    <h3>Goal</h3><p>${r.goal}</p>
    <h3>How a ${roundWord(game).toLowerCase()} works</h3><ol>${r.steps.map((s) => `<li><span>${s}</span></li>`).join('')}</ol>
    <h3>Winning</h3><p>${r.winning}</p>
    <details><summary>Fine print</summary><ul>${r.details.map((d) => `<li>${d}</li>`).join('')}</ul></details>`;
  openModal('rulesModal');
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-open-rules]')) openRules(lastState && currentScreen === 'table' ? lastState.gameType : selectedGame);
});

// ═══════════════════════════════════════════════════════════ REACTIONS & CHAT
byId('reactionRow').innerHTML = REACTIONS.map((r) => `<button type="button" class="reaction-btn" data-reaction="${r}" aria-label="${REACTION_LABELS[r]}">${Art.reaction(r)}</button>`).join('');
byId('phrasePanel').innerHTML = Object.entries(PHRASES).map(([id, text]) => `<button type="button" class="phrase-btn" data-phrase="${id}">${text}</button>`).join('');
byId('reactionPicker').innerHTML = REACTIONS.map((r) => `<button type="button" role="menuitem" data-reaction="${r}" aria-label="${REACTION_LABELS[r]}">${Art.reaction(r)}</button>`).join('');

let pickerSeat = null;
function openReactionPicker(seat, anchor) {
  pickerSeat = seat;
  const picker = byId('reactionPicker');
  const r = anchor.getBoundingClientRect();
  picker.classList.remove('hidden');
  const w = picker.offsetWidth || 230;
  picker.style.left = `${Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2))}px`;
  picker.style.top = `${Math.min(window.innerHeight - 60, r.bottom + 8)}px`;
}

function closeTablePopovers() {
  byId('chatPop').classList.add('hidden');
  byId('btnChat').setAttribute('aria-expanded', 'false');
  byId('reactionPicker').classList.add('hidden');
  byId('side').classList.remove('open');
  pickerSeat = null;
}

byId('btnChat').addEventListener('click', (e) => {
  e.stopPropagation();
  const open = byId('chatPop').classList.toggle('hidden') === false;
  byId('btnChat').setAttribute('aria-expanded', String(open));
});
byId('chatPop').addEventListener('click', (e) => {
  const r = e.target.closest('[data-reaction]');
  const p = e.target.closest('[data-phrase]');
  if (r) socket.emit('sendReaction', { reaction: r.dataset.reaction, toSeat: null }, (res) => res && res.error && showToast(res.error));
  if (p) socket.emit('sendPhrase', { phrase: p.dataset.phrase }, (res) => res && res.error && showToast(res.error));
  if (r || p) closeTablePopovers();
});
byId('reactionPicker').addEventListener('click', (e) => {
  const r = e.target.closest('[data-reaction]');
  if (r && pickerSeat !== null) socket.emit('sendReaction', { reaction: r.dataset.reaction, toSeat: pickerSeat }, (res) => res && res.error && showToast(res.error));
  closeTablePopovers();
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('#chatPop, #btnChat, #reactionPicker, [data-react]')) {
    byId('chatPop').classList.add('hidden');
    byId('reactionPicker').classList.add('hidden');
  }
});

function seatCenter(seat) {
  const r = seat === null || seat === undefined ? byId('felt').getBoundingClientRect() : seatRect(seat);
  if (!r) return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

socket.on('reactionEvent', ({ reaction, seat, toSeat }) => {
  playSfx('reaction');
  const el = document.createElement('div');
  el.className = 'reaction-float';
  el.innerHTML = Art.reaction(reaction);
  const from = seatCenter(seat);
  el.style.left = `${from.x}px`;
  el.style.top = `${from.y}px`;
  byId('reactionsLayer').appendChild(el);
  if (toSeat !== null && toSeat !== undefined && !reducedMotion.matches) {
    const to = seatCenter(toSeat);
    el.style.animation = 'none';
    el.animate([
      { transform: 'translate(-50%, -50%) scale(0.6)', opacity: 0 },
      { transform: 'translate(-50%, -50%) scale(1.1)', opacity: 1, offset: 0.15 },
      { transform: `translate(calc(-50% + ${to.x - from.x}px), calc(-50% + ${to.y - from.y}px)) scale(1)`, opacity: 1, offset: 0.75 },
      { transform: `translate(calc(-50% + ${to.x - from.x}px), calc(-50% + ${to.y - from.y - 30}px)) scale(1.2)`, opacity: 0 },
    ], { duration: 1800, easing: 'cubic-bezier(0.3, 0.7, 0.3, 1)', fill: 'forwards' });
  }
  setTimeout(() => el.remove(), 2400);
});

socket.on('phraseEvent', ({ phrase, seat }) => {
  if (!PHRASES[phrase]) return;
  playSfx('reaction');
  showBubble(seat, escapeHTML(PHRASES[phrase]), 3000);
});

// ═══════════════════════════════════════════════════════════ TICKER
setInterval(() => {
  const state = lastState;
  if (!state || state.phase === 'waiting' || currentScreen !== 'table') return;
  tickSeats(state);
  renderTurnHint(state);
  tickPanel(state);
  tickRoundEnd(state);
}, 250);
