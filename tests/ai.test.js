'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const ai = require('../server/ai');
const judgement = require('../server/judgement');
const dehla = require('../server/dehla');

const FAST = { samples: 40, minSamples: 40, budgetMs: Infinity, bidSamples: 8, trumpSamples: 8 };
const VALUE = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14 };
const SUIT = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };

/** "Ah 10h 3c" → card objects */
function cards(spec) {
  return spec.trim().split(/\s+/).map((t) => {
    const rank = t.slice(0, -1);
    return { rank, suit: SUIT[t.slice(-1)], value: VALUE[rank] };
  });
}

/** Fills the other hands with unused cards so hand sizes are right. */
function fillHands(hands, sizes, used) {
  const taken = new Set(used.map((c) => `${c.rank}_${c.suit}`));
  const rest = [];
  for (const suit of Object.values(SUIT)) {
    for (const rank of Object.keys(VALUE)) if (!taken.has(`${rank}_${suit}`)) rest.push({ rank, suit, value: VALUE[rank] });
  }
  return hands.map((h, s) => h || rest.splice(0, sizes[s]));
}

function playFullRound(engine, gameType, seed) {
  const game = engine.createGame('T', { totalRounds: 9 });
  engine.dealRound(game);
  let n = 0;
  if (gameType === 'judgement') {
    while (game.phase === 'bidding') {
      const s = game.currentSeat;
      const bid = ai.chooseBid(game, s, { ...FAST, seed: seed + n++ });
      assert.ok(bid >= 6 && bid <= 13, `bid ${bid} out of range`);
      assert.ok(!engine.placeBid(game, s, bid).error);
    }
    engine.advanceAfterBiddingPause(game);
    assert.ok(!engine.chooseTrump(game, game.currentSeat, ai.chooseTrump(game, game.currentSeat, { ...FAST, seed })).error);
  }
  for (let guard = 0; guard < 80; guard++) {
    if (game.phase === 'trick_pause') {
      if (engine.advanceAfterTrickPause(game).roundEnd) return game;
      continue;
    }
    const s = game.currentSeat;
    const card = ai.chooseCard(game, s, { ...FAST, seed: seed + n++ });
    const res = engine.playCard(game, s, ai.cardId(card));
    assert.ok(!res.error, `${gameType}: ${res.error}`);
  }
  throw new Error('round did not finish');
}

test('AI plays complete rounds of both games without an illegal move', () => {
  for (let i = 0; i < 4; i++) {
    const j = playFullRound(judgement, 'judgement', 100 + i);
    assert.ok(['round_end', 'game_over'].includes(j.phase));
    const d = playFullRound(dehla, 'dehla', 200 + i);
    assert.ok(['round_end', 'game_over'].includes(d.phase));
  }
});

test('AI never peeks: shuffling unseen cards between opponents changes nothing', () => {
  let compared = 0;
  for (let trial = 0; trial < 6; trial++) {
    const engine = trial % 2 ? dehla : judgement;
    const game = engine.createGame('T', {});
    engine.dealRound(game);
    if (engine === judgement) {
      while (game.phase === 'bidding') engine.placeBid(game, game.currentSeat, 7);
      engine.advanceAfterBiddingPause(game);
      engine.chooseTrump(game, game.currentSeat, 'hearts');
    }
    // Play a couple of tricks so there's history (and maybe voids).
    for (let p = 0; p < 6 && game.phase === 'playing'; p++) {
      engine.playCard(game, game.currentSeat, ai.cardId(engine.getLegalCards(game, game.currentSeat)[0]));
      if (game.phase === 'trick_pause') engine.advanceAfterTrickPause(game);
    }
    const me = game.currentSeat;
    const [a, b] = [0, 1, 2, 3].filter((s) => s !== me);
    // Swap one same-suit card between two other players (keeps sizes and voids identical).
    const twin = structuredClone(game);
    const swap = twin.hands[a].find((c) => twin.hands[b].some((d) => d.suit === c.suit && d.rank !== c.rank));
    if (!swap) continue;
    const other = twin.hands[b].find((d) => d.suit === swap.suit && d.rank !== swap.rank);
    twin.hands[a] = twin.hands[a].map((c) => (c === swap ? other : c));
    twin.hands[b] = twin.hands[b].map((c) => (c === other ? swap : c));

    const opts = { ...FAST, seed: 4242 + trial };
    assert.equal(ai.cardId(ai.chooseCard(game, me, opts)), ai.cardId(ai.chooseCard(twin, me, opts)));
    compared++;
  }
  assert.ok(compared >= 3, 'enough positions were actually compared');
});

