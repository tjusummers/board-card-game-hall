import test from 'node:test';
import assert from 'node:assert/strict';
import { Avalon } from '../server/avalon.js';
import { write, writeAll, missing } from '../public/i18n.js';
import { BOARDS, isEvil, questPlan } from '../public/avalon.js';
import { findBoard } from '../public/games.js';

const pick = (a) => a[Math.floor(Math.random() * a.length)];

// A clock the test moves by hand.
function clock() {
  let now = 0; let job = null;
  return { set: (fn, ms) => (job = { fn, at: now + ms }), clear: () => { job = null; }, now: () => now,
    tick() { assert.ok(job, 'a timer should be running'); const j = job; job = null; now = j.at; j.fn(); }, get busy() { return !!job; } };
}

// roles: list by seat, so tests can place roles exactly.
function make(boardId, { roles, lady = false, leader = 1 } = {}) {
  const board = findBoard('avalon', boardId);
  const size = Object.values(board.roles).reduce((a, b) => a + b);
  const timers = clock();
  const said = [];
  const g = new Avalon({ board, settings: { lady }, timers, onSay: (lines) => said.push(writeAll('en', lines)),
    seats: Array.from({ length: size }, (_, i) => ({ name: `P${i + 1}` })) });
  if (roles) {
    roles.forEach((r, i) => { g.players[i].role = r; });
    g.leader = leader;
    if (lady) { g.lady = g.beside(leader, -1); g.ladies = [g.lady]; }
  }
  const act = (seat, type, target) => g.act(seat, { type, target, step: g.stepId });
  const night = () => { g.next(); while (timers.busy) timers.tick(); };
  const propose = (team) => { const { leader: l } = g; team.forEach((s) => assert.ok(act(l, 'teamPick', s))); assert.ok(act(l, 'propose')); };
  const vote = (yes) => { for (let s = 1; s <= size; s++) assert.ok(act(s, 'vote', s <= yes ? 1 : 0)); };
  // Sends a team and lets the given seats play fail cards.
  const quest = (team, fails = []) => { propose(team); vote(size); for (const s of team) assert.ok(act(s, 'quest', fails.includes(s) ? 0 : 1)); };
  return { g, timers, said, act, night, propose, vote, quest };
}

const S = 'servant';
const TEN = ['merlin', 'percival', S, S, S, S, 'morgana', 'mordred', 'oberon', 'assassin'];
const SIX = ['merlin', 'percival', S, S, 'morgana', 'assassin'];
const SEVEN = ['merlin', 'percival', S, S, 'morgana', 'oberon', 'assassin'];

test('boards have the official number of good and evil players, with one Merlin and one Assassin', () => {
  const evil = { 6: 2, 7: 3, 8: 3, 9: 3, 10: 4 };
  assert.deepEqual(Object.keys(BOARDS), Object.keys(evil));
  for (const [size, boards] of Object.entries(BOARDS)) for (const b of boards) {
    const deck = Object.entries(b.roles).flatMap(([r, n]) => Array(n).fill(r));
    assert.equal(deck.length, Number(size), b.id);
    assert.equal(deck.filter(isEvil).length, evil[size], b.id);
    assert.deepEqual([b.roles.merlin, b.roles.assassin], [1, 1]);
    if (b.roles.morgana) assert.ok(b.roles.percival);
  }
  assert.deepEqual(questPlan(6).map((q) => [q.team, q.fails]), [[2, 1], [3, 1], [4, 1], [3, 1], [4, 1]]);
  assert.deepEqual(questPlan(7).map((q) => [q.team, q.fails]), [[2, 1], [3, 1], [3, 1], [4, 2], [4, 1]]);
  assert.deepEqual(questPlan(10).map((q) => [q.team, q.fails]), [[3, 1], [4, 1], [4, 1], [5, 2], [5, 1]]);
});

test('each role recognises the right players, and only once it has been called', () => {
  const { g, timers } = make('a10-all', { roles: TEN });
  const sees = (s) => g.view(s).me.sees;
  for (let s = 1; s <= 10; s++) assert.equal(sees(s), null);
  g.next();
  const open = [];
  while (timers.busy) {
    const prompted = g.players.map((p) => p.seat).filter((s) => g.view(s).prompt);
    if (prompted.length) open.push(prompted);
    if (open.length === 1) assert.equal(sees(1), null, 'Merlin waits for the call');
    timers.tick();
  }
  assert.deepEqual(open, [[7, 8, 10], [1], [2]]);
  assert.deepEqual(sees(1), [7, 9, 10], 'not Mordred');
  assert.deepEqual(sees(2), [1, 7]);
  assert.deepEqual([sees(7), sees(8), sees(10)], [[8, 10], [7, 10], [7, 8]], 'not Oberon');
  assert.deepEqual([sees(9), sees(3)], [null, null]);
  for (let s = 0; s <= 10; s++) assert.deepEqual(g.view(s).players.filter((p) => p.role || p.evil).map((p) => p.seat), s ? [s] : []);
});

