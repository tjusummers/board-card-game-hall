import test from 'node:test';
import assert from 'node:assert/strict';
import { Werewolf as Game } from '../server/werewolf.js';
import { write, writeAll, missing } from '../public/i18n.js';
import { BOARDS, ROLES, isWolf } from '../public/werewolf.js';
import { findBoard as find } from '../public/games.js';
import { decide } from '../server/werewolf-bots.js';
import { randomInt } from 'node:crypto';

const findBoard = (id) => find('werewolf', id);

// A clock the test moves by hand.
function clock() {
  let now = 0; let job = null;
  return { set: (fn, ms) => (job = { fn, at: now + ms }), clear: () => { job = null; }, now: () => now,
    tick() { assert.ok(job, 'a timer should be running'); const j = job; job = null; now = j.at; j.fn(); }, get busy() { return !!job; } };
}

// roles: list by seat, so tests can place roles exactly.
function make(boardId, { roles, sheriff = false, selfSave = 'first', badgeLoss = 'single', rand } = {}) {
  const board = findBoard(boardId);
  const size = Object.values(board.roles).reduce((a, b) => a + b);
  const timers = clock();
  const said = [];
  const g = new Game({ board, settings: { sheriff, selfSave, badgeLoss, nightSeconds: 45 }, timers, onSay: (lines) => said.push(writeAll('en', lines)),
    rand: rand || ((a, b) => a + Math.floor(Math.random() * (b - a))),
    seats: Array.from({ length: size }, (_, i) => ({ name: `P${i + 1}` })) });
  if (roles) roles.forEach((r, i) => { g.players[i].role = r; });
  const act = (seat, type, target) => g.act(seat, { type, target, step: g.stepId });
  const until = (step) => { for (let i = 0; i < 30; i++) {
    if (g.phase !== 'night') return;
    if (g.night.stage === 'open' && g.night.steps[g.night.i] === step) return;
    timers.tick(); } assert.fail(`never reached ${step}`); };
  const day = () => { while (timers.busy && ['night', 'dawn'].includes(g.phase)) timers.tick(); };
  const wolves = (target) => { until('wolves'); const w = g.actors('wolves');
    w.forEach((p) => assert.ok(act(p.seat, 'wolfPick', target))); assert.ok(act(w[0].seat, 'wolfConfirm')); };
  const vote = (target) => { for (const s of [...g.vote.voters]) act(s, 'vote', target); };
  const toVote = () => { while (g.phase !== 'vote') g.next(); };
  return { g, timers, act, until, day, wolves, vote, toVote, said };
}

const W = 'werewolf', V = 'villager';
const HUNTER9 = [W, W, W, 'seer', 'witch', 'hunter', V, V, V];
const GUARD9 = [W, W, W, 'seer', 'witch', 'guard', V, V, V];
const KNIGHT12 = [W, W, W, 'whiteWolfKing', 'seer', 'witch', 'guard', 'knight', V, V, V, V];
const IDIOT12 = [W, W, W, W, 'seer', 'witch', 'hunter', 'idiot', V, V, V, V];

test('every board has the right number of cards and several boards exist per size', () => {
  for (const [size, boards] of Object.entries(BOARDS)) {
    assert.ok(boards.length >= 3);
    for (const b of boards) {
      assert.equal(Object.values(b.roles).reduce((a, c) => a + c), Number(size), b.id);
      for (const r of Object.keys(b.roles)) assert.ok(ROLES[r]);
    }
  }
});

test('phones never receive another player\'s role, and wolves see only that mates are wolves', () => {
  const { g } = make('9-hunter', { roles: HUNTER9 });
  const villager = g.view(7);
  assert.deepEqual(villager.players.filter((p) => p.role).map((p) => p.seat), [7]);
  assert.ok(villager.players.every((p) => !p.mate));
  assert.deepEqual(g.view(1).players.filter((p) => p.mate).map((p) => p.seat), [2, 3]);
  assert.ok(g.view(0).players.every((p) => !p.role && !p.mate));
});

test('night prompts reach only the role being called', () => {
  const t = make('9-guard', { roles: GUARD9 });
  t.g.next();
  for (const [step, seats] of [['guard', [6]], ['wolves', [1, 2, 3]], ['witch', [5]], ['seer', [4]]]) {
    t.until(step);
    const prompted = t.g.players.map((p) => p.seat).filter((s) => t.g.view(s).prompt);
    assert.deepEqual(prompted, seats);
    t.timers.tick();
  }
});

