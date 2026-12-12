'use strict';

/**
 * A natural bidding system for the Bridge bots (Standard American style):
 *   Openings: 1NT 15–17 balanced, 2NT 20–21, 2♣ 22+, five-card majors, better minor,
 *             weak twos (6 cards, 5–10), three-level preempts (7 cards).
 *   Responses: raises by points, new suits up the line, 1NT 6–10, Stayman and Jacoby
 *             transfers over 1NT, 2♦ waiting over 2♣.
 *   Competition: overcalls, 1NT overcall 15–18, takeout and negative doubles, the Law
 *             of Total Tricks, penalty doubles when the opponents are out of their depth.
 *   Slams: Blackwood (4NT) once a trump suit is agreed.
 *
 * Every rule has a test (does my hand fit?) and a meaning (what the call tells the
 * table: point range and suit lengths). The bots use the meanings two ways: to judge
 * partner's hand when bidding, and to deal the unseen cards realistically during play.
 */

const STRAINS = ['C', 'D', 'H', 'S', 'N'];
const SUIT_OF = { C: 'clubs', D: 'diamonds', H: 'hearts', S: 'spades' };
const LETTER = { clubs: 'C', diamonds: 'D', hearts: 'H', spades: 'S' };
const SUITS4 = ['S', 'H', 'D', 'C'];
const MAJORS = ['S', 'H'];
const HCP = { 14: 4, 13: 3, 12: 2, 11: 1 };
const GAME_LEVEL = { N: 3, S: 4, H: 4, D: 5, C: 5 };

const isBid = (call) => /^[1-7][CDHSN]$/.test(call);
const levelOf = (call) => Number(call[0]);
const strainOf = (call) => call.slice(1);
const rankOf = (call) => (levelOf(call) - 1) * 5 + STRAINS.indexOf(strainOf(call));
const bid = (level, strain) => `${level}${strain}`;
const sameSide = (a, b) => a % 2 === b % 2;
const isMajor = (s) => s === 'S' || s === 'H';

// ─── Hand evaluation ─────────────────────────────────────────────────────────
function evaluate(hand) {
  const len = { S: 0, H: 0, D: 0, C: 0 };
  const cards = { S: [], H: [], D: [], C: [] };
  let hcp = 0;
  for (const c of hand) {
    const s = LETTER[c.suit];
    len[s]++;
    cards[s].push(c.value);
    hcp += HCP[c.value] || 0;
  }
  const shape = Object.values(len).sort((a, b) => b - a);
  const balanced = (shape[0] <= 5 && shape[3] >= 2 && shape[1] <= 4) && !(shape[0] === 5 && shape[1] === 4);
  const lengthPts = Object.values(len).reduce((a, n) => a + Math.max(0, n - 4), 0);
  const stopper = (s) => {
    const v = cards[s];
    return v.includes(14) || (v.includes(13) && v.length >= 2) || (v.includes(12) && v.length >= 3) || (v.includes(11) && v.length >= 4);
  };
  const shortPts = (trump) => SUITS4.filter((s) => s !== trump).reduce((a, s) => a + (len[s] === 0 ? 5 : len[s] === 1 ? 3 : len[s] === 2 ? 1 : 0), 0);
  const quality = (s) => cards[s].filter((v) => v >= 10).length; // honours incl. the 10
  const aces = hand.filter((c) => c.value === 14).length;
  const longest = SUITS4.slice().sort((a, b) => len[b] - len[a] || SUITS4.indexOf(a) - SUITS4.indexOf(b))[0];
  return { hcp, len, balanced, lengthPts, total: hcp + lengthPts, stopper, shortPts, quality, aces, longest };
}

// ─── What the auction says (accumulated per seat) ────────────────────────────
function blankInfo() {
  return { hcp: [0, 37], len: { S: [0, 13], H: [0, 13], D: [0, 13], C: [0, 13] }, bal: false, passedOpening: false };
}

function merge(info, meaning) {
  if (!meaning) return;
  const narrow = (range, add) => {
    const lo = Math.max(range[0], add[0] ?? 0);
    const hi = Math.min(range[1], add[1] ?? 37);
    return lo <= hi ? [lo, hi] : [add[0] ?? range[0], add[1] ?? range[1]];
  };
  if (meaning.hcp) info.hcp = narrow(info.hcp, meaning.hcp);
  if (meaning.len) for (const s of Object.keys(meaning.len)) info.len[s] = narrow(info.len[s], meaning.len[s]);
  if (meaning.bal) info.bal = true;
  if (meaning.passedOpening) info.passedOpening = true;
}

