// Roles, boards and quest sizes for The Resistance: Avalon. Shared by the server and the phones.

export const ROLES = {
  merlin: { name: 'Merlin', team: 'good',
    text: 'You know the evil players, except Mordred. Guide the good side without being noticed: if the Assassin finds you at the end, evil wins.' },
  percival: { name: 'Percival', team: 'good',
    text: 'You know who Merlin is, but Morgana looks the same to you. Work out which is which, and protect Merlin.' },
  servant: { name: 'Loyal Servant', team: 'good',
    text: 'You know nothing about the others. Watch the votes and the quests, and keep evil players off the teams.' },
  assassin: { name: 'Assassin', team: 'evil',
    text: 'If three quests succeed, you get one chance to name Merlin. Name the right player and evil still wins.' },
  morgana: { name: 'Morgana', team: 'evil',
    text: 'You appear to Percival as Merlin. Use it to mislead them.' },
  mordred: { name: 'Mordred', team: 'evil',
    text: 'Merlin does not know that you are evil.' },
  oberon: { name: 'Oberon', team: 'evil',
    text: 'You are evil, but you do not know the other evil players and they do not know you. Merlin can see you.' },
  minion: { name: 'Minion of Mordred', team: 'evil',
    text: 'You know the other evil players. Get onto the quests and make them fail.' },
};

const board = (id, name, roles) => ({ id, name, roles });

// The first board of each size is the usual one. The last is the simplest, for a first game.
export const BOARDS = {
  6: [
    board('a6-morgana', 'Percival and Morgana', { merlin: 1, percival: 1, servant: 2, morgana: 1, assassin: 1 }),
    board('a6-mordred', 'Mordred', { merlin: 1, percival: 1, servant: 2, mordred: 1, assassin: 1 }),
    board('a6-first', 'First game', { merlin: 1, servant: 3, assassin: 1, minion: 1 }),
  ],
  7: [
    board('a7-oberon', 'Morgana and Oberon', { merlin: 1, percival: 1, servant: 2, morgana: 1, oberon: 1, assassin: 1 }),
    board('a7-mordred', 'Morgana and Mordred', { merlin: 1, percival: 1, servant: 2, morgana: 1, mordred: 1, assassin: 1 }),
    board('a7-first', 'First game', { merlin: 1, servant: 3, assassin: 1, minion: 2 }),
  ],
  8: [
    board('a8-mordred', 'Morgana and Mordred', { merlin: 1, percival: 1, servant: 3, morgana: 1, mordred: 1, assassin: 1 }),
    board('a8-minion', 'Morgana and a Minion', { merlin: 1, percival: 1, servant: 3, morgana: 1, assassin: 1, minion: 1 }),
    board('a8-first', 'First game', { merlin: 1, servant: 4, assassin: 1, minion: 2 }),
  ],
  9: [
    board('a9-mordred', 'Morgana and Mordred', { merlin: 1, percival: 1, servant: 4, morgana: 1, mordred: 1, assassin: 1 }),
    board('a9-oberon', 'Morgana and Oberon', { merlin: 1, percival: 1, servant: 4, morgana: 1, oberon: 1, assassin: 1 }),
    board('a9-first', 'First game', { merlin: 1, servant: 5, assassin: 1, minion: 2 }),
  ],
  10: [
    board('a10-all', 'All special roles', { merlin: 1, percival: 1, servant: 4, morgana: 1, mordred: 1, oberon: 1, assassin: 1 }),
    board('a10-mordred', 'Morgana and Mordred', { merlin: 1, percival: 1, servant: 4, morgana: 1, mordred: 1, assassin: 1, minion: 1 }),
    board('a10-first', 'First game', { merlin: 1, servant: 5, assassin: 1, minion: 3 }),
  ],
};

export const ICON = 'merlin';
export const SIZES = Object.keys(BOARDS).map(Number);
export const isEvil = (role) => ROLES[role].team === 'evil';

// The rules a host can change, and what they start as. The Lady of the Lake is meant for 7 or more.
export const allowed = (size) => ({ lady: size >= 7 ? [false, true] : [false] });
export const defaults = { lady: false };
// What changing the number of players sets again.
export const bySize = (size) => (size >= 7 ? {} : { lady: false });

const TEAMS = { 6: [2, 3, 4, 3, 4], 7: [2, 3, 3, 4, 4], 8: [3, 4, 4, 5, 5], 9: [3, 4, 4, 5, 5], 10: [3, 4, 4, 5, 5] };
// How many players go on each quest, and how many fail cards it takes to fail it.
export const questPlan = (size) => TEAMS[size].map((team, i) => ({ team, fails: size >= 7 && i === 3 ? 2 : 1 }));
