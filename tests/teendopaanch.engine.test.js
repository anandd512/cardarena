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

test('Teen Do Paanch: a pull draws one card blind, then gives any card back', () => {
  const g = tdp.createGame('T', {});
  g.players = [{ name: 'A' }, { name: 'B' }, { name: 'C' }];
  g.dealerSeat = 2;
  g.trumpSuit = 'hearts';
  g.stock = [];
  g.hands = [cards('8c 9d 7s'), cards('Ac Kc 9h'), cards('8d 10s Js')];
  g.owed = [{ from: 0, to: 1 }, { from: 0, to: 2 }];
  g.phase = 'trump_selection';
  g.currentSeat = 0;
  // Starting play with pulls owed goes to the pulling phase.
  g.hands[0].push(...cards('7h'));
  g.phase = 'pulling';
  g.pullStep = null;
  tdp.applyAction(g, 0, { type: 'give', cardId: '8_clubs' }); // too early: must draw first
  assert.ok(tdp.giveCard(g, 0, '8_clubs').error);

  // Begin the first pull the way the engine does.
  g.currentSeat = 0;
  g.pullStep = 'take';
  g.pullOrder = ['K_clubs', 'A_clubs', '9_hearts'];
  assert.ok(tdp.takeCard(g, 0, 7).error, 'only one of their cards');
  assert.ok(tdp.takeCard(g, 1, 0).error, 'only the puller draws');
  assert.ok(!tdp.takeCard(g, 0, 1).error);
  assert.ok(g.hands[0].some((c) => id(c) === 'A_clubs'), 'drew the card at that position');
  assert.ok(!g.hands[1].some((c) => id(c) === 'A_clubs'));
  assert.equal(g.pullStep, 'give');
  const view = tdp.getPublicState(g, 0);
  assert.equal(view.pull.taken.rank, 'A', 'the puller sees what they drew');
  assert.equal(tdp.getPublicState(g, 2).pull.taken, null, 'others do not');
  assert.ok(!tdp.giveCard(g, 0, '7_spades').error);
  assert.ok(g.hands[1].some((c) => id(c) === '7_spades'));
  assert.equal(g.pullLog.length, 1);
  assert.equal(g.pullLog[0].took.rank, 'A');
  // Next pull, from seat 2: their cards are shuffled into a fresh blind order.
  assert.equal(g.currentSeat, 0);
  assert.equal(g.pullStep, 'take');
  assert.equal(g.pullOrder.length, 3);
  assert.ok(!tdp.takeCard(g, 0, 0).error);
  assert.ok(!tdp.giveCard(g, 0, g.hands[0][0].rank + '_' + g.hands[0][0].suit).error);
  assert.equal(g.phase, 'playing');
  // Only the two players involved see which cards moved.
  const other = tdp.getPublicState(g, 1);
  assert.ok(other.pullLog[0].gave);
  assert.equal(other.pullLog[1].gave, undefined);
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
