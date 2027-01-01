// Computer players for practice games. They only use what their own phone would show them,
// except that they spare people on the first day, so someone practising gets to see the game.
import { isWolf } from '../public/werewolf.js';

// Everyone does these at the same moment, so all computer players answer together.
export const TOGETHER = ['ready', 'run', 'vote'];

// Returns [action, target], or null when this player should wait.
export function decide(game, seat, people, rand) {
  const view = game.view(seat);
  const q = view.prompt;
  // When a person self-destructed in the election, a computer wolf follows the next day,
  // so the double rule can be tried out alone. It never throws the game away as the last wolf.
  if (game.badgeHit && game.election && game.phase === 'talk' && people.some((s) => game.p(s).revealed && !game.p(s).alive)) {
    const wolves = view.players.filter((p) => p.alive && (p.mate || p.seat === seat)).map((p) => p.seat);
    const first = wolves.find((s) => !people.includes(s));
    if (isWolf(view.me.role) && seat === first && wolves.length > 1) {
      return ['selfDestruct', view.me.role === 'whiteWolfKing' ? view.players.find((p) => p.alive && !wolves.includes(p.seat)).seat : undefined];
    }
  }
  if (!q) return null;
  // randomInt refuses an empty range, so an empty list has to be caught here.
  const pick = (list) => (list.length ? list[rand(0, list.length)] : undefined);
  const chance = (percent) => rand(0, 100) < percent;
  const mates = view.players.filter((p) => p.mate).map((p) => p.seat);
  const spare = game.day === 1 ? people : [];
  // Prefers players outside the given lists, but always finds someone.
  const aim = (targets, ...avoid) => pick(targets.filter((s) => !avoid.flat().includes(s))) ?? pick(targets);

  switch (q.kind) {
    case 'ready': return ['ready'];
    case 'guard': return ['guard', pick(q.targets)];
    case 'wolves': {
      // Fellow wolves who are people decide; computer wolves follow and leave the confirming to them.
      const leaders = people.filter((s) => game.p(s).alive && mates.includes(s));
      const lead = leaders.length ? leaders.map((s) => q.picks[s]).find((x) => x !== undefined) : Object.values(q.picks)[0];
      if (leaders.length && lead === undefined) return null;
      if (q.agreed) return leaders.length ? null : ['wolfConfirm'];
      const target = lead ?? aim(q.targets, seat, mates, spare);
      return q.picks[seat] === target ? null : ['wolfPick', target];
    }
    case 'witch':
      if (q.canSave && chance(50)) return ['save'];
      if (q.canPoison && chance(20)) return ['poison', aim(q.targets, spare)];
      return ['witchPass'];
    case 'seer': return q.result ? ['checkSeen'] : ['check', pick(q.targets)];
    case 'run': return ['run', chance(35) ? 1 : 0];
    case 'direction': return ['direction', rand(0, 2)];
    case 'speak': return ['doneSpeaking'];
    case 'vote': return ['vote', q.mode === 'sheriff' ? pick(q.targets) : aim(q.targets, mates, spare)];
    case 'final': return ['final', q.canShoot ? aim(q.targets, isWolf(view.me.role) ? mates : [], spare) : 0];
    case 'badge': return ['badge', aim(q.targets)];
    default: return null;
  }
}