test('the judge calls the night in order, and names only roles that are in the game', () => {
  for (const b of Object.values(BOARDS).flat()) {
    const t = make(b.id);
    t.said.length = 0;
    t.night();
    const text = t.said.join(' ');
    const heads = t.said.map((l) => l.split('.')[0]).slice(0, -1);
    const steps = [['Evil players', b.roles.oberon ? ', except Oberon' : ''], ['Merlin', ''], ...(b.roles.percival ? [['Percival', '']] : [])];
    assert.deepEqual(heads, ['Night falls', ...steps.flatMap(([n, x]) => [`${n}${x}, open your eyes`, `${n}, close your eyes`]), 'Day breaks'], b.id);
    for (const r of ['Mordred', 'Morgana', 'Oberon']) assert.equal(text.includes(r), !!b.roles[r.toLowerCase()], `${b.id} ${r}`);
    assert.equal(t.g.phase, 'team');
  }
});

test('votes: a tie is a rejection, the lead passes on, and the fifth rejection ends the game', () => {
  const t = make('a6-morgana', { roles: SIX, leader: 6 });
  t.night();
  assert.equal(t.act(1, 'teamPick', 1), false, 'only the leader chooses');
  assert.equal(t.act(6, 'propose'), false, 'the team must be complete');
  t.propose([1, 2]);
  assert.ok(t.act(1, 'vote', 1));
  assert.equal(t.act(1, 'vote', 0), false, 'one vote each');
  assert.equal(JSON.stringify(t.g.view(2)).includes('ballots'), false);
  for (const s of [2, 3]) t.act(s, 'vote', 1);
  for (const s of [4, 5, 6]) t.act(s, 'vote', 0);
  assert.deepEqual([t.g.phase, t.g.leader, t.g.attempt, t.g.votes[0].ok], ['team', 1, 2, false]);
  t.propose([1, 2]); t.vote(4);
  assert.equal(t.g.phase, 'quest');
  t.act(1, 'quest', 1); t.act(2, 'quest', 1);
  assert.deepEqual([t.g.quests.length, t.g.leader, t.g.attempt], [1, 2, 1]);
  for (let i = 0; i < 5; i++) { assert.equal(t.g.phase, 'team'); t.propose([1, 2, 3]); t.vote(0); }
  assert.deepEqual([t.g.phase, t.g.winner], ['over', 'evil']);
});

test('quests: good cannot fail, one fail is enough, and the fourth needs two with 7 players', () => {
  const t = make('a7-oberon', { roles: SEVEN });
  t.night();
  t.propose([1, 5]); t.vote(7);
  assert.equal(t.act(1, 'quest', 0), false);
  assert.equal(t.act(3, 'quest', 1), false, 'only the team plays');
  assert.ok(t.act(1, 'quest', 1)); assert.ok(t.act(5, 'quest', 0));
  assert.deepEqual(t.g.quests[0], { team: [1, 5], fails: 1, ok: false });
  // Nobody is told which player on the team failed it.
  for (let s = 1; s <= 7; s++) assert.doesNotMatch(JSON.stringify(t.g.view(s)), /Fail cards came from|"cards"/);
  t.quest([1, 2, 3]); t.quest([1, 2, 3]);
  t.quest([1, 2, 3, 7], [7]);
  assert.deepEqual(t.g.quests[3], { team: [1, 2, 3, 7], fails: 1, ok: true });
  assert.equal(t.g.phase, 'assassin');
  const u = make('a7-oberon', { roles: SEVEN });
  u.night(); u.quest([1, 2]); u.quest([1, 2, 5], [5]); u.quest([1, 2, 6], [6]); u.quest([1, 2, 5, 7], [5, 7]);
  assert.deepEqual([u.g.quests[3].ok, u.g.winner], [false, 'evil']);
});