function dehlaState({ mine, trick, seat = 3, trump = null }) {
  const game = dehla.createGame('T', {});
  game.phase = 'playing';
  game.trumpSuit = trump;
  game.currentTrick = trick.map(([s, spec]) => ({ seat: s, card: cards(spec)[0] }));
  game.currentSeat = seat;
  const used = [...mine, ...game.currentTrick.map((t) => t.card)];
  const sizes = [0, 1, 2, 3].map((s) => (s === seat ? mine.length : mine.length - (game.currentTrick.some((t) => t.seat === s) ? 1 : 0)));
  game.hands = fillHands([0, 1, 2, 3].map((s) => (s === seat ? mine : null)), sizes, used);
  return game;
}

test('Dehla: feeds a 10 to a partner who is sure to win the trick', () => {
  // Seat 3 plays last; partner (seat 1) is winning with the A♥.
  const game = dehlaState({
    mine: cards('10h 4h Ks 5c 6d'),
    trick: [[0, '7h'], [1, 'Ah'], [2, '9h']],
  });
  assert.equal(ai.cardId(ai.chooseCard(game, 3, { ...FAST, seed: 1 })), '10_hearts');
});

test('Dehla: never hands a 10 to the opponents', () => {
  // Opponent (seat 2) is winning with the A♥; we can't beat it.
  const game = dehlaState({
    mine: cards('10h 3h Ks 5c 6d'),
    trick: [[0, '7h'], [1, '9h'], [2, 'Ah']],
  });
  assert.equal(ai.cardId(ai.chooseCard(game, 3, { ...FAST, seed: 2 })), '3_hearts');
});

test('Dehla: grabs a trick that has a 10 in it when it can', () => {
  // Opponent's 10♦ is on the table, winning; we can take it with the J♦.
  const game = dehlaState({
    mine: cards('Jd 2d Ks 5c 6h'),
    trick: [[0, '10d'], [1, '4d'], [2, '3d']],
  });
  assert.equal(ai.cardId(ai.chooseCard(game, 3, { ...FAST, seed: 3 })), 'J_diamonds');
});

function judgementState({ mine, trick, seat = 3, trump = 'spades', contractTeam = 1, target = 7 }) {
  const game = judgement.createGame('T', {});
  game.phase = 'playing';
  game.trumpSuit = trump;
  game.contractTeam = contractTeam;
  game.defenderTeam = 1 - contractTeam;
  game.contractTarget = target;
  game.defenderTarget = 14 - target;
  game.bids = [6, 7, 6, 6];
  game.trumpChooserSeat = 1;
  game.currentTrick = trick.map(([s, spec]) => ({ seat: s, card: cards(spec)[0] }));
  game.currentSeat = seat;
  const used = [...mine, ...game.currentTrick.map((t) => t.card)];
  const sizes = [0, 1, 2, 3].map((s) => (s === seat ? mine.length : mine.length - (game.currentTrick.some((t) => t.seat === s) ? 1 : 0)));
  game.hands = fillHands([0, 1, 2, 3].map((s) => (s === seat ? mine : null)), sizes, used);
  return game;
}

test('Judgement: last to play, wins the trick as cheaply as possible', () => {
  const game = judgementState({
    mine: cards('Kc Qc 2c 5h 6d 7d'),
    trick: [[0, '9c'], [1, '4c'], [2, '3c']],
  });
  assert.equal(ai.cardId(ai.chooseCard(game, 3, { ...FAST, seed: 4 })), 'Q_clubs');
});

test('Judgement: does not waste a high card when partner already has the trick', () => {
  const game = judgementState({
    mine: cards('Kh 3h 5c 6d 7d 8d'),
    trick: [[0, '9h'], [1, 'Ah'], [2, '4h']],
  });
  assert.equal(ai.cardId(ai.chooseCard(game, 3, { ...FAST, seed: 5 })), '3_hearts');
});

