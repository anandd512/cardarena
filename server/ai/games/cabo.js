'use strict';

/**
 * Cabo (Yaniv family) AI.
 *
 * Plays fair: it sees its own hand, every discard so far, which cards each player took
 * from the pile (everyone saw those), card counts and how many turns each player has
 * had. It never looks at hidden cards.
 *
 * Each turn:
 *   1. Call Cabo (9 or less) when the chance that someone is level or lower is small,
 *      estimated by dealing the opponents' unknown cards many ways. Players who have
 *      had more turns have usually shed their high cards, so their unknown cards are
 *      dealt weighted toward low values.
 *   2. Otherwise try every legal discard (single, set, run) with every draw (the deck
 *      or a card from the last discard) and keep the one that leaves the best hand:
 *      the lowest total, with credit for pairs and near-runs that let us dump several
 *      cards next turn, and a little caution about showing everyone a card we take.
 */

const core = require('../core');
const engine = require('../../cabo');

const { makeRng } = core;
const { pointsOf, handTotal, comboOf, CALL_LIMIT } = engine;
const id = (c) => `${c.rank}_${c.suit}`;

/** Every legal discard from `hand` (never the whole hand). */
function discardOptions(hand) {
  const out = [];
  const n = hand.length;
  for (let mask = 1; mask < (1 << n) - 1; mask++) {
    const cards = hand.filter((_, i) => mask & (1 << i));
    const combo = comboOf(cards);
    if (combo) out.push({ cards, combo });
  }
  return out;
}

/** The most points one discard could shed from `hand`. */
function bestShed(hand) {
  let best = 0;
  for (const { cards } of discardOptions(hand.length > 1 ? hand : [])) {
    const pts = cards.reduce((a, c) => a + pointsOf(c), 0);
    if (pts > best) best = pts;
  }
  return best;
}

/**
 * How good a hand is to hold going into the next turn (lower is better): its total,
 * less the extra it could shed next turn beyond its single highest card.
 */
function handValue(hand) {
  const total = handTotal(hand);
  if (hand.length <= 1) return total;
  const single = Math.max(...hand.map(pointsOf));
  const multi = bestShed(hand);
  let value = total - 0.6 * (multi - single);
  if (total <= CALL_LIMIT) value -= 2; // could call next turn
  return value;
}

/** Cards whose whereabouts are unknown to `seat`. */
function unseenCards(game, seat) {
  const seen = new Set(game.hands[seat].map(id));
  for (const c of game.discard ? game.discard.cards : []) seen.add(id(c));
  for (const c of game.buried || []) seen.add(id(c));
  game.knownHeld.forEach((ids, s) => { if (s !== seat) for (const cid of ids) seen.add(cid); });
  return engine.DECK.filter((c) => !seen.has(id(c)));
}

/** Chance that some opponent's hand is at or below `mine`. */
function riskOfCalling(game, seat, mine, rng, samples = 300) {
  const pool = unseenCards(game, seat);
  const others = [];
  for (let s = 0; s < game.players.length; s++) if (s !== seat) others.push(s);
  let caught = 0;
  for (let n = 0; n < samples; n++) {
    const avail = pool.slice();
    let hit = false;
    for (const s of others) {
      const known = game.knownHeld[s].map((cid) => engine.DECK.find((c) => id(c) === cid)).filter(Boolean);
      let total = known.reduce((a, c) => a + pointsOf(c), 0);
      const turns = Math.min(game.turns[s] || 0, 6);
      for (let i = known.length; i < game.hands[s].length && avail.length; i++) {
        // Lower cards are likelier the longer a player has been shedding high ones.
        const ws = avail.map((c) => Math.exp(-0.025 * pointsOf(c) * turns));
        let r = rng() * ws.reduce((a, b) => a + b, 0);
        let pick = avail.length - 1;
        for (let j = 0; j < avail.length; j++) { r -= ws[j]; if (r <= 0) { pick = j; break; } }
        total += pointsOf(avail[pick]);
        avail.splice(pick, 1);
      }
      if (total <= mine) { hit = true; break; }
    }
    if (hit) caught++;
  }
  return caught / samples;
}

/** Should `seat` call Cabo now? */
function shouldCall(game, seat, rng, opts = {}) {
  const mine = handTotal(game.hands[seat]);
  if (mine > CALL_LIMIT) return false;
  const risk = riskOfCalling(game, seat, mine, rng, opts.callSamples ?? 300);
  // Cheap to be wrong with a tiny hand; with 8 or 9 be surer. The longer the deal goes,
  // the likelier someone else calls first, so accept a little more risk.
  const late = 0.03 * Math.max(0, (game.turns[seat] || 0) - 6);
  const limit = (mine <= 3 ? 0.5 : mine <= 6 ? 0.35 : 0.25) + late;
  return risk <= limit;
}

/** The best discard and draw for `seat`. */
function chooseMove(game, seat) {
  const hand = game.hands[seat];
  const pool = unseenCards(game, seat);
  const deckOk = game.deck.length + game.buried.length > 0;
  const takeable = engine.takeable(game.discard);
  let best = null;
  let bestScore = Infinity;
  for (const { cards, combo } of discardOptions(hand)) {
    const rest = hand.filter((c) => !cards.includes(c));
    const shed = cards.reduce((a, c) => a + pointsOf(c), 0);
    const draws = [];
    if (deckOk && pool.length) {
      let sum = 0;
      for (const c of pool) sum += handValue(rest.concat([c]));
      draws.push({ take: 'deck', score: sum / pool.length });
    }
    for (const t of takeable) {
      // Taking shows the card to everyone; a joker or ace is worth that, a 9 rarely is.
      draws.push({ take: id(t), score: handValue(rest.concat([t])) + 0.4 });
    }
    for (const d of draws) {
      const score = d.score - 0.01 * shed - (combo.kind !== 'single' ? 0.05 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = { type: 'discard', cardIds: combo.cards.map(id), take: d.take };
      }
    }
  }
  return best;
}

function chooseAction(game, seat, opts = {}) {
  const rng = opts.rng || makeRng(opts.seed);
  if (shouldCall(game, seat, rng, opts)) return { type: 'cabo' };
  return chooseMove(game, seat);
}

module.exports = { chooseAction, chooseMove, shouldCall, riskOfCalling, handValue, discardOptions, unseenCards };