/** The public context for `seat` before its next call. */
function context(auction, seat, infos, vul) {
  const partner = (seat + 2) % 4;
  const bids = auction.filter((e) => isBid(e.call));
  const opening = bids[0] || null;
  const openedBy = !opening ? null : opening.seat === seat ? 'me' : opening.seat === partner ? 'partner' : 'opp';
  let last = null;
  let doubled = 0;
  for (const e of auction) {
    if (isBid(e.call)) { last = e; doubled = 0; } else if (e.call === 'X') doubled = 1; else if (e.call === 'XX') doubled = 2;
  }
  const mine = auction.filter((e) => e.seat === seat && e.call !== 'P');
  const partners = auction.filter((e) => e.seat === partner && e.call !== 'P');
  const opps = auction.filter((e) => !sameSide(e.seat, seat) && e.call !== 'P');
  const oppStrains = [...new Set(opps.filter((e) => isBid(e.call)).map((e) => strainOf(e.call)).filter((s) => s !== 'N'))];
  const legal = legalCalls(auction, seat);
  return {
    seat, partner, auction, bids, opening, openedBy, last, doubled, mine, partners, opps, oppStrains, legal,
    me: infos[seat], pinfo: infos[partner], vul: vul ? vul[seat % 2] : false,
    partnerLast: partners.length ? partners[partners.length - 1].call : null,
    myLast: mine.length ? mine[mine.length - 1].call : null,
  };
}

function legalCalls(auction, seat) {
  let last = null;
  let doubled = 0;
  for (const e of auction) {
    if (isBid(e.call)) { last = e; doubled = 0; } else if (e.call === 'X') doubled = 1; else if (e.call === 'XX') doubled = 2;
  }
  const calls = ['P'];
  if (last && !sameSide(last.seat, seat) && doubled === 0) calls.push('X');
  if (last && sameSide(last.seat, seat) && doubled === 1) calls.push('XX');
  const from = last ? rankOf(last.call) + 1 : 0;
  for (let r = from; r < 35; r++) calls.push(`${Math.floor(r / 5) + 1}${STRAINS[r % 5]}`);
  return calls;
}

/** The cheapest legal bid in a strain. */
function cheapest(ctx, strain) {
  const from = ctx.last ? rankOf(ctx.last.call) + 1 : 0;
  for (let level = 1; level <= 7; level++) {
    const c = bid(level, strain);
    if (rankOf(c) >= from) return c;
  }
  return null;
}

// ─── The rules ───────────────────────────────────────────────────────────────
/** Candidate calls for this context, in priority order. Each is either
 *  { call, test(h), meaning } or { pick(h) → call|null, meaningOf(call) }. */
function candidates(ctx) {
  // Blackwood answers and follow-ups come first.
  if (ctx.partnerLast === '4N' && blackwoodAsked(ctx)) return blackwoodReplies();
  if (ctx.myLast === '4N' && ctx.partnerLast && /^5[CDHS]$/.test(ctx.partnerLast) && blackwoodAsked(ctx, true)) {
    return [{ pick: (h) => afterBlackwood(ctx, h), meaningOf: () => null }];
  }
  if (!ctx.openedBy) return openings(ctx);
  if (ctx.openedBy === 'partner' && !ctx.mine.length) return [...responses(ctx), placementRule(ctx)];
  if (ctx.openedBy === 'me' && ctx.mine.length === 1 && ctx.partners.length && ctx.partnerLast !== 'X') return [...openerRebids(ctx), placementRule(ctx)];
  if (ctx.openedBy === 'opp' && !ctx.mine.length && !ctx.partners.length) return [...overcalls(ctx), { call: 'P', test: () => true, meaning: null }];
  if (ctx.openedBy === 'opp' && !ctx.mine.length && ctx.partners.length) return [...advances(ctx), placementRule(ctx)];
  return [placementRule(ctx)];
}