test('Judgement: trumps in to take a trick the opponents are winning', () => {
  const game = judgementState({
    mine: cards('4s 9s 5d 6d 7c 8c'), // no hearts
    trick: [[0, 'Ah'], [1, '3h'], [2, '5h']],
  });
  const card = ai.chooseCard(game, 3, { ...FAST, seed: 6 });
  assert.equal(card.suit, 'spades', 'should ruff');
  assert.equal(card.rank, '4', 'with the lowest trump');
});

function biddingState(mine, seat = 1) {
  const game = judgement.createGame('T', {});
  game.phase = 'bidding';
  game.currentSeat = seat;
  game.dealerSeat = 0;
  game.hands = fillHands([0, 1, 2, 3].map((s) => (s === seat ? mine : null)), [13, 13, 13, 13], mine);
  return game;
}

test('Judgement bids: a powerhouse bids high, a weak hand bids the minimum', () => {
  const strong = biddingState(cards('As Ks Qs Js 10s 9s Ah Kh Ad Kd Ac Kc 2h'));
  const weak = biddingState(cards('2s 3s 4h 5h 6h 2d 3d 4d 5c 6c 7c 8c 2c'));
  assert.ok(ai.chooseBid(strong, 1, { seed: 7, bidSamples: 10 }) >= 10);
  assert.equal(ai.chooseBid(weak, 1, { seed: 8, bidSamples: 10 }), 6);
});

test('Judgement bids: last bidder does not chase a contract it cannot make', () => {
  // Dealer is seat 0, so bidding goes 1, 2, 3 and seat 0 bids last.
  const game = biddingState(cards('2s 3s 4h 5h 6h 2d 3d 4d 5c 6c 7c Kc 2c'), 0);
  game.dealerSeat = 0;
  game.bids = [null, 9, 6, 9]; // opponents bid 18 in total, partner 6
  assert.equal(ai.chooseBid(game, 0, { seed: 9, bidSamples: 10 }), 6);
});

test('Judgement trump: calls the long, strong suit', () => {
  const game = judgement.createGame('T', {});
  game.phase = 'trump_selection';
  game.bids = [6, 9, 6, 6];
  game.currentSeat = 1;
  game.trumpChooserSeat = 1;
  const mine = cards('Ah Kh Qh 9h 7h 5h 3h 4s 6s 2d 8d 3c 9c');
  game.hands = fillHands([null, mine, null, null], [13, 13, 13, 13], mine);
  assert.equal(ai.chooseTrump(game, 1, { seed: 10, trumpSamples: 10 }), 'hearts');
});

// ─── Spades, Hearts, Bridge ──────────────────────────────────────────────────
const spades = require('../server/spades');
const hearts = require('../server/hearts');
const bridge = require('../server/bridge');

/** One full hand, AI in every seat: passing, bidding or auction, then play. */
function playFullHand(engine, gameType, seed) {
  const game = engine.createGame('T', {});
  engine.dealRound(game);
  let n = 0;
  if (game.phase === 'passing') {
    for (let s = 0; s < 4; s++) {
      const pass = ai.choosePass(game, s);
      assert.equal(new Set(pass).size, 3);
      assert.ok(!engine.passCards(game, s, pass).error);
    }
  }
  while (game.phase === 'bidding') {
    const s = game.currentSeat;
    const bid = ai.chooseBid(game, s, { ...FAST, seed: seed + n++ });
    const res = engine.placeBid(game, s, bid);
    assert.ok(!res.error, `${gameType} bid ${bid}: ${res.error}`);
  }
  if (game.phase === 'bidding_pause') engine.advanceAfterBiddingPause(game);
  for (let guard = 0; guard < 80 && !['round_end', 'game_over'].includes(game.phase); guard++) {
    if (game.phase === 'trick_pause') {
      engine.advanceAfterTrickPause(game);
      continue;
    }
    const s = game.currentSeat; // in Bridge this may be the dummy, played by the declarer
    const card = ai.chooseCard(game, s, { ...FAST, seed: seed + n++ });
    const res = engine.playCard(game, s, ai.cardId(card));
    assert.ok(!res.error, `${gameType}: ${res.error}`);
  }
  assert.ok(['round_end', 'game_over'].includes(game.phase), `${gameType} hand did not finish`);
  return game;
}