test('attack, save, and self-save rules', () => {
  let t = make('9-hunter', { roles: HUNTER9 });
  t.g.next(); t.wolves(7); t.until('witch');
  assert.equal(t.g.view(5).prompt.victim, 7);
  assert.ok(t.act(5, 'save')); t.day();
  assert.equal(t.g.alive.length, 9);
  // The next night the witch is no longer told who was attacked.
  t.toVote(); t.vote(0); t.g.next(); t.wolves(8); t.until('witch');
  assert.equal(t.g.view(5).prompt.victim, null);
  assert.equal(t.act(5, 'save'), false);
  t.day(); assert.equal(t.g.p(8).alive, false);

  for (const [selfSave, ok] of [['first', true], ['never', false]]) {
    t = make('9-hunter', { roles: HUNTER9, selfSave });
    t.g.next(); t.wolves(5); t.until('witch');
    assert.equal(t.act(5, 'save'), ok);
  }
});

test('guard blocks an attack, guard plus antidote does not, and no repeat protection', () => {
  let t = make('9-guard', { roles: GUARD9 });
  t.g.next(); t.until('guard'); t.act(6, 'guard', 7); t.wolves(7); t.day();
  assert.ok(t.g.p(7).alive);
  t.toVote(); t.vote(0); t.g.next(); t.until('guard');
  assert.equal(t.act(6, 'guard', 7), false);
  assert.ok(t.act(6, 'guard', 6));
  t = make('9-guard', { roles: GUARD9 });
  t.g.next(); t.until('guard'); t.act(6, 'guard', 7); t.wolves(7); t.until('witch'); t.act(5, 'save'); t.day();
  assert.equal(t.g.p(7).alive, false);
});

test('hunter shoots when attacked but not when poisoned', () => {
  let t = make('9-hunter', { roles: HUNTER9 });
  t.g.next(); t.wolves(6); t.day();
  assert.equal(t.g.view(6).prompt.canShoot, true);
  assert.ok(t.act(6, 'final', 1));
  assert.equal(t.g.p(1).alive, false);
  t = make('9-hunter', { roles: HUNTER9 });
  t.g.next(); t.wolves(6); t.until('witch'); t.act(5, 'poison', 6); t.day();
  assert.equal(t.g.view(6).prompt.canShoot, false);
  assert.equal(t.act(6, 'final', 1), false);
});

test('seer learns the team, wolves settle by majority on timeout', () => {
  const t = make('9-hunter', { roles: HUNTER9 });
  t.g.next(); t.until('wolves');
  t.act(1, 'wolfPick', 7); t.act(2, 'wolfPick', 7); t.act(3, 'wolfPick', 8);
  assert.equal(t.act(1, 'wolfConfirm'), false);
  t.until('seer');
  assert.ok(t.act(4, 'check', 2));
  assert.equal(t.act(4, 'check', 3), false);
  assert.equal(t.g.view(4).prompt.result.wolf, true);
  t.act(4, 'checkSeen'); t.day();
  assert.deepEqual(t.g.aliveSeats(), [1, 2, 3, 4, 5, 6, 8, 9]);
});

test('a dead role is still called at night', () => {
  const t = make('9-hunter', { roles: HUNTER9 });
  t.g.next(); t.wolves(4); t.day(); t.toVote(); t.vote(0); t.said.length = 0; t.g.next(); t.day();
  assert.ok(t.said.some((l) => l.startsWith('Seer, open')));
});

test('ties go to a second vote among the tied, then nobody leaves', () => {
  const t = make('9-hunter', { roles: HUNTER9 });
  t.g.next(); t.day(); t.toVote();
  for (let s = 1; s <= 9; s++) t.act(s, 'vote', s === 9 ? 0 : s % 2 ? 7 : 8);
  assert.equal(t.g.talk.mode, 'pk');
  t.toVote();
  assert.deepEqual(t.g.vote.targets, [7, 8]);
  assert.ok(!t.g.vote.voters.includes(7));
  t.vote(0);
  assert.equal(t.g.phase, 'dusk');
  assert.equal(t.g.alive.length, 9);
});

