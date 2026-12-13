'use strict';

/** How to play, per game (shown one game at a time). */
window.GAME_RULES = (function () {
  return {
    judgement: {
      summary: 'Two teams of two. Bid on how many tricks your team can take, call trump if your team bids highest, then take enough tricks to hit your target.',
      goal: 'Win more rounds than the other team. A round is won by reaching your trick target first.',
      steps: [
        'Partners sit opposite each other. Everyone gets 13 cards.',
        '<strong>Bid.</strong> Each player bids how many of the 13 tricks they think their team can take, from 6 to 13.',
        '<strong>Trump.</strong> Partners\' bids are added up. The team with the higher total wins the bid, and its higher bidder picks the trump suit.',
        '<strong>Targets.</strong> The bid winners must take as many tricks as their higher bid (not the total). The other team must take the rest: 14 minus that number.',
        '<strong>Play.</strong> The trump picker leads first. Follow the suit that was led if you can; if you can\'t, play anything, including trump.',
        '<strong>Tricks.</strong> The highest trump wins the trick. With no trump in it, the highest card of the led suit wins. The winner leads next.',
        'The round ends as soon as a team reaches its target.',
      ],
      winning: 'Win more than half the rounds (4 of 7, for example) and the match is yours.',
      details: [
        'Tied bid totals go to the team whose player bid first that round.',
        'If partners bid the same, the later bidder picks trump.',
        'Out of time? A bid becomes 6, trump becomes Spades, and a card is played for you.',
      ],
    },
    dehla: {
      summary: 'Two teams of two, no bidding. Capture the tricks that contain the four 10s (dehlas).',
      goal: 'Win a round by capturing at least three of the four 10s.',
      steps: [
        'Partners sit opposite each other. Everyone gets 13 cards.',
        'The player to the dealer\'s right leads. Follow the suit that was led if you can.',
        '<strong>Trump appears mid-round.</strong> There\'s no trump at the start. The first time someone can\'t follow suit, the suit they play becomes trump for the rest of the round.',
        'If another player in that same trick also can\'t follow and plays a different suit, their suit becomes trump instead.',
        'The highest trump wins a trick. With no trump in it, the highest card of the led suit wins. The winner leads next.',
        'Any 10s in a trick go to the team that wins it.',
      ],
      winning: 'Capture 3 or 4 tens to win the round (2–2 is a draw). The team that wins the most rounds takes the match.',
      details: [
        'Out of time? A card is played for you.',
      ],
    },
    spades: {
      summary: 'Two teams of two. Spades are always trump. Each player bids the tricks they\'ll take, and the team must make its combined bid.',
      goal: 'Be the first team to reach the target score (300 points in a standard game).',
      steps: [
        'Partners sit opposite each other. Everyone gets 13 cards.',
        '<strong>Bid.</strong> Each player bids how many tricks they expect to take, from 1 to 13. Partners\' bids add up to the team\'s contract.',
        '<strong>Nil.</strong> You can bid Nil instead: you promise to take no tricks at all. Your partner\'s bid stands on its own.',
        '<strong>Play.</strong> The player left of the dealer leads. Follow suit if you can; if you can\'t, play anything. A spade beats every other suit.',
        'You can\'t lead a spade until spades are <strong>broken</strong> (someone has trumped with one), unless you hold nothing else.',
      ],
      winning: 'Make your contract: 10 points per trick bid, plus 1 for each extra trick (a <em>bag</em>). Miss it and you lose 10 per trick bid. Nil is worth +100 if you take no tricks, −100 if you take any. Every 10 bags cost 100 points, so don\'t overshoot.',
      details: [
        'The game ends when a team reaches the target score. If both do, the higher score wins.',
        'A team that falls to −200 loses straight away.',
        'Tricks won by a Nil bidder count as bags for the team, not toward the partner\'s bid.',
        'Out of time? A bid or a card is chosen for you.',
      ],
    },
    hearts: {
      summary: 'Every player for themselves. Avoid taking hearts and the Queen of Spades. The lowest score wins.',
      goal: 'Have the lowest score when someone reaches the target (100 points in a standard game).',
      steps: [
        'Everyone gets 13 cards. There\'s no trump.',
        '<strong>Pass.</strong> Before play, pass 3 cards: to the left, then right, then across. Every fourth hand there\'s no passing.',
        '<strong>Play.</strong> Whoever has the 2 of Clubs leads it. Follow suit if you can; if you can\'t, play anything. The highest card of the led suit wins.',
        'No hearts or Queen of Spades on the first trick, unless your hand leaves no choice.',
        'You can\'t lead a heart until hearts are <strong>broken</strong> (someone has thrown one on another suit), unless you hold only hearts.',
      ],
      winning: 'Each heart you take is 1 point and the Queen of Spades is 13. Take all of them (<em>shoot the moon</em>) and everyone else gets 26 instead of you.',
      details: [
        'If the lowest score is tied when the game ends, play continues until there\'s a single winner.',
        'Out of time? Cards are passed or played for you.',
      ],
    },
    bridge: {
      summary: 'Two partnerships. Bid for the right to name trump, then the declarer plays both their own hand and their partner\'s, laid face up as the dummy.',
      goal: 'Score the most points over the match (8 deals in a standard game).',
      steps: [
        'Partners sit opposite each other. Everyone gets 13 cards. The dealer calls first.',
        '<strong>Auction.</strong> Each call is a bid (a level 1–7 and a strain: ♣, ♦, ♥, ♠ or NT), Pass, Double or Redouble. Every bid must be higher than the last: a higher level, or the same level in a higher strain.',
        'A bid of 3♥ promises 9 tricks (6 + 3) with hearts as trump. The auction ends after three passes in a row.',
        '<strong>Declarer.</strong> Whoever first named the final strain for the winning side becomes the declarer. Their partner is the dummy.',
        '<strong>Play.</strong> The player left of the declarer leads. Then the dummy\'s cards go face up, and the declarer plays them too. Follow suit if you can.',
      ],
      winning: 'Make the contract to score it: 20 per trick for ♣/♦, 30 for ♥/♠, 40 then 30 for NT, plus bonuses for game, slam and doubled contracts. Go down and the defenders score instead. Vulnerable sides win and lose more.',
      details: [
        'Vulnerability follows the four-deal Chicago cycle: nobody on the first deal, the dealer\'s side on the second and third, and both sides on the fourth.',
        'A deal where all four players pass is thrown in with no score.',
        'If you are the dummy, sit back: your partner plays your cards.',
        'Out of time? Your call becomes Pass, and a card is played for you.',
      ],
    },
    badam: {
      summary: 'Sevens, for 2 to 6 players. Build the four suits out from their 7s, and be the first to get rid of your cards.',
      goal: 'Have the fewest penalty points after the agreed number of deals.',
      steps: [
        'The whole deck is dealt out (some players may have one card more).',
        'Whoever holds the <strong>7 of Hearts</strong> starts by playing it.',
        'On your turn, play one card that fits: <strong>any 7</strong> (which opens that suit), or the <strong>next card up or down</strong> from a suit already open: 8, 9, 10, J, Q, K going up and 6, 5, 4, 3, 2, A going down.',
        'If you can play, you must. If nothing fits, you pass.',
        'The deal ends as soon as someone plays their last card.',
      ],
      winning: 'Everyone else scores the cards left in their hand: A = 1, 2–10 at face value, J = 11, Q = 12, K = 13. Lowest total after the last deal wins.',
      details: [
        'Holding a card other players need (a 7, or the next card in a row) slows them down, but don\'t get stuck with it at the end.',
        'Out of time? A card is played (or a pass made) for you.',
      ],
    },
    cabo: {
      summary: 'For 2 to 6 players. Get your hand as low as you can by shedding cards, then call Cabo when you think you\'re lowest.',
      goal: 'Have the lowest score when someone reaches the target (100 points in a standard game).',
      steps: [
        'Everyone gets 5 cards. The deck has two jokers. Cards count: A = 1, 2–10 face value, J, Q, K = 10, jokers 0.',
        '<strong>Your turn: discard, then draw.</strong> Discard one card, a <strong>set</strong> (two or more of the same rank), or a <strong>run</strong> (three or more in a row in one suit; A is low). A joker is worth 0 and can only be discarded on its own, never in a set or run.',
        'Then draw one card: the top of the deck, or one of the cards the previous player just discarded (any card of a set, an end card of a run).',
        '<strong>Call Cabo!</strong> Instead of playing, call when your hand totals <strong>9 or less</strong>. Everyone shows their hand.',
      ],
      winning: 'If every other hand is higher, you score 0 and everyone else scores their hand. If anyone ties or beats you, you score your hand plus 30, the lowest other hand scores 0, and the rest score their hands.',
      details: [
        'Taking from the discard shows everyone that card, and the AI players remember it.',
        'When the deck runs out, the older discards are shuffled into a new deck.',
        'Out of time? A move is made for you.',
      ],
    },
    teendopaanch: {
      summary: 'Three players, ten cards each, and a target for everyone: 5, 3 or 2 tricks. Beat yours and you draw cards blind from whoever fell short, handing back your worst.',
      goal: 'Have the highest total (tricks over your targets) after the agreed number of deals.',
      steps: [
        'The deck has 30 cards: 7 to A in spades and hearts, 8 to A in clubs and diamonds.',
        '<strong>Targets.</strong> The player after the dealer needs <strong>5</strong> tricks, the next player <strong>3</strong>, and the dealer <strong>2</strong>. These move round with the deal.',
        '<strong>Trump.</strong> Everyone gets five cards; the player who needs 5 looks at theirs and calls trump. Then five more cards each.',
        '<strong>Pulls.</strong> From the second deal, for every trick a player beat their target by, they pull from a player who fell short. The other hand is shuffled face down and the puller <strong>draws one card blind</strong> (pure luck), then <strong>gives back any card they choose</strong>.',
        '<strong>Play.</strong> The trump caller leads. Follow suit if you can; if not, play anything. Highest trump wins, otherwise the highest card of the suit led.',
      ],
      winning: 'Each deal adds tricks taken minus your target (so 6 tricks against a target of 5 is +1). Highest total after the last deal wins.',
      details: [
        'Three, six or nine deals, so everyone deals the same number of times.',
        'Only the two players in a pull see which cards changed hands.',
        'Out of time? A trump, pull or card is chosen for you.',
      ],
    },
  };
}());
