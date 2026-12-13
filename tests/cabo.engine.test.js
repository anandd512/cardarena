'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const cabo = require('../server/cabo');

const SUIT = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs', R: 'red', B: 'black' };
const cards = (spec) => spec.trim().split(/\s+/).map((t) => ({ rank: t.slice(0, -1), suit: SUIT[t.slice(-1)] }));
const id = (c) => `${c.rank}_${c.suit}`;
const kinds = (spec) => (cabo.comboOf(cards(spec)) || { kind: null }).kind;

test('Cabo: the deck has 52 cards and two jokers; values A=1, faces 10, jokers 0', () => {
  assert.equal(cabo.DECK.length, 54);
  assert.equal(cabo.DECK.filter(cabo.isJoker).length, 2);
  assert.equal(cabo.handTotal(cards('As 10h Kd JKR 7c')), 1 + 10 + 10 + 0 + 7);
});

test('Cabo: discards are a single, a set, or a run of 3+ in one suit; a joker only goes alone', () => {
  assert.equal(kinds('9h'), 'single');
  assert.equal(kinds('JKR'), 'single');
  assert.equal(kinds('9h 9s'), 'set');
  assert.equal(kinds('9h 9s JKR'), null, 'a joker can\'t join a set');
  assert.equal(kinds('JKR JKB'), null, 'or pair with the other joker');
  assert.equal(kinds('4c 5c 6c'), 'run');
  assert.equal(kinds('4c JKB 6c'), null, 'or fill a run');
  assert.equal(kinds('Jd Qd Kd'), 'run');
  assert.equal(kinds('Ac 2c 3c'), 'run');
  assert.equal(kinds('4c 5c'), null, 'two in a row is not a run');
  assert.equal(kinds('4c 5d 6c'), null, 'mixed suits');
  assert.equal(kinds('4c 6c 7c'), null, 'a gap');
  assert.equal(kinds('Qc Kc Ac'), null, 'aces are low');
  // A run is kept in order; only its ends can be taken.
  const run = cabo.comboOf(cards('6c 4c 5c'));
  assert.deepEqual(run.cards.map(id), ['4_clubs', '5_clubs', '6_clubs']);
  assert.deepEqual(cabo.takeable({ cards: run.cards, kind: 'run' }).map(id), ['4_clubs', '6_clubs']);
});

function table(hands, discard = '5h') {
  const g = cabo.createGame('C', { playerCount: hands.length, targetScore: 100 });
  g.players = g.players.map((_, i) => ({ name: `P${i}` }));
  cabo.dealRound(g);
  g.hands = hands.map(cards);
  g.discard = { cards: cards(discard), kind: 'single', by: null };
  g.currentSeat = 0;
  return g;
}

test('Cabo: discard then draw, from the deck or the last discard; everyone sees pile takes', () => {
  const g = table(['Kh Ks 2c 3d 4s', 'Qh Qd 8c 9c 10c']);
  const deckBefore = g.deck.length;
  assert.ok(cabo.discardAndDraw(g, 0, ['K_hearts', 'K_spades'], '5_hearts').ok);
  assert.deepEqual(g.hands[0].map(id).sort(), ['2_clubs', '3_diamonds', '4_spades', '5_hearts'].sort());
  assert.deepEqual(g.knownHeld[0], ['5_hearts']);
  assert.equal(g.deck.length, deckBefore);
  assert.equal(g.discard.kind, 'set');
  assert.equal(g.currentSeat, 1);
  // Seat 1 may take either king, or draw blind.
  assert.ok(cabo.discardAndDraw(g, 1, ['8_clubs', '9_clubs', '10_clubs'], 'deck').ok);
  assert.equal(g.deck.length, deckBefore - 1);
  assert.equal(g.hands[1].length, 3);
  assert.ok(cabo.discardAndDraw(g, 0, ['2_clubs', '4_spades'], 'deck').error, 'not a set or run');
  assert.ok(cabo.discardAndDraw(g, 0, ['2_clubs'], '9_clubs').error, 'only the ends of a run');
});

test('Cabo: you may call with 9 or less', () => {
  const g = table(['5h 5s', 'Kh Qd']);
  assert.ok(cabo.callCabo(g, 0).error, '10 is too many');
  const ok = table(['5h 4s', 'Kh Qd']);
  const res = cabo.callCabo(ok, 0);
  assert.ok(res.roundEnd);
  assert.equal(ok.lastRoundSummary.success, true);
  assert.deepEqual(ok.scores, [0, 20]);
});

test('Cabo scoring: a caught caller adds 30; the lowest other hand scores nothing', () => {
  assert.deepEqual(cabo.scoreCall([6, 12, 20], 0), { success: true, added: [0, 12, 20] });
  assert.deepEqual(cabo.scoreCall([6, 6, 20], 0), { success: false, added: [36, 0, 20] });
  assert.deepEqual(cabo.scoreCall([7, 3, 5], 0), { success: false, added: [37, 0, 5] });
});

test('Cabo: the game ends when someone reaches the target; lowest wins', () => {
  const g = table(['As 2s', 'Kh Qd', '3c 3d']);
  g.scores = [40, 95, 60];
  const res = cabo.callCabo(g, 0);
  assert.ok(res.gameOver);
  assert.deepEqual(g.scores, [40, 115, 66]);
  assert.deepEqual(res.winningSeats, [0]);
});