test('AI plays complete hands of Spades, Hearts and Bridge without an illegal move', () => {
  for (let i = 0; i < 2; i++) {
    playFullHand(spades, 'spades', 300 + i);
    const h = playFullHand(hearts, 'hearts', 400 + i);
    assert.equal(h.lastRoundSummary.handPoints.reduce((a, b) => a + b, 0), 26);
    const b = playFullHand(bridge, 'bridge', 500 + i);
    if (b.contract) assert.equal(b.tricks.reduce((x, y) => x + y, 0), 13);
  }
});

/**
 * Hearts, five cards each, eight tricks already played (each one all in one suit, so
 * no false voids). Seats 0–2 have played to this trick; seat 3, void in diamonds, holds
 * the Queen of Spades.
 */
function heartsState() {
  const game = hearts.createGame('T', {});
  game.phase = 'playing';
  game.heartsBroken = true;
  const history = [
    '4s 5s 6s 7s', '8s 9s 10s Js', '2c 3c 4c 5c', '6c 7c 8c 9c',
    '2d 3d 4d 6d', '7d 8d 10d Jd', '2h 3h 4h 5h', '6h 7h 8h 9h',
  ];
  game.trickHistory = history.map((spec) => {
    const trick = cards(spec).map((card, i) => ({ seat: i, card }));
    return { trick, winner: 3 - (trick.length - 1), points: trick.filter((t) => t.card.suit === 'hearts').length };
  });
  game.handPoints = [8, 0, 0, 0]; // seat 0 won the two heart tricks
  game.tricks = [8, 0, 0, 0];
  game.hands = [cards('As Qd Jc Jh'), cards('Ks Ad Qc Qh'), cards('3s 2s Kc Kh'), cards('Qs Ac 10c Ah 10h')];
  game.currentTrick = [[0, 'Kd'], [1, '5d'], [2, '9d']].map(([seat, spec]) => ({ seat, card: cards(spec)[0] }));
  game.currentSeat = 3;
  return game;
}

test('Hearts: void in the led suit, dumps the Queen of Spades on someone else', () => {
  assert.equal(ai.cardId(ai.chooseCard(heartsState(), 3, { ...FAST, seed: 11 })), 'Q_spades');
});

test('Hearts pass: gets rid of a short Queen of Spades and high hearts', () => {
  const game = hearts.createGame('T', {});
  hearts.dealRound(game);
  const mine = cards('Qs 4s Ah Kh 9h 3h 2d 5d 8d 7c 9c Jc 10c');
  game.hands = fillHands([mine, null, null, null], [13, 13, 13, 13], mine);
  const pass = ai.choosePass(game, 0);
  assert.ok(pass.includes('Q_spades'), `passed ${pass}`);
  assert.ok(pass.includes('A_hearts') && pass.includes('K_hearts'), `passed ${pass}`);
});

test('Spades Nil: ducks with the highest card that still loses', () => {
  const game = spades.createGame('T', {});
  game.phase = 'playing';
  game.bids = [3, 4, 3, 0];
  const mine = cards('Ah Qh 5h 2c 3d');
  game.currentTrick = [[0, 'Kh'], [1, '4h'], [2, '9h']].map(([seat, spec]) => ({ seat, card: cards(spec)[0] }));
  game.currentSeat = 3;
  game.hands = fillHands([null, null, null, mine], [4, 4, 4, 5], [...mine, ...game.currentTrick.map((t) => t.card)]);
  assert.equal(ai.cardId(ai.chooseCard(game, 3, { ...FAST, seed: 12 })), 'Q_hearts');
});

