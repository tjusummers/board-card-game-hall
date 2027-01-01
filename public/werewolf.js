// Roles and boards for Werewolf. Shared by the server and the phones.

export const ROLES = {
  werewolf: { name: 'Werewolf', team: 'wolf', kind: 'wolf',
    text: 'Each night, agree on one player to attack. By day, blend in. You may self-destruct during speeches to end the day at once.' },
  wolfKing: { name: 'Wolf King', team: 'wolf', kind: 'wolf',
    text: 'You hunt with the werewolves. When you die you may take one player with you, unless you were poisoned or self-destructed.' },
  whiteWolfKing: { name: 'White Wolf King', team: 'wolf', kind: 'wolf',
    text: 'You hunt with the werewolves. When you self-destruct during speeches, you take one player with you.' },
  seer: { name: 'Seer', team: 'good', kind: 'god',
    text: 'Each night, check one player and learn whether they are a werewolf.' },
  witch: { name: 'Witch', team: 'good', kind: 'god',
    text: 'You have one antidote and one poison for the whole game, and can use at most one of them each night.' },
  hunter: { name: 'Hunter', team: 'good', kind: 'god',
    text: 'When you die you may shoot one player, unless you were poisoned.' },
  guard: { name: 'Guard', team: 'good', kind: 'god',
    text: 'Each night, protect one player from the werewolves. You cannot protect the same player two nights in a row.' },
  idiot: { name: 'Idiot', team: 'good', kind: 'god',
    text: 'The first time you are voted out, you reveal your card and survive, but you can no longer vote.' },
  knight: { name: 'Knight', team: 'good', kind: 'god',
    text: 'Once, during speeches, you may duel a player. A werewolf dies and night falls. Anyone else, and you die instead.' },
  villager: { name: 'Villager', team: 'good', kind: 'villager',
    text: 'You have no night action. Listen, reason, and vote the werewolves out.' },
};

const board = (id, name, roles) => ({ id, name, roles });

export const BOARDS = {
  9: [
    board('9-hunter', 'Seer, Witch, Hunter', { werewolf: 3, seer: 1, witch: 1, hunter: 1, villager: 3 }),
    board('9-guard', 'Seer, Witch, Guard', { werewolf: 3, seer: 1, witch: 1, guard: 1, villager: 3 }),
    board('9-wolfking', 'Wolf King', { werewolf: 2, wolfKing: 1, seer: 1, witch: 1, hunter: 1, villager: 3 }),
  ],
  10: [
    board('10-hunter', 'Seer, Witch, Hunter', { werewolf: 3, seer: 1, witch: 1, hunter: 1, villager: 4 }),
    board('10-guard', 'Hunter and Guard', { werewolf: 3, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 3 }),
    board('10-wolfking', 'Wolf King and Guard', { werewolf: 2, wolfKing: 1, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 3 }),
  ],
  11: [
    board('11-idiot', 'Hunter and Idiot', { werewolf: 4, seer: 1, witch: 1, hunter: 1, idiot: 1, villager: 3 }),
    board('11-guard', 'Hunter and Guard', { werewolf: 4, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 3 }),
    board('11-fivegods', 'Five special roles', { werewolf: 3, seer: 1, witch: 1, hunter: 1, guard: 1, idiot: 1, villager: 3 }),
  ],
  12: [
    board('12-idiot', 'Hunter and Idiot', { werewolf: 4, seer: 1, witch: 1, hunter: 1, idiot: 1, villager: 4 }),
    board('12-guard', 'Hunter and Guard', { werewolf: 4, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 4 }),
    board('12-wolfking', 'Wolf King and Guard', { werewolf: 3, wolfKing: 1, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 4 }),
    board('12-knight', 'White Wolf King and Knight', { werewolf: 3, whiteWolfKing: 1, seer: 1, witch: 1, guard: 1, knight: 1, villager: 4 }),
  ],
};

export const ICON = 'werewolf';
export const SIZES = Object.keys(BOARDS).map(Number);
export const isWolf = (role) => ROLES[role].team === 'wolf';

// The rules a host can change, and what they start as.
export const allowed = () => ({ sheriff: [true, false], selfSave: ['first', 'never', 'always'],
  badgeLoss: ['double', 'single'], nightSeconds: [30, 45, 60, 90] });
export const defaults = { sheriff: false, selfSave: 'first', badgeLoss: 'single', nightSeconds: 45 };
// What changing the number of players sets again.
export const bySize = (size) => ({ sheriff: size >= 11, badgeLoss: size >= 12 ? 'double' : 'single' });
