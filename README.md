# board-card-game-hall

Game rooms for friends who are in the same room, each on their own phone. The first game is Werewolf, for 9 to 12 players, with the server as the judge.

## Play

```
npm install
npm start
```

Open the address it prints, create a room, and share the link or QR code. Phones must be able to reach the server:

- **Same Wi-Fi:** run it on a laptop. The invitation uses the laptop's Wi-Fi address. The laptop's firewall must allow port 3000.
- **On the internet:** run it on any host that supports Node 20 or newer (or the `Dockerfile`) and WebSockets. It listens on `PORT`. Use one instance only, because rooms live in memory. A restart closes all rooms.

HTTPS is better for phones. Browsers only let a page keep the screen awake over HTTPS, so on plain Wi-Fi ask everyone to lengthen their auto-lock time.

## How a game runs

1. The host chooses the number of players and the roles. Everyone opens the link, enters a name, and picks a number.
2. The host deals the cards. Each phone shows only its own role.
3. At night the host's phone speaks and calls each role in turn: Guard, Werewolves, Witch, Seer. Only the called role gets controls. A role whose player is out is still called, so nobody can tell. An action that takes too long is skipped.
4. By day the host's phone moves things along: sheriff election, deaths, speeches, vote.

The host can play too, or leave the seats to others and use their device only as the judge.

## House rules

Groups differ on these points. This is what the game does:

- Werewolves win when every villager or every special role is out. The village wins when every werewolf is out. If both happen at once, the werewolves win.
- The guard and the antidote on the same player cancel out, and that player dies.
- The witch uses at most one potion a night. She can save herself on the first night only (the host can change this).
- The Hunter and Wolf King cannot shoot if poisoned. The Wolf King cannot shoot after a self-destruct.
- The sheriff is on by default for 11 and 12 players. The sheriff's vote counts as 1.5. A self-destruct during the election loses the badge for the whole game.
- A tied vote goes to a second round between the tied players. A second tie means nobody leaves.
- Last words are for players who die on the first night or are voted out.

Boards and role texts are in `public/werewolf.js`, the rules in `server/game.js`, rooms and seats in `server/rooms.js`.

## Test

```
npm test
```