function openings(ctx) {
  const ok = (h) => h.hcp >= 12 || (h.hcp >= 10 && h.hcp + topTwo(h) >= 20);
  const bestMajor = (h) => (h.len.S >= 5 && h.len.S >= h.len.H ? 'S' : h.len.H >= 5 ? 'H' : null);
  const weakSuit = (h, n) => SUITS4.find((s) => s !== 'C' && h.len[s] === n && h.quality(s) >= 2);
  return [
    { call: '2C', test: (h) => h.hcp >= 22 || (h.hcp >= 19 && h.lengthPts >= 3), meaning: { hcp: [19, 37] } },
    { call: '2N', test: (h) => h.balanced && h.hcp >= 20 && h.hcp <= 21, meaning: { hcp: [20, 21], bal: true } },
    { call: '1N', test: (h) => h.balanced && h.hcp >= 15 && h.hcp <= 17, meaning: { hcp: [15, 17], bal: true, len: { S: [2, 5], H: [2, 5], D: [2, 5], C: [2, 5] } } },
    { call: '1S', test: (h) => ok(h) && bestMajor(h) === 'S', meaning: { hcp: [10, 21], len: { S: [5, 13] } } },
    { call: '1H', test: (h) => ok(h) && bestMajor(h) === 'H', meaning: { hcp: [10, 21], len: { H: [5, 13] } } },
    { call: '1D', test: (h) => ok(h) && h.len.D >= 3 && (h.len.D > h.len.C || (h.len.D === h.len.C && h.len.D >= 4)), meaning: { hcp: [10, 21], len: { D: [3, 13], S: [0, 4], H: [0, 4] } } },
    { call: '1C', test: (h) => ok(h), meaning: { hcp: [10, 21], len: { C: [2, 13], S: [0, 4], H: [0, 4] } } },
    ...['S', 'H', 'D'].map((s) => ({ call: `2${s}`, test: (h) => h.hcp >= 5 && h.hcp <= 10 && weakSuit(h, 6) === s, meaning: { hcp: [5, 10], len: { [s]: [6, 6] } } })),
    ...['S', 'H', 'D', 'C'].map((s) => ({ call: `3${s}`, test: (h) => h.hcp >= 5 && h.hcp <= 10 && h.len[s] >= 7 && h.quality(s) >= 2, meaning: { hcp: [5, 10], len: { [s]: [7, 13] } } })),
    { call: 'P', test: () => true, meaning: { hcp: [0, 12], passedOpening: true } },
  ];
}

function topTwo(h) {
  const v = Object.values(h.len).sort((a, b) => b - a);
  return v[0] + v[1];
}

