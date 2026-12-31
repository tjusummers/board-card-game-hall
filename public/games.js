// The games in the hall. Each module has ROLES, BOARDS, SIZES, ICON, allowed(size), defaults and bySize(size).
import * as werewolf from './werewolf.js';
import * as avalon from './avalon.js';

export const GAMES = {
  werewolf: { ...werewolf, name: 'Werewolf', about: 'For 9 to 12 friends. Find the werewolves before they win.' },
  avalon: { ...avalon, name: 'Avalon', about: 'For 6 to 10 friends. Complete three quests and keep Merlin hidden.' },
};
export const findBoard = (kind, id) => Object.values(GAMES[kind].BOARDS).flat().find((b) => b.id === id);
