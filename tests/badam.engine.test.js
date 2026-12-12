'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const badam = require('../server/badam');

const SUIT = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const cards = (spec) => spec.trim().split(/\s+/).map((t) => ({ rank: t.slice(0, -1), suit: SUIT[t.slice(-1)] }));
const id = (c) => `${c.rank}_${c.suit}`;

function game(n, hands) {
  const g = badam.createGame('B', { playerCount: n, totalRounds: 3 });
  g.players = g.players.map((_, i) => ({ name: `P${i}` }));
  badam.dealRound(g);
  if (hands) {
    g.hands = hands.map(cards);
    g.currentSeat = g.hands.findIndex((h) => h.some((c) => id(c) === '7_hearts'));
  }
  return g;
}

test('Badam Satti: the deck is shared out among 2 to 6 players, 7 of Hearts holder starts', () => {
  for (const n of [2, 3, 4, 5, 6]) {
    const g = game(n);
    assert.equal(g.players.length, n);
    assert.equal(g.hands.reduce((a, h) => a + h.length, 0), 52);
    const sizes = g.hands.map((h) => h.length);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
    assert.ok(g.hands[g.currentSeat].some((c) => id(c) === '7_hearts'));
  }
  assert.equal(badam.createGame('B', { playerCount: 9 }).players.length, 4);
});

test('Badam Satti: only the 7 of Hearts can open; then 7s and next cards up or down fit', () => {
  const g = game(2, ['7h 8h 6s', '7s 6h 9h']);
  assert.deepEqual(badam.getLegalCards(g, 0).map(id), ['7_hearts']);
  assert.ok(badam.playCard(g, 0, '8_hearts').error);
  assert.ok(!badam.playCard(g, 0, '7_hearts').error);
  assert.deepEqual(badam.getLegalCards(g, 1).map(id).sort(), ['6_hearts', '7_spades']);
  assert.ok(badam.playCard(g, 1, '9_hearts').error, '9 does not touch the 7');
  assert.ok(!badam.playCard(g, 1, '6_hearts').error);
  assert.deepEqual(g.layout.hearts, { lo: 6, hi: 7 });
  assert.deepEqual(badam.getLegalCards(g, 0).map(id), ['8_hearts']);
});

test('Badam Satti: you must play if you can, and pass only if you can\'t', () => {
  const g = game(2, ['7h 2c Kd', '8h 9h 3c']);
  badam.playCard(g, 0, '7_hearts');
  assert.ok(badam.pass(g, 1).error, 'holding the 8♥, seat 1 must play');
  badam.playCard(g, 1, '8_hearts');
  assert.ok(!badam.pass(g, 0).error, 'nothing fits for seat 0');
  assert.equal(g.history[g.history.length - 1].type, 'pass');
  assert.equal(g.currentSeat, 1);
});

test('Badam Satti: the first player out wins the deal; the rest score their cards', () => {
  const g = game(3, ['7h', '8h Kd As', '6h 10c']);
  const res = badam.playCard(g, 0, '7_hearts');
  assert.ok(res.roundEnd && !res.gameOver);
  assert.deepEqual(g.lastRoundSummary.penalties, [0, 8 + 13 + 1, 6 + 10]);
  assert.deepEqual(g.scores, [0, 22, 16]);
});

test('Badam Satti: lowest total after the last deal wins the match', () => {
  const g = game(2, ['7h', '8h']);
  g.roundNumber = g.totalRounds;
  g.scores = [10, 5];
  const res = badam.playCard(g, 0, '7_hearts');
  assert.ok(res.gameOver);
  assert.deepEqual(g.scores, [10, 13]);
  assert.deepEqual(res.winningSeats, [0]);
});