function responses(ctx) {
  const open = ctx.opening.call;
  const interfered = ctx.opps.length > 0;
  const os = strainOf(open);
  const ol = levelOf(open);
  const list = [];
  const can = (call) => ctx.legal.includes(call);

  if (open === '1N' && !interfered) {
    list.push(
      { call: '2D', test: (h) => h.len.H >= 5 && h.len.H >= h.len.S, meaning: { len: { H: [5, 13] } } },
      { call: '2H', test: (h) => h.len.S >= 5, meaning: { len: { S: [5, 13] } } },
      { call: '2C', test: (h) => h.hcp >= 8 && (h.len.H === 4 || h.len.S === 4), meaning: { hcp: [8, 37] } },
      { call: '6N', test: (h) => h.hcp >= 18, meaning: { hcp: [18, 37] } },
      { call: '3N', test: (h) => h.hcp >= 10, meaning: { hcp: [10, 17] } },
      { call: '2N', test: (h) => h.hcp >= 8, meaning: { hcp: [8, 9] } },
      { call: 'P', test: () => true, meaning: { hcp: [0, 7] } },
    );
    return list;
  }
  if (open === '2N' && !interfered) {
    return [
      ...MAJORS.map((s) => ({ call: `4${s}`, test: (h) => h.len[s] >= 6 && h.hcp >= 4, meaning: { hcp: [4, 37], len: { [s]: [6, 13] } } })),
      { call: '6N', test: (h) => h.hcp >= 12, meaning: { hcp: [12, 37] } },
      { call: '3N', test: (h) => h.hcp >= 4, meaning: { hcp: [4, 11] } },
      { call: 'P', test: () => true, meaning: { hcp: [0, 3] } },
    ];
  }
  if (open === '2C' && !interfered) {
    return [{ call: '2D', test: () => true, meaning: null }];
  }
  if (ol >= 2 && os !== 'N' && open !== '2C') {
    // Partner preempted: raise a major with support and values, else usually pass.
    return [
      { call: `4${os}`, test: (h) => isMajor(os) && h.len[os] >= 3 && h.hcp + h.shortPts(os) >= 15, meaning: { hcp: [12, 37], len: { [os]: [3, 13] } } },
      { call: '3N', test: (h) => h.hcp >= 17 && h.balanced, meaning: { hcp: [17, 37] } },
      { call: 'P', test: () => true, meaning: null },
    ];
  }
  if (ol !== 1 || os === 'N') return list;

  // Partner opened one of a suit.
  const pts = (h) => (h.len[os] >= 3 && isMajor(os) ? h.hcp + h.shortPts(os) : h.hcp + h.lengthPts);
  if (interfered && ctx.last && !sameSide(ctx.last.seat, ctx.seat) && ctx.doubled === 0 && can('X')) {
    // Negative double: an unbid major and some values.
    const oppS = ctx.oppStrains;
    const unbid = MAJORS.filter((s) => s !== os && !oppS.includes(s));
    if (unbid.length) {
      list.push({ call: 'X', test: (h) => h.hcp >= 7 && unbid.some((s) => h.len[s] >= 4) && !(isMajor(os) && h.len[os] >= 3), meaning: { hcp: [7, 37] } });
    }
  }
  if (isMajor(os)) {
    list.push(
      { call: '4N', test: (h) => h.len[os] >= 4 && pts(h) >= 20, meaning: { hcp: [16, 37], len: { [os]: [4, 13] } } },
      { call: `4${os}`, test: (h) => h.len[os] >= 3 && pts(h) >= 13, meaning: { hcp: [10, 19], len: { [os]: [3, 13] } } },
      { call: `3${os}`, test: (h) => h.len[os] >= 3 && pts(h) >= 10, meaning: { hcp: [9, 12], len: { [os]: [3, 13] } } },
      { call: `2${os}`, test: (h) => h.len[os] >= 3 && pts(h) >= 6, meaning: { hcp: [5, 9], len: { [os]: [3, 13] } } },
    );
  }
  // New suits at the one level, up the line (longest first with 5+).
  for (const s of ['H', 'S']) {
    if (rankOf(`1${s}`) <= rankOf(open)) continue;
    const call = `1${s}`;
    list.push({
      call,
      test: (h) => h.hcp >= 6 && h.len[s] >= 4 && !(isMajor(os) && h.len[os] >= 3)
        && !(s === 'S' && h.len.H >= 4 && h.len.H > h.len.S && rankOf('1H') > rankOf(open))
        && !(s === 'H' && h.len.S >= 5 && h.len.S > h.len.H),
      meaning: { hcp: [6, 37], len: { [s]: [4, 13] } },
    });
  }
  if (os === 'C') list.push({ call: '1D', test: (h) => h.hcp >= 6 && h.len.D >= 4 && h.len.H < 4 && h.len.S < 4, meaning: { hcp: [6, 37], len: { D: [4, 13] } } });
  // Two-level new suits (10+).
  for (const s of ['C', 'D', 'H']) {
    if (s === os || rankOf(`2${s}`) <= rankOf(open) || rankOf(`1${s}`) > rankOf(open)) continue;
    const need = s === 'H' ? 5 : 4;
    list.push({ call: `2${s}`, test: (h) => h.hcp >= 10 && h.len[s] >= need && !(isMajor(os) && h.len[os] >= 3), meaning: { hcp: [10, 37], len: { [s]: [need, 13] } } });
  }
  if (!isMajor(os)) {
    const need = os === 'C' ? 5 : 4;
    list.push(
      { call: `3${os}`, test: (h) => h.len[os] >= need && h.hcp >= 10 && h.hcp <= 12, meaning: { hcp: [10, 12], len: { [os]: [need, 13] } } },
      { call: `2${os}`, test: (h) => h.len[os] >= need && h.hcp >= 6 && h.hcp <= 9, meaning: { hcp: [6, 9], len: { [os]: [need, 13] } } },
    );
  }
  const stopped = (h) => ctx.oppStrains.every((s) => h.stopper(s));
  list.push(
    { call: '3N', test: (h) => h.balanced && h.hcp >= 13 && h.hcp <= 15 && stopped(h), meaning: { hcp: [13, 15], bal: true } },
    { call: '2N', test: (h) => h.balanced && h.hcp >= 11 && h.hcp <= 12 && stopped(h), meaning: { hcp: [11, 12], bal: true } },
    { call: '1N', test: (h) => h.hcp >= 6 && h.hcp <= 10, meaning: { hcp: [6, 10] } },
    { call: 'P', test: (h) => pts(h) < 6, meaning: interfered ? { hcp: [0, 9] } : { hcp: [0, 5] } },
  );
  return list.filter((r) => r.pick || can(r.call));
}