test('sheriff election, 1.5 votes, and passing the badge', () => {
  const t = make('12-idiot', { roles: IDIOT12, sheriff: true });
  t.g.next(); t.wolves(5); t.day();
  assert.equal(t.g.phase, 'signup');
  assert.ok(t.g.view(9).players[4].alive, 'deaths stay secret during the election');
  for (let s = 1; s <= 12; s++) t.act(s, 'run', s === 5 || s === 1 ? 1 : 0);
  t.toVote();
  assert.equal(t.g.vote.voters.length, 10);
  t.vote(5);
  assert.equal(t.g.sheriff, 5);
  assert.equal(t.g.p(5).alive, false);
  t.act(5, 'final', 0);
  assert.ok(t.act(5, 'badge', 6));
  t.act(5, 'doneSpeaking');
  assert.equal(t.g.phase, 'direction');
  t.act(6, 'direction', 1);
  assert.deepEqual([t.g.talk.order[0], t.g.talk.order.at(-1)], [7, 6]);
  t.toVote();
  for (const s of [...t.g.vote.voters]) t.act(s, 'vote', s === 6 ? 1 : s === 1 ? 6 : 0);
  assert.equal(t.g.lastVote.tally[1], 1.5);
  assert.equal(t.g.p(1).alive, false);
});

test('idiot survives the vote and loses the right to vote', () => {
  const t = make('12-idiot', { roles: IDIOT12 });
  t.g.next(); t.day(); t.toVote(); t.vote(8);
  assert.ok(t.g.p(8).alive);
  assert.equal(t.g.view(9).players[7].role, 'idiot');
  t.g.next(); t.day(); t.toVote();
  assert.ok(!t.g.vote.voters.includes(8) && !t.g.vote.targets.includes(8));
});

test('white wolf king takes someone, knight duels', () => {
  let t = make('12-knight', { roles: KNIGHT12 });
  t.g.next(); t.day();
  assert.equal(t.act(4, 'selfDestruct'), false);
  assert.ok(t.act(4, 'selfDestruct', 5));
  assert.deepEqual([t.g.p(4).alive, t.g.p(5).alive], [false, false]);
  t.g.next(); assert.equal(t.g.phase, 'dusk');

  t = make('12-knight', { roles: KNIGHT12 });
  t.g.next(); t.day(); assert.ok(t.act(8, 'duel', 1));
  assert.equal(t.g.phase, 'dusk');
  assert.equal(t.g.p(1).alive, false);

  t = make('12-knight', { roles: KNIGHT12 });
  t.g.next(); t.day(); assert.ok(t.act(8, 'duel', 9));
  assert.equal(t.g.p(8).alive, false);
  assert.equal(t.g.phase, 'talk');
  assert.notEqual(t.g.speaker, 8);
  assert.equal(t.act(8, 'duel', 1), false);
});

test('self-destruct in the election announces the night deaths and loses the badge', () => {
  const t = make('12-idiot', { roles: IDIOT12, sheriff: true });
  t.g.next(); t.wolves(9); t.day();
  for (let s = 1; s <= 12; s++) t.act(s, 'run', s <= 2 ? 1 : 0);
  assert.ok(t.act(3, 'selfDestruct'));
  assert.equal(t.g.badge, 'lost');
  assert.deepEqual([t.g.p(3).alive, t.g.p(9).alive], [false, false]);
});

test('wins: all wolves out, or every villager or every special role out', () => {
  const t = make('9-hunter', { roles: HUNTER9 });
  for (const w of [1, 2, 3]) { t.g.next(); t.day(); t.toVote(); t.vote(w); while (!['dusk', 'over'].includes(t.g.phase)) t.g.next(); }
  assert.equal(t.g.winner, 'good');
  const u = make('9-hunter', { roles: HUNTER9 });
  for (const v of [7, 8, 9]) { u.g.next(); u.wolves(v); u.day(); while (!['dusk', 'over'].includes(u.g.phase)) u.g.next(); }
  assert.equal(u.g.winner, 'wolf');
});

test('old taps are ignored after the game has moved on', () => {
  const t = make('9-hunter', { roles: HUNTER9 });
  const old = t.g.stepId;
  t.g.next(); t.wolves(7);
  assert.equal(t.g.act(1, { type: 'wolfPick', target: 8, step: old }), false);
});

