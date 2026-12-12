'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const tdp = require('../server/teendopaanch');

const VALUE = { 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14 };
const SUIT = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const cards = (spec) => spec.trim().split(/\s+/).map((t) => ({ rank: t.slice(0, -1), suit: SUIT[t.slice(-1)], value: VALUE[t.slice(0, -1)] }));
const id = (c) => `${c.rank}_${c.suit}`;

test('Teen Do Paanch: 30 cards, 7 to A in spades and hearts, 8 to A in the minors', () => {
  assert.equal(tdp.DECK.length, 30);
  assert.equal(tdp.DECK.filter((c) => c.suit === 'spades').length, 8);
  assert.equal(tdp.DECK.filter((c) => c.suit === 'clubs').length, 7);
  assert.ok(!tdp.DECK.some((c) => id(c) === '7_clubs' || id(c) === '7_diamonds'));
});

test('Teen Do Paanch: targets 5, 3, 2 go round with the deal; the 5 calls trump from five cards', () => {
  const g = tdp.createGame('T', { totalRounds: 6 });
  g.players = [{ name: 'A' }, { name: 'B' }, { name: 'C' }];
  tdp.dealRound(g);
  assert.equal(g.dealerSeat, 0);
  assert.deepEqual(g.targets, [2, 5, 3]);
  assert.equal(g.phase, 'trump_selection');
  assert.equal(g.currentSeat, 1);
  assert.ok(g.hands.every((h) => h.length === 5));
  assert.ok(tdp.chooseTrump(g, 0, 'hearts').error, 'only the player who needs 5 calls');
  assert.ok(!tdp.chooseTrump(g, 1, 'hearts').error);
  assert.ok(g.hands.every((h) => h.length === 10));
  assert.equal(g.phase, 'playing');
  assert.equal(g.currentSeat, 1, 'the trump caller leads');
  assert.deepEqual(tdp.targetsFor(1), [3, 2, 5]);
});

test('Teen Do Paanch: follow suit; trump beats the suit led', () => {
  const g = tdp.createGame('T', {});
  g.phase = 'playing';
  g.trumpSuit = 'spades';
  g.hands = [cards('Ah 7s'), cards('8h 9d'), cards('Kd 8s')];
  g.currentSeat = 0;
  assert.ok(!tdp.playCard(g, 0, 'A_hearts').error);
  assert.ok(!tdp.playCard(g, 1, '8_hearts').error);
  assert.ok(tdp.playCard(g, 1, '9_diamonds').error);
  const res = tdp.playCard(g, 2, '8_spades');
  assert.ok(res.trickComplete);
  assert.equal(res.winnerSeat, 2, 'a trump beats the ace of the suit led');
});

test('Teen Do Paanch: who pulls from whom after a deal', () => {
  assert.deepEqual(tdp.owedFrom([2, -1, -1]), [{ from: 0, to: 1 }, { from: 0, to: 2 }]);
  assert.deepEqual(tdp.owedFrom([1, 1, -2]), [{ from: 0, to: 2 }, { from: 1, to: 2 }]);
  assert.deepEqual(tdp.owedFrom([0, 0, 0]), []);
});

test('Teen Do Paanch: a pull hands back the highest card of the suit given', () => {
  const g = tdp.createGame('T', {});
  g.players = [{ name: 'A' }, { name: 'B' }, { name: 'C' }];
  g.phase = 'pulling';
  g.trumpSuit = 'hearts';
  g.dealerSeat = 2;
  g.owed = [{ from: 0, to: 1 }, { from: 0, to: 2 }];
  g.currentSeat = 0;
  g.hands = [cards('8c 9d 7s'), cards('Ac Kc 9h'), cards('8d 10s Js')];
  assert.ok(!tdp.pull(g, 0, '8_clubs').error);
  assert.ok(g.hands[0].some((c) => id(c) === 'A_clubs'), 'got the ace of clubs back');
  assert.ok(g.hands[1].some((c) => id(c) === '8_clubs'));
  // Nothing higher in diamonds than the 9 we give: it comes straight back.
  assert.ok(!tdp.pull(g, 0, '9_diamonds').error);
  assert.ok(g.hands[0].some((c) => id(c) === '9_diamonds'));
  assert.equal(g.phase, 'playing');
  assert.equal(g.pullLog.length, 2);
  // Only the two players involved see which cards moved.
  const view = tdp.getPublicState(g, 1);
  assert.ok(view.pullLog[0].gave);
  assert.equal(view.pullLog[1].gave, undefined);
});

test('Teen Do Paanch: each deal scores tricks minus target; highest total wins', () => {
  const g = tdp.createGame('T', { totalRounds: 3 });
  g.players = [{ name: 'A' }, { name: 'B' }, { name: 'C' }];
  g.roundNumber = 3;
  g.targets = [2, 5, 3];
  g.tricks = [3, 4, 3];
  g.scores = [0, 2, -1];
  g.trickHistory = new Array(9).fill({ trick: [], winner: 0 });
  g.currentTrick = cards('7s 8s 9s').map((card, seat) => ({ seat, card }));
  g.phase = 'trick_pause';
  g.lastTrickWinner = 1;
  const res = tdp.advanceAfterTrickPause(g);
  assert.ok(res.gameOver);
  assert.deepEqual(g.lastRoundSummary.diffs, [1, 0, 0]);
  assert.deepEqual(g.scores, [1, 2, -1]);
  assert.deepEqual(res.winningSeats, [1]);
});
