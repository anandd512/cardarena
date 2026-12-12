'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const hearts = require('../server/hearts');

const VALUE = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14 };
const SUIT = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const cards = (spec) => spec.trim().split(/\s+/).map((t) => ({ rank: t.slice(0, -1), suit: SUIT[t.slice(-1)], value: VALUE[t.slice(0, -1)] }));
const id = (c) => `${c.rank}_${c.suit}`;

test('Hearts scoring: hearts are 1, the Queen of Spades 13', () => {
  assert.equal(hearts.pointsOf(cards('Qs')[0]), 13);
  assert.equal(hearts.pointsOf(cards('2h')[0]), 1);
  assert.equal(hearts.pointsOf(cards('Ks')[0]), 0);
  const r = hearts.handScores([3, 13, 10, 0]);
  assert.deepEqual(r.added, [3, 13, 10, 0]);
  assert.equal(r.shooter, null);
});

test('Hearts scoring: shooting the moon gives everyone else 26', () => {
  const r = hearts.handScores([0, 26, 0, 0]);
  assert.deepEqual(r.added, [26, 0, 26, 26]);
  assert.equal(r.shooter, 1);
});

test('Hearts: the 2 of Clubs leads, no points on the first trick, hearts must be broken', () => {
  const hand = cards('2c Ah Qs 5d');
  assert.deepEqual(hearts.legalFor(hand, [], true, false).map(id), ['2_clubs']);
  const firstTrick = [{ seat: 0, card: cards('3c')[0] }];
  // Void in clubs on the first trick: no heart and no Queen of Spades.
  assert.deepEqual(hearts.legalFor(cards('Ah Qs 5d'), firstTrick, true, false).map(id), ['5_diamonds']);
  // Only points left: then anything goes.
  assert.equal(hearts.legalFor(cards('Ah Qs'), firstTrick, true, false).length, 2);
  // Leading later: no heart until broken (unless only hearts remain).
  assert.deepEqual(hearts.legalFor(cards('Ah 5d'), [], false, false).map(id), ['5_diamonds']);
  assert.equal(hearts.legalFor(cards('Ah 3h'), [], false, false).length, 2);
  assert.equal(hearts.legalFor(cards('Ah 5d'), [], false, true).length, 2);
});

test('Hearts: passing waits for all four, then swaps left; play starts with the 2 of Clubs', () => {
  const game = hearts.createGame('H1', { targetScore: 50 });
  assert.equal(game.targetScore, 50);
  hearts.dealRound(game);
  assert.equal(game.phase, 'passing');
  assert.equal(game.passDirection, 'left');
  const picks = game.hands.map((h) => h.slice(0, 3).map(id));
  assert.ok(hearts.passCards(game, 0, picks[0].slice(0, 2)).error, 'must pass exactly three');
  assert.ok(hearts.passCards(game, 0, ['B_x', 'C_y', 'D_z']).error, 'only cards you hold');
  for (let s = 0; s < 3; s++) assert.ok(!hearts.passCards(game, s, picks[s]).error);
  assert.equal(game.phase, 'passing');
  assert.ok(hearts.passCards(game, 0, picks[0]).error, 'cannot pass twice');
  const res = hearts.passCards(game, 3, picks[3]);
  assert.ok(res.passingComplete);
  assert.equal(game.phase, 'playing');
  for (let s = 0; s < 4; s++) {
    const to = (s + 1) % 4;
    for (const cid of picks[s]) {
      assert.ok(game.hands[to].some((c) => id(c) === cid), `seat ${to} received ${cid}`);
      assert.ok(!game.hands[s].some((c) => id(c) === cid), `seat ${s} gave away ${cid}`);
    }
    assert.equal(game.hands[s].length, 13);
  }
  assert.ok(game.hands[game.currentSeat].some((c) => id(c) === '2_clubs'));
});

test('Hearts: the passing cycle is left, right, across, hold', () => {
  const game = hearts.createGame('H2', {});
  const dirs = [];
  for (let i = 0; i < 5; i++) {
    hearts.dealRound(game);
    dirs.push(game.passDirection);
  }
  assert.deepEqual(dirs, ['left', 'right', 'across', 'hold', 'left']);
  assert.equal(game.phase, 'passing');
});

test('Hearts: other players never see your hand or what you passed', () => {
  const game = hearts.createGame('H3', {});
  hearts.dealRound(game);
  hearts.passCards(game, 0, game.hands[0].slice(0, 3).map(id));
  const view = hearts.getPublicState(game, 1);
  assert.ok(view.hands[0].every((c) => c.hidden));
  assert.equal(view.myPass, null);
  assert.deepEqual(view.passedSeats, [0]);
  assert.equal(hearts.getPublicState(game, 0).myPass.length, 3);
});