test('Spades bids: a powerhouse bids big, a weak hand bids Nil or 1', () => {
  const game = spades.createGame('T', {});
  spades.dealRound(game);
  const seat = game.currentSeat;
  const strong = cards('As Ks Qs Js 10s 9s Ah Kh Ad Kd Ac Kc 2h');
  game.hands = fillHands([0, 1, 2, 3].map((s) => (s === seat ? strong : null)), [13, 13, 13, 13], strong);
  assert.ok(ai.chooseBid(game, seat, { seed: 13, bidSamples: 10 }) >= 9);
  const weak = cards('2s 3h 4h 5h 6h 2d 3d 4d 5c 6c 7c 8c 2c');
  game.hands = fillHands([0, 1, 2, 3].map((s) => (s === seat ? weak : null)), [13, 13, 13, 13], weak);
  assert.ok(ai.chooseBid(game, seat, { seed: 14, bidSamples: 10 }) <= 1);
});

function bridgeCall(spec, auction = []) {
  const game = bridge.createGame('T', {});
  bridge.dealRound(game);
  const seat = (game.dealerSeat + auction.length) % 4;
  const mine = cards(spec);
  game.hands = fillHands([0, 1, 2, 3].map((s) => (s === seat ? mine : null)), [13, 13, 13, 13], mine);
  game.auction = auction.map((call, i) => ({ seat: (game.dealerSeat + i) % 4, call }));
  game.currentSeat = seat;
  return ai.chooseBid(game, seat);
}

test('Bridge bidding: natural openings and a simple response', () => {
  assert.equal(bridgeCall('As 3s Kh Qh 5h Ad 9d 7d 2d Kc Jc 8c 4c'), '1N'); // 17, balanced
  assert.equal(bridgeCall('As Ks Js 8s 4s Kh 7h 3h Qd 5d 2d 9c 6c'), '1S'); // 13, five spades
  assert.equal(bridgeCall('Js 8s 4s Kh 7h 3h 9d 5d 2d 9c 6c 4c 2c'), 'P'); // 4 points
  // Partner opened 1NT; 11 points, balanced, no four-card major: straight to game.
  assert.equal(bridgeCall('Qs 7s 3s 9h 4h Kd Qd 5d 3d Ac 8c 4c 2c', ['1N', 'P']), '3N');
});

// ─── Badam Satti, Cabo, Teen Do Paanch ───────────────────────────────────────
const badam = require('../server/badam');
const cabo = require('../server/cabo');
const teendopaanch = require('../server/teendopaanch');

const QUICK = { samples: 16, minSamples: 16, budgetMs: Infinity, trumpSamples: 8, pullSamples: 12, callSamples: 80 };

/** A whole match with the AI in every seat; every move must be legal. */
function playMatch(engine, options, seed) {
  const game = engine.createGame('T', options);
  game.players = game.players.map((_, i) => ({ name: `P${i}` }));
  let n = 0;
  for (let deal = 0; deal < 40 && game.phase !== 'game_over'; deal++) {
    engine.dealRound(game);
    for (let guard = 0; guard < 2000 && !['round_end', 'game_over'].includes(game.phase); guard++) {
      if (game.phase === 'trick_pause') {
        engine.advanceAfterTrickPause(game);
        continue;
      }
      const seat = game.currentSeat;
      const action = ai.chooseAction(game, seat, { ...QUICK, seed: seed + n++ });
      const res = engine.applyAction(game, seat, action);
      assert.ok(!res.error, `${game.gameType}: ${JSON.stringify(action)} → ${res.error}`);
    }
    assert.ok(['round_end', 'game_over'].includes(game.phase), `${game.gameType} deal did not finish`);
  }
  assert.equal(game.phase, 'game_over');
  return game;
}

test('AI plays whole matches of Badam Satti, Cabo and Teen Do Paanch without an illegal move', () => {
  for (const n of [2, 4, 6]) playMatch(badam, { playerCount: n, totalRounds: 3 }, 600 + n);
  for (const n of [3, 5]) playMatch(cabo, { playerCount: n, targetScore: 50 }, 700 + n);
  playMatch(teendopaanch, { totalRounds: 3 }, 800);
});