test('random games on every board always finish', () => {
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  // Answers a prompt the way a phone would, choosing at random.
  const answer = (t, seat, p) => {
    switch (p.kind) {
      case 'ready': return t.act(seat, 'ready');
      case 'guard': return t.act(seat, 'guard', pick([0, ...p.targets]));
      case 'wolves': return p.agreed ? t.act(seat, 'wolfConfirm')
        : t.act(seat, 'wolfPick', Object.values(p.picks)[0] ?? pick([0, ...p.targets]));
      case 'witch': return p.canSave && Math.random() < 0.4 ? t.act(seat, 'save')
        : p.canPoison && Math.random() < 0.3 ? t.act(seat, 'poison', pick(p.targets)) : t.act(seat, 'witchPass');
      case 'seer': return p.result ? t.act(seat, 'checkSeen') : t.act(seat, 'check', pick(p.targets));
      case 'run': return t.act(seat, 'run', pick([0, 0, 1]));
      case 'direction': return t.act(seat, 'direction', pick([0, 1]));
      case 'speak': return t.act(seat, p.withdraw && Math.random() < 0.2 ? 'withdraw' : 'doneSpeaking');
      case 'withdraw': return Math.random() < 0.1 ? t.act(seat, 'withdraw') : true;
      case 'vote': return t.act(seat, 'vote', pick([0, ...p.targets]));
      case 'final': return t.act(seat, 'final', p.canShoot ? pick([0, ...p.targets]) : 0);
      case 'badge': return t.act(seat, 'badge', pick([0, ...p.targets]));
    }
    return assert.fail(`unknown prompt ${p.kind}`);
  };
  const wins = { wolf: 0, good: 0 };
  for (const b of Object.values(BOARDS).flat()) for (let k = 0; k < 80; k++) {
    const t = make(b.id, { sheriff: k % 2 === 0, badgeLoss: pick(['double', 'single']), selfSave: pick(['first', 'never', 'always']) });
    let moves = 0;
    while (t.g.phase !== 'over') {
      assert.ok(++moves < 5000, `${b.id} stuck in ${t.g.phase}`);
      const { seat } = pick(t.g.players);
      const v = t.g.view(seat);
      if (v.next) write('zh', v.next);
      assert.doesNotMatch(writeAll('zh', v.caption), /[A-Za-z{}]|undefined/);
      if (v.prompt) assert.ok(answer(t, seat, v.prompt), `${b.id}: refused ${v.prompt.kind}`);
      else if (Math.random() < 0.02 && v.me.powers.selfDestruct) t.act(seat, 'selfDestruct', v.me.role === 'whiteWolfKing' ? pick(t.g.aliveSeats()) : undefined);
      else if (Math.random() < 0.05 && v.me.powers.duel) t.act(seat, 'duel', pick(t.g.aliveSeats()));
      else if (Math.random() < 0.1) { if (t.timers.busy) t.timers.tick(); else t.g.next(); }
    }
    assert.equal(t.timers.busy, false);
    for (const x of t.g.history) assert.doesNotMatch(writeAll('zh', x.text), /[A-Za-z{}]|undefined/);
    wins[t.g.winner]++;
    if (t.g.winner === 'good') assert.ok(!t.g.alive.some((p) => isWolf(p.role)));
  }
  assert.ok(wins.wolf && wins.good);
  assert.deepEqual([...missing], [], 'every line has a Chinese version');
});

test('a game saved at any moment continues the same way in a new process', () => {
  const t = make('12-knight', { sheriff: true });
  let g = t.g;
  let moves = 0;
  while (g.phase !== 'over') {
    assert.ok(++moves < 3000);
    // Throw the old game away after every move and carry on from its JSON.
    const before = JSON.stringify(g.players.map((p) => ({ ...g.view(p.seat), prompt: null })));
    g.stop();
    g = Game.restore(JSON.parse(JSON.stringify(g.save())), { timers: t.timers, onChange() {}, onSay() {} });
    assert.equal(JSON.stringify(g.players.map((p) => ({ ...g.view(p.seat), prompt: null }))), before);
    g.resume();
    if (t.timers.busy) t.timers.tick();
    else if (g.phase === 'vote') g.act(g.vote.voters[0], { type: 'vote', target: g.vote.targets[0], step: g.stepId }) && g.next();
    else g.next();
  }
});

test('the judge calls every step in the right order, open then close', () => {
  const calls = { guard: 'Guard', wolves: 'Werewolves', witch: 'Witch', seer: 'Seer' };
  for (const b of Object.values(BOARDS).flat()) for (const act of [true, false]) {
    const t = make(b.id);
    t.said.length = 0;
    t.g.next();
    while (['night', 'dawn'].includes(t.g.phase)) {
      const q = !act ? undefined : t.g.players.map((p) => [p.seat, t.g.view(p.seat).prompt]).find(([, x]) => x);
      if (q?.[1].kind === 'guard') t.act(q[0], 'guard', 0);
      if (q?.[1].kind === 'witch') t.act(q[0], 'witchPass');
      t.timers.tick();
    }
    const steps = Object.keys(calls).filter((k) => k !== 'guard' || b.roles.guard);
    const heads = t.said.map((l) => l.split('.')[0]);
    assert.deepEqual(heads.slice(0, steps.length * 2 + 2), ['Night falls',
      ...steps.flatMap((k) => [`${calls[k]}, open your eyes`, `${calls[k]}, close your eyes`]), 'Day breaks'], b.id);
  }
});