function openerRebids(ctx) {
  const open = ctx.opening.call;
  const os = strainOf(open);
  const resp = ctx.partnerLast;
  const list = [];
  if (!isBid(resp)) return list;
  const rs = strainOf(resp);
  const rl = levelOf(resp);

  if (open === '1N') {
    if (resp === '2C') {
      return [
        { call: '2H', test: (h) => h.len.H >= 4, meaning: { len: { H: [4, 5] } } },
        { call: '2S', test: (h) => h.len.S >= 4, meaning: { len: { S: [4, 5], H: [2, 3] } } },
        { call: '2D', test: () => true, meaning: { len: { H: [2, 3], S: [2, 3] } } },
      ];
    }
    if (resp === '2D') return [{ call: '2H', test: () => true, meaning: null }];
    if (resp === '2H') return [{ call: '2S', test: () => true, meaning: null }];
    if (resp === '2N') return [{ call: '3N', test: (h) => h.hcp >= 16, meaning: { hcp: [16, 17] } }, { call: 'P', test: () => true, meaning: { hcp: [15, 15] } }];
    return list;
  }
  if (open === '2C' && resp === '2D') {
    return [
      { call: '2N', test: (h) => h.balanced && h.hcp >= 22 && h.hcp <= 24, meaning: { hcp: [22, 24], bal: true } },
      { call: '2S', test: (h) => h.len.S >= 5 && h.len.S >= h.len.H, meaning: { len: { S: [5, 13] } } },
      { call: '2H', test: (h) => h.len.H >= 5, meaning: { len: { H: [5, 13] } } },
      { call: '3D', test: (h) => h.len.D >= 5, meaning: { len: { D: [5, 13] } } },
      { call: '3C', test: (h) => h.len.C >= 5, meaning: { len: { C: [5, 13] } } },
      { call: '3N', test: () => true, meaning: { hcp: [25, 37] } },
    ];
  }
  if (levelOf(open) !== 1) return list;

  const total = (h, trump) => h.hcp + (trump ? h.shortPts(trump) : h.lengthPts);
  if (rs === os && rl >= 2) {
    // Partner raised us.
    const game = GAME_LEVEL[os];
    if (rl === 2) {
      list.push(
        { call: `${game}${os}`, test: (h) => isMajor(os) && total(h, os) >= 19, meaning: { hcp: [17, 21] } },
        { call: `3${os}`, test: (h) => total(h, os) >= 16, meaning: { hcp: [15, 18] } },
        { call: 'P', test: () => true, meaning: { hcp: [10, 15] } },
      );
    } else if (rl === 3) {
      list.push(
        { call: `${game}${os}`, test: (h) => isMajor(os) && total(h, os) >= 14, meaning: { hcp: [13, 21] } },
        { call: '3N', test: (h) => !isMajor(os) && h.hcp >= 14 && h.balanced, meaning: { hcp: [14, 21] } },
        { call: 'P', test: () => true, meaning: { hcp: [10, 13] } },
      );
    }
    return list;
  }
  if (rs === 'N') {
    if (resp === '1N') {
      list.push(
        { call: '3N', test: (h) => h.balanced && h.hcp >= 19, meaning: { hcp: [19, 21] } },
        { call: '2N', test: (h) => h.balanced && h.hcp >= 17, meaning: { hcp: [17, 18] } },
        { call: `2${os}`, test: (h) => h.len[os] >= 6, meaning: { len: { [os]: [6, 13] } } },
        ...SUITS4.filter((s) => s !== os && rankOf(`2${s}`) < rankOf(`2${os}`)).map((s) => ({ call: `2${s}`, test: (h) => h.len[s] >= 4, meaning: { len: { [s]: [4, 13] } } })),
        { call: 'P', test: () => true, meaning: { hcp: [10, 16] } },
      );
    }
    return list;
  }
  // Partner bid a new suit.
  list.push(
    { call: `4${rs}`, test: (h) => isMajor(rs) && h.len[rs] >= 4 && total(h, rs) >= 19, meaning: { hcp: [17, 21], len: { [rs]: [4, 13] } } },
    { call: `3${rs}`, test: (h) => h.len[rs] >= 4 && total(h, rs) >= 16, meaning: { hcp: [15, 18], len: { [rs]: [4, 13] } } },
    { call: cheapestRaise(rs, resp), test: (h) => h.len[rs] >= 4 && (isMajor(rs) || h.len[rs] >= 5), meaning: { hcp: [10, 15], len: { [rs]: [4, 13] } } },
  );
  if (rl === 1) {
    for (const s of ['H', 'S']) {
      if (rankOf(`1${s}`) > rankOf(resp)) list.push({ call: `1${s}`, test: (h) => h.len[s] >= 4, meaning: { len: { [s]: [4, 13] } } });
    }
    list.push(
      { call: '2N', test: (h) => h.balanced && h.hcp >= 18 && h.hcp <= 19, meaning: { hcp: [18, 19], bal: true } },
      { call: '1N', test: (h) => h.balanced && h.hcp <= 14, meaning: { hcp: [10, 14], bal: true } },
    );
  }
  list.push(
    { call: `3${os}`, test: (h) => h.len[os] >= 6 && h.total >= 17, meaning: { hcp: [15, 18], len: { [os]: [6, 13] } } },
    { call: `2${os}`, test: (h) => h.len[os] >= 6 || (h.len[os] >= 5 && h.hcp <= 15), meaning: { len: { [os]: [5, 13] } } },
  );
  for (const s of SUITS4) {
    if (s === os || s === rs) continue;
    const c = `2${s}`;
    if (rankOf(c) < rankOf(`2${os}`)) list.push({ call: c, test: (h) => h.len[s] >= 4, meaning: { len: { [s]: [4, 13] } } });
  }
  list.push({ call: '2N', test: (h) => h.balanced && h.hcp >= 12, meaning: { bal: true } });
  return list.filter((r) => ctx.legal.includes(r.call));
}

