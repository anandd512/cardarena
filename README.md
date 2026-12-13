# CardArena

Taash night, online. Real-time multiplayer for the Indian card games we grew up on, **Judgement**, **Dehla Pakad**, **Badam Satti** and **Teen Do Paanch**, plus **Cabo** and the classics: **Spades**, **Hearts** and **Bridge**. Start a table, drop the link in the group chat, and you're playing within a minute.

**Play now:** [CardArena on Azure](https://cardgames-app-2026-cefpbchdg8c3hrdr.centralindia-01.azurewebsites.net/) · **The story:** [ananddeshpande.in/projects/taash-table](https://ananddeshpande.in/projects/taash-table/)

![A game of Judgement in progress: four players around the table, three cards in the current trick, and the live scoreboard](docs/screenshots/table.jpg)

![The lobby: choose Judgement or Dehla Pakad, pick an avatar, play](docs/screenshots/lobby.jpg)

## Features

- **Invite links.** Start a table and share `/t/<code>` on WhatsApp, by QR code or by copying it. Friends land straight on "Join Priya's table", with no menus to click through.
- **A real table lobby.** Pick your seat (and so your partner), add AI players seat by seat, and the host starts when everyone's ready. Tables seat 2 to 6, depending on the game.
- **Rematch** with the same seats, or with partners swapped, without rebuilding the table.
- **Eight games.**
  - Partnership games for four: Judgement, Dehla Pakad, Spades (Nil bids, bags, play to 200/300/500) and Bridge (a full auction with a bidding box, the dummy face up for the declarer to play, duplicate-style scoring with vulnerability, 4/8/12 deals).
  - Hearts, for four (passing left, right, across or not at all, shooting the moon, play to 50 or 100).
  - Badam Satti, for 2 to 6: build the suits out from the sevens; cards left in your hand count against you.
  - Cabo, for 2 to 6 (the Yaniv family, with two jokers): shed singles, sets and runs, and call Cabo with 9 or less.
  - Teen Do Paanch, for 3: targets of 5, 3 and 2 tricks, trump called from the first five cards, and pulls from whoever fell short (draw one of their cards blind, then hand back any card you like).
- A 60-second "How to play" for each game, first-play tips at the table, and a **tutorial** for every game: a practice table where a coach suggests each of your moves.
- **Practice comforts.** Against the AI you can **undo** your last move and ask for a **suggested move** at any time; the AI's choice lights up in green.
- **Replays.** Step or play through the deal you just finished, trick by trick, with your hand alongside.
- **Stats and achievements**, kept on your device: matches, wins, streaks, win rate by game, and 14 achievements (shoot the moon, make a slam, call Cabo and win…).
- **English and हिन्दी**, including the rules of every game.
- **Recorded card sounds** (Kenney's CC0 "Casino Audio"), with synthesized sounds as a fallback.
- **AI players worth playing against.** They count cards, read bids and the auction, notice who can't follow or didn't take a cheap trick, keep high cards for later instead of wasting them, cover a partner's Nil and dodge bags, dump the Queen of Spades and stop moon shots, hold back the seven that blocks a whole suit, remember every card taken from the Cabo pile, and simulate the rest of the hand before every move. They never see your cards (see below).
- **Clear turns.** The active player glows, your turn shows right above your hand ("Your turn: follow ♥ Hearts"), and a chime and vibration warn you at 5 seconds.
- **Graceful rejoins.** If someone drops mid-hand, an AI plays their seat and hands it back when they reconnect. Leaving is permanent.
- **Optional sign-in, no passwords.** An emailed one-time code, Google or Microsoft keeps your name, avatar, record and recent matches across devices.
- **Friends and a friends-only leaderboard.** Add people by friend code, a shared friend link, or from "Played with recently". Friendships are mutual (a request must be accepted), and only friends see each other's records: there are no public rankings.
- **Invite friends straight to your table.** The table lobby shows which friends are online and what they're doing; an invite pops up on their screen and one tap seats them. Friends setting up a table can be joined from the Friends screen.
- **Designed from scratch.** A guided start (home, choose a game, table options), seats placed around the table for 2 to 6 players, playable cards that lift and glow, decisions docked above your hand, moves announced at each player's seat and in a "Last moves" list, and an original card deck and cast of characters drawn for the app.
- **Made for phones too.** One layout that adapts from desktop to phone, tap to lift and tap again to play, and it installs to your home screen.
- Reactions you can aim at a player, quick-chat phrases, table colours and card backs.

## How it works

- **The server is the referee.** All game state lives on the Node server, and each player receives only their own view of it (`publicState` in `index.js`), so hands can't be peeked at from the browser.
- Game rules live in engines under `server/` (`judgement.js`, `dehla.js`, `spades.js`, `hearts.js`, `bridge.js`, `badam.js`, `cabo.js`, `teendopaanch.js`). Adding a game means adding an engine, not rebuilding the platform. Games that aren't played trick by trick take their moves as actions (`gameAction` in `index.js`).
- **The AI (`server/ai/`) plays fair.** It only knows what a player at the table would: its own hand (and, in Bridge, the dummy), the cards played, the bids or auction, the trump, which suits each player has run out of, and what their plays suggest (a player who let a cheap trick go probably couldn't take it). Before each move it deals the unseen cards many ways that fit those facts, plays each deal to the end of the hand, and picks the move that scores best under that game's rules. With eight or fewer cards left it searches the endgame exactly. Equivalent cards (the K and Q when the A is gone) count as one choice, and ties go to the cheaper card.
  - Each game plugs in its own scoring and playing style (`server/ai/games/`): Spades values Nil, sets and the cost of bags; Hearts plays for the fewest points and watches for moon shots; Bridge bids with a natural system (`server/ai/bridge-bidding.js`) and uses what each call showed to place the hidden cards during play.
  - Bids work the same way. The last Judgement bidder, for example, plays out whether to let the opponents have the contract or outbid them.
  - Teen Do Paanch uses the same search with three seats and a 30-card deck, and remembers which cards moved in its own pulls. It calls trump by playing its five cards out with each suit; in a pull it draws blind and gives back its least useful card (low, not trump, ideally one that leaves it void in a suit).
  - Badam Satti has its own playouts: a player who passed can't hold any card that fitted at that moment, so deals that contradict a pass are never dealt. Cabo weighs every legal discard and draw, and calls only when sampled opponents' hands (weighted toward low cards the longer they've been shedding) are unlikely to tie or beat it.
  - Against simple rule-of-thumb players, the Badam Satti AI ends a four-player deal with 10 penalty points to their 15, and the Cabo AI averages 3 points a deal to their 19.
  - Against the previous version of the AI, on 600 seeded deals with teams swapped on each deal, the new one wins 55% of Judgement rounds and 56% of decided Dehla Pakad rounds. A card play takes 4–14 ms (median, depending on the game) and never much more than 120 ms.
- Rooms are held in memory, which keeps things fast and simple; a restart ends games in progress.
- Accounts are stored in Azure Cosmos DB, and sign-in codes are sent with Azure Communication Services Email (`server/auth/`). Setup steps are in [docs/sign-in-setup.md](docs/sign-in-setup.md). Locally it needs no setup: accounts stay in memory and codes print to the console.

## Run it locally

Requires Node.js 18+.

```bash
npm install
npm start          # http://localhost:3000 (set PORT to change)
npm test           # engine, AI and sign-in tests
```

## Project structure

| Path | What it is |
| --- | --- |
| `index.js` | Express + Socket.IO server: tables, seats, hosts, invite links, turn timers, bots, rematches, reconnects |
| `server/` | Game engines (`judgement.js`, `dehla.js`, `spades.js`, `hearts.js`, `bridge.js`, `badam.js`, `cabo.js`, `teendopaanch.js`), the deck, and `bot.js`, the AI seats' interface |
| `server/ai/` | The AI: shared Monte Carlo search and endgame solver (`core.js`), card play (`play.js`), card reading (`reading.js`), Bridge bidding, and one file of rules per game in `games/` |
| `server/auth/` | Optional sign-in: email codes, Google, Microsoft, sessions, Cosmos DB storage |
| `infra/` | Bicep for the sign-in resources (Cosmos DB, Communication Services Email) |
| `public/` | The client: `index.html`, `css/main.css` (the design system), `js/art.js` (every picture: card deck, characters, icons, game marks, all drawn as SVG for the app), `js/i18n.js` (English and Hindi), `js/client.js` (screens, lobby, connection, sound), `js/table.js` (the table, boards, decisions, motion, results), `js/extras.js` (tips and tutorial, undo and suggestions, replays, stats and achievements), `js/rules.js`, `js/account.js`, `sounds/` (card sounds, CC0), plus the app icon, manifest and service worker |
| `tests/` | Engine, AI and sign-in tests (`node --test`) |

Deployed to Azure App Service by the workflow in `.github/workflows/`.
