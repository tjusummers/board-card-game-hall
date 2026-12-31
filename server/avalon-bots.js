// Computer players for practice games of Avalon. They only use what their own phone would show them.
import { isEvil } from '../public/avalon.js';

// Everyone does these at the same moment, so all computer players answer together.
export const TOGETHER = ['ready', 'vote', 'quest'];

// Returns [action, target], or null when this player should wait.
export function decide(game, seat, people, rand) {
  const view = game.view(seat);
  const q = view.prompt;
  if (!q) return null;
  const pick = (list) => list[rand(0, list.length)];
  const chance = (percent) => rand(0, 100) < percent;
  const evil = isEvil(view.me.role);
  const friends = evil ? [seat, ...(view.me.sees ?? [])] : [seat];
  const known = [...(view.me.role === 'merlin' ? view.me.sees ?? [] : []), ...view.me.checks.filter((c) => c.evil).map((c) => c.seat)];
  const doubted = view.quests.filter((r) => r.fails).flatMap((r) => r.team).filter((s) => s !== seat);

  switch (q.kind) {
    case 'ready': return ['ready'];
    case 'team': {
      if (q.picks.length === q.size) return ['propose'];
      if (!q.picks.includes(seat)) return ['teamPick', seat];
      const free = view.players.map((p) => p.seat).filter((s) => !q.picks.includes(s));
      // Evil leaders leave their allies at home; good leaders avoid players they doubt.
      for (const avoid of evil ? [friends] : [[...known, ...doubted], known]) {
        const list = free.filter((s) => !avoid.includes(s));
        if (list.length) return ['teamPick', pick(list)];
      }
      return ['teamPick', pick(free)];
    }
    case 'vote': {
      const on = (list) => q.team.some((s) => list.includes(s));
      if (evil) return ['vote', chance(on(friends) ? 85 : 35) ? 1 : 0];
      if (view.attempt === 5) return ['vote', 1];
      return ['vote', chance(on(known) ? 10 : on(doubted) ? 35 : 80) ? 1 : 0];
    }
    case 'quest': return ['quest', q.canFail && chance(75) ? 0 : 1];
    case 'lady': return q.result ? ['checkSeen'] : ['check', pick(q.targets)];
    case 'stab': return ['stab', pick(q.targets)];
    default: return null;
  }
}
