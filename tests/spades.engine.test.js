'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const spades = require('../server/spades');

const VALUE = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14 };
const SUIT = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const cards = (spec) => spec.trim().split(/\s+/).map((t) => ({ rank: t.slice(0, -1), suit: SUIT[t.slice(-1)], value: VALUE[t.slice(0, -1)] }));

test('Spades scoring: contract made, overtricks are bags', () => {
  // Team 0 bids 4 + 3 = 7 and takes 9: 70 + 2 bags.
  const r = spades.scoreTeam([4, 2, 3, 2], [5, 1, 4, 3], 0, 0);
  assert.equal(r.points, 72);
  assert.equal(r.bags, 2);
  assert.equal(r.bagTotal, 2);
  assert.equal(r.set, false);
});

test('Spades scoring: a set loses ten per trick bid and earns no bags', () => {
  const r = spades.scoreTeam([5, 2, 4, 2], [3, 4, 4, 2], 0, 3);
  assert.equal(r.points, -90);
  assert.equal(r.bags, 0);
  assert.equal(r.bagTotal, 3);
  assert.equal(r.set, true);
});

test('Spades scoring: the tenth bag costs 100 and the count rolls over', () => {
  const r = spades.scoreTeam([3, 3, 3, 3], [5, 3, 3, 2], 0, 8);
  // bid 6, took 8: 60 + 2 bags = 62, then 8 + 2 = 10 bags → −100, back to 0.
  assert.equal(r.points, 62 - 100);
  assert.equal(r.bagPenalty, true);
  assert.equal(r.bagTotal, 0);
});

test('Spades scoring: Nil made and Nil busted; a Nil bidder\'s tricks are bags', () => {
  const made = spades.scoreTeam([0, 3, 4, 3], [0, 3, 6, 4], 0, 0);
  assert.equal(made.points, 100 + 40 + 2);
  assert.deepEqual(made.nils, [{ seat: 0, made: true }]);

  const busted = spades.scoreTeam([0, 3, 4, 3], [2, 3, 4, 4], 0, 0);
  // Nil fails (−100); partner made exactly 4 (+40); the Nil bidder's 2 tricks are bags.
  assert.equal(busted.points, -100 + 40 + 2);
  assert.equal(busted.bags, 2);
});

test('Spades: spades cannot be led until broken, unless that is all you hold', () => {
  const hand = cards('As 4s Kh 2d');
  assert.deepEqual(spades.legalFor(hand, [], false).map((c) => c.suit), ['hearts', 'diamonds']);
  assert.equal(spades.legalFor(hand, [], true).length, 4);
  assert.equal(spades.legalFor(cards('As 4s'), [], false).length, 2);
  // Following: must follow the led suit; void → anything (including a spade).
  const trick = [{ seat: 1, card: cards('5c')[0] }];
  assert.equal(spades.legalFor(hand, trick, false).length, 4);
});

test('Spades: bids accept Nil and 1–13, then the left of the dealer leads', () => {
  const game = spades.createGame('S1', { targetScore: 200 });
  assert.equal(game.targetScore, 200);
  spades.dealRound(game);
  assert.equal(game.phase, 'bidding');
  assert.ok(spades.placeBid(game, game.currentSeat, 14).error);
  assert.ok(spades.placeBid(game, game.currentSeat, 2.5).error);
  for (const bid of [0, 3, 4, 2]) assert.ok(!spades.placeBid(game, game.currentSeat, bid).error);
  assert.equal(game.phase, 'playing');
  assert.equal(game.currentSeat, (game.dealerSeat + 1) % 4);
});

test('Spades: unknown target scores fall back to 300', () => {
  assert.equal(spades.createGame('S2', { targetScore: 999 }).targetScore, 300);
});