test('Badam Satti: keeps the 7 that blocks the opponent until last', () => {
  // Spades and diamonds are done, hearts are down to the 7. We hold the rest of the
  // hearts and the 7 of clubs; the opponent holds the other twelve clubs. Playing the
  // hearts first leaves them unable to move until we're out.
  const g = badam.createGame('T', { playerCount: 2 });
  g.players = [{ name: 'A' }, { name: 'B' }];
  badam.dealRound(g);
  const clubs = ['A', '2', '3', '4', '5', '6', '8', '9', '10', 'J', 'Q', 'K'].map((rank) => ({ rank, suit: 'clubs' }));
  g.hands = [['8', '9', '10', 'J', 'Q', 'K'].map((rank) => ({ rank, suit: 'hearts' })).concat([{ rank: '7', suit: 'clubs' }]), clubs];
  g.layout = { spades: { lo: 1, hi: 13 }, hearts: { lo: 1, hi: 7 }, diamonds: { lo: 1, hi: 13 }, clubs: null };
  g.history = [{ seat: 1, type: 'play', card: { rank: '7', suit: 'hearts' } }];
  g.currentSeat = 0;
  assert.deepEqual(ai.chooseAction(g, 0, { ...QUICK, seed: 21 }), { type: 'play', cardId: '8_hearts' });
});

function caboTable(hands, discard) {
  const g = cabo.createGame('T', { playerCount: hands.length });
  g.players = g.players.map((_, i) => ({ name: `P${i}` }));
  cabo.dealRound(g);
  const used = new Set();
  g.hands = hands.map((spec) => spec.trim().split(/\s+/).map((t) => {
    const card = cabo.DECK.find((c) => `${c.rank}${{ spades: 's', hearts: 'h', diamonds: 'd', clubs: 'c', red: 'R', black: 'B' }[c.suit]}` === t);
    used.add(`${card.rank}_${card.suit}`);
    return { ...card };
  }));
  g.discard = { cards: [cabo.DECK.find((c) => `${c.rank}_${c.suit}` === discard)], kind: 'single', by: hands.length - 1 };
  used.add(discard);
  g.deck = cabo.DECK.filter((c) => !used.has(`${c.rank}_${c.suit}`)).map((c) => ({ ...c }));
  g.buried = [];
  g.currentSeat = 0;
  return g;
}

test('Cabo: sheds the pair of kings and takes the ace from the pile', () => {
  const g = caboTable(['Kh Ks 2c 3d 4s', 'Qh Qd 8c 9c 10c'], 'A_clubs');
  const move = ai.chooseAction(g, 0, { ...QUICK, seed: 31 });
  assert.equal(move.type, 'discard');
  assert.deepEqual(move.cardIds.slice().sort(), ['K_hearts', 'K_spades']);
  assert.equal(move.take, 'A_clubs');
});

test('Cabo: calls with a tiny hand, but not with 9 when an opponent is surely lower', () => {
  const low = caboTable(['As JKR', 'Kh Qd 9c 8c', 'Ks Qs 9d 8d'], '5_hearts');
  assert.deepEqual(ai.chooseAction(low, 0, { ...QUICK, seed: 32 }), { type: 'cabo' });
  // Seat 1 has two cards, and everyone saw them take the joker and the ace of diamonds.
  const risky = caboTable(['4s 5h', 'JKB Ad', 'Ks Qs 9d 8d'], '7_hearts');
  risky.knownHeld[1] = ['JK_black', 'A_diamonds'];
  assert.notEqual(ai.chooseAction(risky, 0, { ...QUICK, seed: 33 }).type, 'cabo');
});

test('Teen Do Paanch trump: calls the long, strong suit', () => {
  const g = teendopaanch.createGame('T', {});
  g.players = [{ name: 'A' }, { name: 'B' }, { name: 'C' }];
  teendopaanch.dealRound(g);
  const caller = g.currentSeat;
  const mine = cards('As Ks Qs 10s 8h');
  const others = teendopaanch.DECK.filter((c) => !mine.some((m) => m.rank === c.rank && m.suit === c.suit));
  g.hands = [0, 1, 2].map((s) => (s === caller ? mine : others.splice(0, 5)));
  g.stock = others;
  assert.deepEqual(ai.chooseAction(g, caller, { ...QUICK, seed: 34 }), { type: 'trump', suit: 'spades' });
});
