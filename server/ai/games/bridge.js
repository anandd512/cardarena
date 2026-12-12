'use strict';

/** Contract Bridge: the declarer plays both their hand and the face-up dummy. */

const core = require('../core');
const play = require('../play');
const reading = require('../reading');
const bidding = require('../bridge-bidding');
const engine = require('../../bridge');

const { teamOf, cardId } = core;
const HCP = bidding.HCP;
const LETTER = bidding.LETTER;

function legalFollow(hand, trick) {
  if (!trick.length) return hand;
  const led = trick[0].card.suit;
  const follow = hand.filter((c) => c.suit === led);
  return follow.length ? follow : hand;
}

/** Auction analysis is the same for every decision in a deal, so keep it on the game. */
function auctionInfo(game) {
  const key = `${game.roundNumber}|${game.auction.length}`;
  if (!game._aiAuction || game._aiAuction.key !== key) {
    Object.defineProperty(game, '_aiAuction', {
      value: { key, infos: bidding.analyze(game.auction, game.vulnerable) },
      enumerable: false, // keep it out of anything that serialises the game
      configurable: true,
      writable: true,
    });
  }
  return game._aiAuction.infos;
}

const rules = {
  name: 'bridge',
  team: true,
  solveAt: 8,
  sampleTries: 30,
  viewerOf(game, seat) {
    return game.contract && seat === game.contract.dummy ? game.contract.declarer : seat;
  },
  legal: (sim, seat) => legalFollow(sim.hands[seat], sim.trick),
  trump: (sim) => sim.trumpSuit,
  observe(game, k) {
    const c = game.contract;
    k.contract = c;
    k.trumpSuit = c ? engine.STRAIN_SUIT[c.strain] : null;
    k.vul = game.vulnerable.slice();
    if (c && game.dummyRevealed) k.known[c.dummy] = game.hands[c.dummy].map((x) => ({ ...x }));
    if (c && k.viewer === c.declarer) k.known[c.declarer] = game.hands[c.declarer].map((x) => ({ ...x }));
    k.infos = auctionInfo(game);
    k.playedBy = [[], [], [], []];
    for (const p of k.plays) k.playedBy[p.seat].push(p.card);
  },
  simFields: (k) => ({ trumpSuit: k.trumpSuit, contract: k.contract, vul: k.vul }),
  afterTrick() {},
  /** Last to play and let the opponents keep a trick: usually nothing higher (softer
   * than in other games, since declarers sometimes hold up an ace on purpose). */
  readTrick: (c) => reading.lastHandDidNotWin(c, c.k.trumpSuit, 0.35),
  /** The deal's score for our side, in hundreds. */
  utility(sim, seat) {
    const c = sim.contract;
    const side = teamOf(c.declarer);
    const taken = sim.tricks[c.declarer] + sim.tricks[c.dummy];
    const score = engine.scoreContract(c, taken, sim.vul[side]);
    return (teamOf(seat) === side ? score : -score) / 100;
  },
  policy(sim, seat, legal) {
    const declaring = teamOf(seat) === teamOf(sim.contract.declarer);
    if (!sim.trick.length) return play.leadToWin(sim, seat, legal, { declaring });
    return play.followToWin(sim, seat, legal);
  },
  sampleFirst: (c) => (c.value >= 11 ? 1 : 0), // place honours while there's room to respect point ranges
  /** Steer honours and suit lengths toward what each player's calls showed. */
  weight(k, s, card, partial) {
    const info = k.infos[s];
    if (!info) return 1;
    const already = k.playedBy[s];
    let w = 1;
    const pts = HCP[card.value] || 0;
    if (pts) {
      let have = 0;
      for (const c of partial) have += HCP[c.value] || 0;
      for (const c of already) have += HCP[c.value] || 0;
      if (have + pts > info.hcp[1]) w *= 0.08;
      else if (have < info.hcp[0]) w *= 1 + Math.min(3, (info.hcp[0] - have) / 3);
    }
    const letter = LETTER[card.suit];
    const [lo, hi] = info.len[letter];
    let n = 0;
    for (const c of partial) if (c.suit === card.suit) n++;
    for (const c of already) if (c.suit === card.suit) n++;
    if (n >= hi) w *= 0.05;
    else if (n < lo) w *= 1 + (lo - n) * 0.6;
    return w;
  },
  /** How far a sampled deal strays from what the auction showed (0 = consistent). */
  violation(k, hands) {
    let penalty = 0;
    for (const s of Object.keys(hands)) {
      const info = k.infos[s];
      if (!info) continue;
      const full = hands[s].concat(k.playedBy[s]);
      let hcp = 0;
      const len = { S: 0, H: 0, D: 0, C: 0 };
      for (const c of full) {
        hcp += HCP[c.value] || 0;
        len[LETTER[c.suit]]++;
      }
      if (hcp < info.hcp[0]) penalty += info.hcp[0] - hcp;
      if (hcp > info.hcp[1]) penalty += hcp - info.hcp[1];
      for (const l of Object.keys(len)) {
        const [lo, hi] = info.len[l];
        if (len[l] < lo) penalty += (lo - len[l]) * 2;
        if (len[l] > hi) penalty += (len[l] - hi) * 2;
      }
    }
    return penalty;
  },
};

/** The bot's call: see ../bridge-bidding.js. */
function chooseBid(game, seat) {
  return bidding.chooseCall(game.auction, seat, game.hands[seat], game.vulnerable);
}

module.exports = { rules, chooseBid, cardId };