function cheapestRaise(strain, over) {
  for (let l = 1; l <= 7; l++) if (rankOf(`${l}${strain}`) > rankOf(over)) return `${l}${strain}`;
  return '7N';
}

function overcalls(ctx) {
  const opp = ctx.last && isBid(ctx.last.call) ? strainOf(ctx.last.call) : null;
  if (!opp) return [];
  const list = [];
  const stopped = (h) => ctx.oppStrains.every((s) => h.stopper(s));
  const nt1 = cheapest(ctx, 'N');
  if (nt1 && levelOf(nt1) === 1) list.push({ call: nt1, test: (h) => h.balanced && h.hcp >= 15 && h.hcp <= 18 && stopped(h), meaning: { hcp: [15, 18], bal: true } });
  for (const s of SUITS4) {
    if (ctx.oppStrains.includes(s)) continue;
    const c = cheapest(ctx, s);
    if (!c || levelOf(c) > 2) continue;
    const two = levelOf(c) === 2;
    list.push({ call: c, test: (h) => h.len[s] >= (two ? 6 : 5) - (two && h.hcp >= 13 ? 1 : 0) && h.hcp >= (two ? 11 : 8) && h.hcp <= 17 && h.quality(s) >= 2, meaning: { hcp: [two ? 10 : 8, 17], len: { [s]: [5, 13] } } });
  }
  if (ctx.legal.includes('X') && opp !== 'N') {
    const unbid = SUITS4.filter((s) => !ctx.oppStrains.includes(s));
    list.push({ call: 'X', test: (h) => (h.hcp >= 12 && h.len[opp] <= 2 && unbid.every((s) => h.len[s] >= 3)) || h.hcp >= 18, meaning: { hcp: [12, 37], len: { [opp]: [0, 3] } } });
  }
  // Order: the best-fitting one (longest suit) is tried first among suit overcalls.
  return list;
}

function advances(ctx) {
  const list = [];
  const pc = ctx.partnerLast;
  const opp = ctx.oppStrains;
  const stopped = (h) => opp.every((s) => h.stopper(s));
  if (pc === 'X') {
    // Partner made a takeout double: bid our best unbid suit, jumping with values.
    const unbid = SUITS4.filter((s) => !opp.includes(s));
    list.push({ call: '3N', test: (h) => h.hcp >= 13 && stopped(h), meaning: { hcp: [13, 37] } });
    for (const s of MAJORS) {
      if (opp.includes(s)) continue;
      list.push({ call: `4${s}`, test: (h) => h.len[s] >= 5 && h.hcp >= 11, meaning: { hcp: [11, 37], len: { [s]: [5, 13] } } });
    }
    const nt = cheapest(ctx, 'N');
    if (nt) list.push({ call: nt, test: (h) => h.hcp >= 6 && h.hcp <= 10 && stopped(h) && levelOf(nt) <= 2, meaning: { hcp: [6, 10] } });
    list.push({
      pick: (h) => {
        const s = unbid.slice().sort((a, b) => h.len[b] - h.len[a] || (isMajor(b) - isMajor(a)))[0];
        const c = cheapest(ctx, s);
        if (!c) return null;
        return h.hcp >= 9 && levelOf(c) < 4 ? bid(levelOf(c) + 1, s) : c;
      },
      meaningOf: (call) => (isBid(call) ? { len: { [strainOf(call)]: [4, 13] } } : null),
    });
    return list.filter((r) => r.pick || ctx.legal.includes(r.call));
  }
  if (isBid(pc) && strainOf(pc) !== 'N') {
    const s = strainOf(pc);
    const game = GAME_LEVEL[s];
    list.push(
      { call: `${game}${s}`, test: (h) => isMajor(s) && h.len[s] >= 3 && h.hcp + h.shortPts(s) >= 14, meaning: { hcp: [12, 37], len: { [s]: [3, 13] } } },
      { call: cheapest(ctx, s), test: (h) => h.len[s] >= 3 && h.hcp + h.shortPts(s) >= 7, meaning: { hcp: [6, 13], len: { [s]: [3, 13] } } },
      { call: '3N', test: (h) => h.hcp >= 14 && stopped(h), meaning: { hcp: [14, 37] } },
    );
  }
  return list.filter((r) => r.pick || (r.call && ctx.legal.includes(r.call)));
}