test('people get the role they ask for in practice, and the deck stays the same', () => {
  const b = findBoard('12-knight');
  for (let k = 0; k < 50; k++) {
    const g = new Game({ board: b, settings: { sheriff: false, selfSave: 'first', nightSeconds: 45 }, timers: clock(),
      seats: Array(12).fill({ name: 'x' }), wishes: ['seer', 'seer', 'knight', null, 'hunter'] });
    assert.equal(g.p(1).role, 'seer');
    assert.equal(g.p(3).role, 'knight');
    const count = {};
    for (const p of g.players) count[p.role] = (count[p.role] || 0) + 1;
    assert.deepEqual(count, { ...b.roles });
  }
});

test('a computer player still votes when everyone left to choose is someone it would rather spare', () => {
  const t = make('9-hunter', { roles: HUNTER9 });
  t.g.next(); t.wolves(0); t.day();
  t.g.startVote('exile', 2, [2, 7]);
  // Number 1 spares its fellow wolf, and number 7 because a person is playing there on the first day.
  const [type, target] = decide(t.g, 1, [7], randomInt);
  assert.equal(type, 'vote');
  assert.ok([2, 7].includes(target));
});

test('double rule: the election goes on the next day and a second self-destruct destroys the badge', () => {
  const t = make('12-idiot', { roles: IDIOT12, sheriff: true, badgeLoss: 'double' });
  const sheriffDay = () => { t.g.next(); t.day(); };
  t.g.next(); t.wolves(9); t.day();
  for (let s = 1; s <= 12; s++) t.act(s, 'run', [1, 2, 9, 10, 11].includes(s) ? 1 : 0);
  assert.ok(t.act(1, 'selfDestruct'));
  assert.equal(t.g.badge, 'open');
  while (t.g.phase !== 'dusk') t.g.next();
  sheriffDay();
  // Number 1 self-destructed and number 9 died, so three candidates are left and nobody signs up again.
  assert.equal(t.g.phase, 'talk');
  assert.deepEqual([...t.g.talk.order].sort((a, b) => a - b), [2, 10, 11]);
  const again = Game.restore(JSON.parse(JSON.stringify(t.g.save())), { timers: clock(), onChange() {}, onSay() {} });
  again.act(3, { type: 'selfDestruct', step: again.stepId });
  assert.equal(again.badge, 'lost');
  assert.equal(again.phase, 'dusk');
  // Without a second self-destruct, only those who never ran vote.
  t.toVote();
  assert.ok(t.g.vote.voters.every((s) => ![1, 2, 9, 10, 11].includes(s)));
  t.vote(10);
  assert.equal(t.g.sheriff, 10);
});

test('self-destruct is possible during sign-up, but never during a vote or for the good side', () => {
  let t = make('12-idiot', { roles: IDIOT12, sheriff: true, badgeLoss: 'double' });
  t.g.next(); t.day();
  assert.equal(t.act(5, 'selfDestruct'), false);
  assert.ok(t.act(1, 'selfDestruct'));
  assert.equal(t.g.phase, 'dusk');
  t.g.next(); t.day();
  assert.equal(t.g.phase, 'signup', 'nobody had signed up yet, so sign-up starts again');
  t = make('9-hunter', { roles: HUNTER9 });
  t.g.next(); t.day(); t.toVote();
  assert.equal(t.act(1, 'selfDestruct'), false);
});

test('a computer wolf follows a person who self-destructed in the election', () => {
  const t = make('12-idiot', { roles: IDIOT12, sheriff: true, badgeLoss: 'double' });
  t.g.next(); t.day();
  for (let s = 1; s <= 12; s++) t.act(s, 'run', s >= 9 ? 1 : 0);
  assert.equal(decide(t.g, 2, [1], randomInt), null);
  t.act(1, 'selfDestruct');
  t.g.next(); t.wolves(12); t.day();
  assert.deepEqual([2, 3, 5].map((s) => decide(t.g, s, [1], randomInt)?.[0]), ['selfDestruct', undefined, undefined]);
  t.act(2, 'selfDestruct');
  assert.equal(t.g.p(12).alive, false);
  assert.ok(!t.g.queue.some((q) => q.type === 'words'), 'last words are for the first night only');
});