test('the Assassin gets one guess after three successes', () => {
  for (const [target, winner] of [[1, 'evil'], [2, 'good']]) {
    const t = make('a6-morgana', { roles: SIX });
    t.night(); t.quest([1, 2]); t.quest([1, 2, 3]); t.quest([1, 2, 3, 4]);
    assert.deepEqual(t.g.view(3).players.filter((p) => p.evil).map((p) => p.seat), [5, 6]);
    assert.equal(t.g.view(3).players.some((p) => p.role && p.seat !== 3), false);
    assert.equal(t.act(5, 'stab', 1), false, 'only the Assassin');
    assert.equal(t.act(6, 'stab', 5), false, 'only good players');
    assert.ok(t.act(6, 'stab', target));
    assert.equal(t.g.winner, winner);
    assert.ok(t.g.view(3).players.every((p) => p.role));
  }
});

test('the Lady of the Lake checks after quests 2, 3 and 4, and never a former holder', () => {
  const t = make('a7-oberon', { roles: SEVEN, lady: true });
  assert.equal(t.g.lady, 7, 'starts on the right of the first leader');
  t.night(); t.quest([1, 2]);
  assert.equal(t.g.phase, 'team');
  t.quest([1, 2, 5], [5]);
  assert.equal(t.g.phase, 'lady');
  assert.equal(t.act(7, 'check', 7), false);
  assert.ok(t.act(7, 'check', 5));
  assert.equal(t.act(7, 'check', 4), false, 'one check');
  assert.equal(t.g.view(7).prompt.result.evil, true);
  for (const s of [1, 2, 3, 4, 5, 6]) assert.deepEqual([t.g.view(s).prompt, t.g.view(s).me.checks], [null, []]);
  assert.ok(t.act(7, 'checkSeen'));
  t.quest([1, 2, 3]);
  assert.equal(t.act(5, 'check', 7), false, 'a former holder cannot be checked');
  assert.ok(t.act(5, 'check', 1)); t.act(5, 'checkSeen');
  t.quest([1, 5, 6, 7], [5, 6]);
  assert.equal(t.g.lady, 1);
  assert.ok(t.act(1, 'check', 2)); t.act(1, 'checkSeen');
  t.quest([1, 2, 3, 4]);
  assert.equal(t.g.phase, 'assassin');
});

test('old taps are ignored after the game has moved on', () => {
  const t = make('a6-morgana', { roles: SIX });
  t.night();
  const old = t.g.stepId;
  t.propose([1, 2]);
  assert.equal(t.g.act(1, { type: 'vote', target: 1, step: old }), false);
});

test('random games on every board finish, survive saving after every move, and read well in Chinese', () => {
  const wins = { good: 0, evil: 0 };
  for (const b of Object.values(BOARDS).flat()) for (let k = 0; k < 40; k++) {
    const t = make(b.id, { lady: k % 2 === 0 });
    let { g } = t;
    const said = (lines) => assert.doesNotMatch(writeAll('zh', lines), /[A-Za-z{}]|undefined/);
    const restore = () => { g.stop(); g = Avalon.restore(JSON.parse(JSON.stringify(g.save())), { timers: t.timers, onChange() {}, onSay: said }); g.resume(); };
    let moves = 0;
    while (g.phase !== 'over') {
      assert.ok(++moves < 5000, `${b.id} stuck in ${g.phase}`);
      if (k < 5) restore();
      const { seat } = pick(g.players);
      const v = g.view(seat);
      const q = v.prompt;
      for (const line of [v.next, v.nextWarning]) if (line) write('zh', line);
      const act = (type, target) => assert.ok(g.act(seat, { type, target, step: g.stepId }), `${b.id}: refused ${type}`);
      if (q?.kind === 'ready') act('ready');
      else if (q?.kind === 'team') { if (q.picks.length === q.size) act('propose'); else act('teamPick', pick(g.players).seat); }
      else if (q?.kind === 'vote') act('vote', Math.random() < 0.6 ? 1 : 0);
      else if (q?.kind === 'quest') act('quest', q.canFail && Math.random() < 0.6 ? 0 : 1);
      else if (q?.kind === 'lady') { if (q.result) act('checkSeen'); else act('check', pick(q.targets)); }
      else if (q?.kind === 'stab') act('stab', pick(q.targets));
      else if (t.timers.busy) t.timers.tick();
      else if (g.phase === 'deal' || Math.random() < 0.01) g.next();
    }
    assert.equal(t.timers.busy, false);
    for (const x of g.history) said(x.text);
    wins[g.winner]++;
  }
  assert.ok(wins.good && wins.evil);
  assert.deepEqual([...missing], [], 'every line has a Chinese version');
});