// ─── Blackwood ───────────────────────────────────────────────────────────────
function blackwoodAsked(ctx, mine = false) {
  // 4NT is Blackwood once our side has bid a suit (not after a natural NT auction).
  const ours = ctx.auction.filter((e) => sameSide(e.seat, ctx.seat) && isBid(e.call));
  const asker = mine ? ctx.seat : ctx.partner;
  const idx = ctx.auction.map((e) => e.seat === asker && e.call === '4N').lastIndexOf(true);
  const before = ours.filter((e) => ctx.auction.indexOf(e) < idx);
  return before.some((e) => strainOf(e.call) !== 'N');
}

function blackwoodReplies() {
  return [
    { call: '5C', test: (h) => h.aces === 0 || h.aces === 4, meaning: null },
    { call: '5D', test: (h) => h.aces === 1, meaning: null },
    { call: '5H', test: (h) => h.aces === 2, meaning: null },
    { call: '5S', test: (h) => h.aces === 3, meaning: null },
  ];
}

function agreedSuit(ctx) {
  const ours = ctx.auction.filter((e) => sameSide(e.seat, ctx.seat) && isBid(e.call) && strainOf(e.call) !== 'N');
  const bySeat = (s) => new Set(ours.filter((e) => e.seat === s).map((e) => strainOf(e.call)));
  const a = bySeat(ctx.seat);
  const b = bySeat(ctx.partner);
  const both = [...a].filter((s) => b.has(s));
  if (both.length) return both[both.length - 1];
  const last = ours[ours.length - 1];
  return last ? strainOf(last.call) : null;
}

function afterBlackwood(ctx, h) {
  const reply = { '5C': h.aces === 0 ? 4 : 0, '5D': 1, '5H': 2, '5S': 3 }[ctx.partnerLast];
  const aces = h.aces + reply;
  const trump = agreedSuit(ctx) || 'N';
  if (aces <= 2) {
    const c = cheapest(ctx, trump);
    return c && levelOf(c) === 5 ? c : 'P';
  }
  const pEst = ctx.pinfo.hcp[0] + 4;
  if (aces === 4 && h.hcp + (trump === 'N' ? 0 : h.shortPts(trump)) + pEst >= 37 && ctx.legal.includes(`7${trump}`)) return `7${trump}`;
  return ctx.legal.includes(`6${trump}`) ? `6${trump}` : 'P';
}

// ─── Placement: where should this partnership play? ──────────────────────────
function placementRule(ctx) {
  return { pick: (h) => place(ctx, h), meaningOf: (call) => placementMeaning(ctx, call) };
}

function partnerEstimate(ctx, h) {
  const [lo, hi0] = ctx.pinfo.hcp;
  const hi = Math.min(hi0, 40 - h.hcp, lo + 10);
  return lo + (hi - lo) * 0.4;
}

function bestFit(ctx, h) {
  let best = null;
  for (const s of SUITS4) {
    const total = h.len[s] + ctx.pinfo.len[s][0];
    if (total < 8) continue;
    const score = total + (isMajor(s) ? 1.5 : 0);
    if (!best || score > best.score) best = { suit: s, total, score };
  }
  return best;
}

