# board-card-game-hall

Game rooms for friends who are in the same room, each on their own phone, with the server as the judge. The host picks the game when creating a room and can change it before the cards are dealt:

- **Werewolf**, for 9 to 12 players
- **The Resistance: Avalon**, for 6 to 10 players

## Play

```
npm install
npm start
```

Open the address it prints, create a room, and share the link or QR code. Phones must be able to reach the server:

- **Same Wi-Fi:** run it on a laptop. The invitation uses the laptop's Wi-Fi address. The laptop's firewall must allow port 3000.
- **On the internet:** run it on any host that supports Node 20 or newer (or the `Dockerfile`) and WebSockets. It listens on `PORT`. Use one instance only.

HTTPS is better for phones. Browsers only let a page keep the screen awake over HTTPS, so on plain Wi-Fi ask everyone to lengthen their auto-lock time.

### Render

`render.yaml` sets up a free web service and a free Key Value store. In the Render dashboard choose **New > Blueprint**, connect this repository, and deploy.

The free service sleeps after 15 minutes without traffic and takes about a minute to wake. Open rooms send a small message every minute, so it does not sleep while someone has the game on screen.

### Restarts

With `REDIS_URL` set, rooms are saved after every change, and a game continues where it was once the phones reconnect. Without it, rooms live in memory and a restart closes them. The free Key Value store is itself memory only, so if both restart together the game is lost.

## How a game of Werewolf runs

1. The host chooses the number of players and the roles. Everyone opens the link, enters a name, and picks a number.
2. The host deals the cards. Each phone shows only its own role.
3. At night the host's phone speaks and calls each role in turn: Guard, Werewolves, Witch, Seer. Only the called role gets controls. A role whose player is out is still called, so nobody can tell. An action that takes too long is skipped.
4. By day the host's phone moves things along: sheriff election, deaths, speeches, vote.

The host can play too, or leave the seats to others and use their device only as the judge.

## How a game of Avalon runs

1. The host deals the cards and starts the night. The judge calls the evil players, then Merlin, then Percival. Each phone shows its owner whom they recognise, for the same few seconds whoever holds the card. The phone keeps this on the role card for the rest of the game.
2. The leader picks a team on their phone while everyone watches and talks. Then everyone votes, and all votes are shown at once.
3. An approved team plays Success or Fail cards in secret. Only the number of fail cards is announced.
4. After three successes the evil players show themselves and the Assassin names Merlin.

The game moves on by itself once everyone needed has acted. The host's button is for skipping someone who has left.

## Practice

The host can fill empty seats with computer players, then everyone picks the role they want to try. A friend can still take a computer player's seat before the cards are dealt. At night the phone also shows the judge's lines, so the order is easy to follow. In Werewolf, computer players act at random and leave people alone on the first night and day (`server/werewolf-bots.js`). In Avalon they use only what their own phone shows them (`server/avalon-bots.js`).

## Languages

English and Simplified Chinese. Each phone follows its own language setting and has a button to switch. The judge speaks the language of the phone that does the talking, so that phone needs a voice for it. All text is in `public/i18n.js`, and the tests fail if a sentence has no Chinese version.

## House rules

Groups differ on these points. This is what the games do.

Werewolf:

- Werewolves win when every villager or every special role is out. The village wins when every werewolf is out. If both happen at once, the werewolves win.
- The guard and the antidote on the same player cancel out, and that player dies.
- The witch uses at most one potion a night. She can save herself on the first night only (the host can change this).
- The Hunter and Wolf King cannot shoot if poisoned. The Wolf King cannot shoot after a self-destruct.
- The sheriff is on by default for 11 and 12 players. The sheriff's vote counts as 1.5. Any werewolf can self-destruct during sign-up, speeches and tie speeches, but not during a vote. Night falls at once.
- Self-destructs during the election can destroy the badge. With 12 players it takes two: after the first, the remaining candidates continue the next day. With fewer players one is enough. The host can change this.
- A tied vote goes to a second round between the tied players. A second tie means nobody leaves.
- Last words are for players who die on the first night or are voted out.

Avalon:

- With 7 or more players the fourth quest needs two fail cards to fail.
- A tied team vote is a rejection. Five rejections in a row for one quest and evil wins.
- Good players can only play Success. Evil players may play either card.
- Merlin sees every evil player except Mordred. Oberon does not know the other evil players, and they do not know Oberon.
- The Lady of the Lake is off by default and available from 7 players. It starts on the first leader's right and is used after quests 2, 3 and 4. Former holders cannot be checked.
- The Assassin can only name a good player, because by then the phones show who is evil.

## Code

Each game has its boards and role texts in `public/<game>.js`, its rules in `server/<game>.js`, and its computer players in `server/<game>-bots.js`. `public/games.js` lists the games, and `server/judge.js` holds what they share. Rooms and seats are in `server/rooms.js`, saving in `server/store.js`. `public/app.js` has the lobby and the Werewolf screens, `public/avalon-view.js` the Avalon screens.

## Test

```
npm test
```
