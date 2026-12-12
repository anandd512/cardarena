'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const bridge = require('../server/bridge');

const id = (c) => `${c.rank}_${c.suit}`;
const c = (level, strain, doubled = 0) => ({ level, strain, doubled });

test('Bridge scoring: part scores, games and overtricks', () => {
  assert.equal(bridge.scoreContract(c(2, 'H'), 8, false), 110);
  assert.equal(bridge.scoreContract(c(1, 'N'), 8, false), 120);
  assert.equal(bridge.scoreContract(c(4, 'S'), 10, false), 420);
  assert.equal(bridge.scoreContract(c(4, 'S'), 10, true), 620);
  assert.equal(bridge.scoreContract(c(3, 'N'), 10, false), 430);
  assert.equal(bridge.scoreContract(c(5, 'D'), 11, true), 600);
});

test('Bridge scoring: slams', () => {
  assert.equal(bridge.scoreContract(c(6, 'S'), 12, true), 1430);
  assert.equal(bridge.scoreContract(c(6, 'C'), 12, false), 920);
  assert.equal(bridge.scoreContract(c(7, 'N'), 13, true), 2220);
});

test('Bridge scoring: doubled and redoubled contracts', () => {
  // 2♥ doubled making: 120 trick score is game, plus 50 for the insult.
  assert.equal(bridge.scoreContract(c(2, 'H', 1), 8, false), 470);
  // Doubled overtricks: 100 each not vulnerable, 200 vulnerable.
  assert.equal(bridge.scoreContract(c(2, 'H', 1), 9, false), 570);
  assert.equal(bridge.scoreContract(c(2, 'H', 1), 9, true), 870);
  // Redoubled 1♣ making: 80 trick score (part score) + 50 + 100.
  assert.equal(bridge.scoreContract(c(1, 'C', 2), 7, false), 230);
});

test('Bridge scoring: undertricks', () => {
  assert.equal(bridge.scoreContract(c(4, 'S'), 8, false), -100);
  assert.equal(bridge.scoreContract(c(4, 'S'), 8, true), -200);
  assert.equal(bridge.scoreContract(c(4, 'S', 1), 7, false), -500);
  assert.equal(bridge.scoreContract(c(4, 'S', 1), 6, false), -800);
  assert.equal(bridge.scoreContract(c(4, 'S', 1), 8, true), -500);
  assert.equal(bridge.scoreContract(c(4, 'S', 2), 9, true), -400);
});

test('Bridge: vulnerability follows the four-deal cycle', () => {
  assert.deepEqual(bridge.vulnerabilityFor(1, 0), [false, false]);
  assert.deepEqual(bridge.vulnerabilityFor(2, 1), [false, true]);
  assert.deepEqual(bridge.vulnerabilityFor(3, 2), [true, false]);
  assert.deepEqual(bridge.vulnerabilityFor(4, 3), [true, true]);
  assert.deepEqual(bridge.vulnerabilityFor(5, 0), [false, false]);
});

test('Bridge: legal calls — higher bids only, double opponents, redouble when doubled', () => {
  const open = bridge.legalCalls([], 0);
  assert.ok(open.includes('1C') && open.includes('7N') && !open.includes('X'));
  assert.equal(open.length, 36);
  const after1H = [{ seat: 0, call: '1H' }];
  const west = bridge.legalCalls(after1H, 1);
  assert.ok(west.includes('X') && west.includes('1S') && !west.includes('1D') && !west.includes('1H'));
  assert.ok(!bridge.legalCalls([...after1H, { seat: 1, call: 'P' }], 2).includes('X'), 'cannot double partner');
  const doubled = [...after1H, { seat: 1, call: 'X' }];
  assert.ok(bridge.legalCalls(doubled, 2).includes('XX'));
  assert.ok(!bridge.legalCalls(doubled, 3).includes('XX'));
});

function auction(game, calls) {
  let res;
  for (const call of calls) {
    res = bridge.placeBid(game, game.currentSeat, call);
    assert.ok(!res.error, `${call}: ${res.error}`);
  }
  return res;
}

test('Bridge: the first of the winning side to name the strain declares', () => {
  const game = bridge.createGame('B1', { totalRounds: 4 });
  bridge.dealRound(game);
  assert.equal(game.currentSeat, game.dealerSeat);
  const d = game.dealerSeat;
  // Dealer opens 1♠, partner raises to 3♠, dealer bids 4♠: the dealer named spades first.
  const res = auction(game, ['1S', 'P', '3S', 'P', '4S', 'P', 'P', 'P']);
  assert.ok(res.biddingComplete);
  assert.deepEqual(
    { level: game.contract.level, strain: game.contract.strain, declarer: game.contract.declarer, dummy: game.contract.dummy },
    { level: 4, strain: 'S', declarer: d, dummy: (d + 2) % 4 },
  );
  bridge.advanceAfterBiddingPause(game);
  assert.equal(game.phase, 'playing');
  assert.equal(game.currentSeat, (d + 1) % 4, 'the left of the declarer leads');
});

test('Bridge: four passes throw the deal in', () => {
  const game = bridge.createGame('B2', { totalRounds: 4 });
  bridge.dealRound(game);
  const res = auction(game, ['P', 'P', 'P', 'P']);
  assert.ok(res.roundEnd);
  assert.equal(game.phase, 'round_end');
  assert.equal(game.lastRoundSummary.passedOut, true);
  assert.deepEqual(game.teamScore, [0, 0]);
});

test('Bridge: the dummy appears after the opening lead and the declarer plays it', () => {
  const game = bridge.createGame('B3', { totalRounds: 4 });
  bridge.dealRound(game);
  auction(game, ['1N', 'P', 'P', 'P']);
  bridge.advanceAfterBiddingPause(game);
  const { declarer, dummy } = game.contract;
  const leader = game.currentSeat;
  const defenderView = () => bridge.getPublicState(game, (declarer + 3) % 4);
  assert.ok(defenderView().hands[dummy].every((x) => x.hidden), 'dummy hidden before the lead');

  const lead = bridge.getLegalCards(game, leader)[0];
  assert.ok(!bridge.playCard(game, leader, id(lead)).error);
  assert.ok(defenderView().hands[dummy].every((x) => !x.hidden), 'dummy face up after the lead');
  assert.equal(game.currentSeat, dummy);
  assert.equal(bridge.actorSeat(game), declarer, 'the declarer acts for the dummy');
  const declarerView = bridge.getPublicState(game, declarer);
  assert.ok(declarerView.legalCards.length > 0);
  assert.ok(declarerView.legalCards.every((cid) => game.hands[dummy].some((x) => id(x) === cid)));
  assert.equal(bridge.getPublicState(game, dummy).legalCards.length, 0, 'the dummy cannot play');
  assert.equal(bridge.playSeatFor(game, declarer), dummy);
});

test('Bridge: the match lasts the chosen number of deals', () => {
  assert.equal(bridge.createGame('B4', { totalRounds: 12 }).totalRounds, 12);
  assert.equal(bridge.createGame('B5', { totalRounds: 5 }).totalRounds, 8);
});