function place(ctx, h) {
  const fit = bestFit(ctx, h);
  const pEst = partnerEstimate(ctx, h);
  const stopped = ctx.oppStrains.every((s) => h.stopper(s));
  let strain;
  if (fit && isMajor(fit.suit)) strain = fit.suit;
  else if ((h.balanced || ctx.pinfo.bal) && stopped) strain = 'N';
  else if (fit) strain = fit.suit;
  else {
    const own = SUITS4.find((s) => h.len[s] >= 6 && !ctx.oppStrains.includes(s));
    const theirs = SUITS4.find((s) => ctx.pinfo.len[s][0] >= 5 && h.len[s] >= 2);
    strain = own || theirs || (stopped ? 'N' : null);
  }
  const support = fit && strain === fit.suit ? h.shortPts(fit.suit) : 0;
  const combined = h.hcp + pEst + support + (strain && strain !== 'N' && !fit ? h.lengthPts : 0);

  const ourLast = ctx.last && sameSide(ctx.last.seat, ctx.seat) ? ctx.last.call : null;
  const theirLast = ctx.last && !sameSide(ctx.last.seat, ctx.seat) ? ctx.last.call : null;

  // Penalty double: they've overreached into our strength, or into our trumps.
  if (theirLast && ctx.legal.includes('X')) {
    const ts = strainOf(theirLast);
    const tl = levelOf(theirLast);
    const trumpStack = ts !== 'N' && h.len[ts] >= 4 && h.quality(ts) >= 2 && h.hcp >= 10;
    if ((h.hcp + pEst >= 24 && tl >= 3 && !(fit && fit.total >= 9 && tl < GAME_LEVEL[fit.suit])) || (trumpStack && tl >= 3 && ctx.pinfo.hcp[0] >= 6)) return 'X';
  }
  if (!strain) return 'P';

  let level;
  if (combined >= 37) level = 7;
  else if (combined >= 33) level = 6;
  else if (combined >= (strain === 'C' || strain === 'D' ? 29 : 25)) level = GAME_LEVEL[strain];
  else if (combined >= 23 && strain === 'N') level = 2;
  else if (combined >= 23) level = Math.min(GAME_LEVEL[strain] - 1, 3);
  else level = 0; // part score: as low as we can
  if ((strain === 'C' || strain === 'D') && level === 5 && combined < 29 && stopped) {
    strain = 'N';
    level = 3;
  }

  // Competing for the part score: the Law of Total Tricks.
  if (level === 0 && theirLast && fit) {
    const lott = Math.min(fit.total - 6, 4);
    const c = cheapest(ctx, fit.suit);
    if (c && levelOf(c) <= lott && h.hcp + pEst >= 16) return c;
    return 'P';
  }

  if (ourLast) {
    const ol = levelOf(ourLast);
    const ost = strainOf(ourLast);
    if (level === 0) return 'P'; // happy with the part score
    if (ost === strain && ol >= level) return 'P';
    if (ol >= GAME_LEVEL[ost] && level < 6) return 'P'; // already in game
    if (fit && ost === fit.suit && level < 6 && ol >= level) return 'P';
  }
  if (level === 0) {
    if (theirLast) return 'P';
    const c = cheapest(ctx, strain);
    return c && levelOf(c) <= 2 ? c : 'P';
  }
  if (level >= 6 && strain !== 'N' && ctx.legal.includes('4N') && !ctx.auction.some((e) => sameSide(e.seat, ctx.seat) && e.call === '4N')) return '4N';
  const target = bid(level, strain);
  if (ctx.legal.includes(target)) return target;
  // Too late for that level: settle for the cheapest bid in the strain if it's game, else pass.
  const c = cheapest(ctx, strain);
  if (c && levelOf(c) <= Math.max(level, GAME_LEVEL[strain]) && !theirLast && levelOf(c) <= level) return c;
  return 'P';
}

function placementMeaning(ctx, call) {
  if (!isBid(call)) return null;
  const s = strainOf(call);
  const l = levelOf(call);
  const m = {};
  const pHi = Math.min(ctx.pinfo.hcp[1], 22);
  if (l >= 6) m.hcp = [Math.max(0, 31 - pHi), 37];
  else if (l >= GAME_LEVEL[s]) m.hcp = [Math.max(0, 23 - pHi), 37];
  if (s !== 'N') {
    const shown = ctx.pinfo.len[s][0];
    m.len = { [s]: [shown >= 3 ? Math.max(2, 8 - shown) : 5, 13] };
  }
  return m;
}

// ─── Entry points ────────────────────────────────────────────────────────────
/** Walks the auction and returns what each seat's calls have shown. */
function analyze(auction, vul) {
  const infos = [0, 1, 2, 3].map(blankInfo);
  for (let i = 0; i < auction.length; i++) {
    const { seat, call } = auction[i];
    const ctx = context(auction.slice(0, i), seat, infos, vul);
    merge(infos[seat], meaningFor(ctx, call));
  }
  return infos;
}

function meaningFor(ctx, call) {
  for (const r of candidates(ctx)) {
    if (r.pick) {
      const m = r.meaningOf(call);
      if (m || call === 'P') return m;
    } else if (r.call === call) {
      return r.meaning;
    }
  }
  return null;
}

/** The call this hand makes now. */
function chooseCall(auction, seat, hand, vul) {
  const infos = analyze(auction, vul);
  const ctx = context(auction, seat, infos, vul);
  const h = evaluate(hand);
  for (const r of candidates(ctx)) {
    const call = r.pick ? r.pick(h) : (r.test(h) ? r.call : null);
    if (call && ctx.legal.includes(call)) return call;
  }
  return 'P';
}

module.exports = { chooseCall, analyze, evaluate, legalCalls, HCP, LETTER, SUIT_OF };
