import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer } from '../server/index.js';

// A phone on the real network protocol.
function phone(port, first) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  const p = { ws, state: null, joined: null, error: null, waiters: [], onState: null,
    send: (m) => ws.send(JSON.stringify(m)),
    until: (fn) => new Promise((ok, no) => {
      if (fn(p)) return ok(p);
      const timer = setTimeout(() => no(new Error(`timed out waiting for ${fn}`)), 5000);
      p.waiters.push(() => fn(p) && (clearTimeout(timer), ok(p), true));
    }) };
  ws.on('open', () => p.send(first));
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.t === 'state') { p.state = m; p.onState?.(m); }
    if (m.t === 'joined') p.joined = m;
    if (m.t === 'error') p.error = m.error;
    p.waiters = p.waiters.filter((w) => !w());
  });
  return p;
}

async function seated(server, size) {
  const host = await phone(server.port, { t: 'create' }).until((p) => p.state);
  host.send({ t: 'setup', size });
  const { code } = host.joined;
  const phones = [host];
  for (let i = 1; i < size; i++) phones.push(await phone(server.port, { t: 'join', code: code.toLowerCase() }).until((p) => p.state));
  phones.forEach((p, i) => { p.send({ t: 'name', name: `Player ${i + 1}` }); p.send({ t: 'sit', seat: i + 1 }); });
  await host.until((p) => p.state.seats.length === size && p.state.seats.every(Boolean));
  return { host, phones, code };
}

test('joining, seats, host powers, and reconnecting', async (t) => {
  const server = await startServer({ port: 0, speed: 0.001 });
  t.after(() => server.close());
  const { host, phones, code } = await seated(server, 9);

  const late = await phone(server.port, { t: 'join', code }).until((p) => p.state);
  late.send({ t: 'sit', seat: 1 });
  late.send({ t: 'name', name: '<b>Late</b>  \n name that is too long' });
  late.send({ t: 'sit', seat: 1 });
  late.send({ t: 'setup', size: 12 });
  late.send({ t: 'start' });
  await late.until((p) => p.state.name);
  assert.equal([...late.state.name].length <= 14, true);
  assert.equal(late.state.seat, null, 'a taken seat stays taken');
  assert.equal(late.state.size, 9, 'only the host changes the setup');
  assert.equal(late.state.game, null, 'only the host starts');

  host.send({ t: 'start' });
  await Promise.all(phones.map((p) => p.until((x) => x.state.game)));
  const before = phones[3].state.game.me;
  phones[3].ws.close();
  await host.until((p) => !p.state.seats[3].online);
  const back = await phone(server.port, { t: 'join', code, token: phones[3].joined.token }).until((p) => p.state?.game);
  assert.deepEqual([back.state.seat, back.state.game.me.role], [4, before.role]);

  // Nothing secret travels: tokens only to their owner, other roles to nobody.
  assert.ok(!JSON.stringify(late.state).includes(host.joined.token));
  assert.equal(late.state.game.players.some((p) => p.role), false);
  const missing = await phone(server.port, { t: 'join', code: 'QQQQ' }).until((p) => p.error);
  assert.equal(missing.error, 'missing');
});

for (const size of [9, 10, 11, 12]) {
  test(`a full ${size}-player game over the network`, async (t) => {
    const server = await startServer({ port: 0, speed: 0.001 });
    t.after(() => server.close());
    const { host, phones } = await seated(server, size);
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    for (const p of phones) p.onState = ({ game: g, seat }) => {
      const act = (type, target) => p.send({ t: 'act', type, target, step: g.step });
      const q = g?.prompt;
      // Answer each new prompt once, as a person would.
      const key = JSON.stringify([g?.step, g?.phase, g?.progress, q && { ...q, left: 0 }]);
      if (key === p.answered) return;
      p.answered = key;
      if (q) {
        if (q.kind === 'ready') act('ready');
        if (q.kind === 'guard') act('guard', pick(q.targets));
        if (q.kind === 'wolves') {
          const good = q.targets.filter((s) => s !== seat && !g.players[s - 1].mate);
          if (q.agreed) act('wolfConfirm'); else if (q.picks[seat] !== good[0]) act('wolfPick', good[0]);
        }
        if (q.kind === 'witch') act(q.canSave ? 'save' : 'witchPass');
        if (q.kind === 'seer') { if (q.result) act('checkSeen'); else act('check', pick(q.targets)); }
        if (q.kind === 'run') act('run', seat <= 2 ? 1 : 0);
        if (q.kind === 'direction') act('direction', 1);
        if (q.kind === 'speak') act('doneSpeaking');
        if (q.kind === 'vote') act('vote', pick(q.targets));
        if (q.kind === 'final') act('final', q.canShoot ? pick(q.targets) : 0);
        if (q.kind === 'badge') act('badge', pick(q.targets));
      } else if (p === host && g && ((g.phase === 'deal' && g.progress.done === size) || g.phase === 'dusk')) p.send({ t: 'next', step: g.step });
    };
    host.send({ t: 'start' });
    await host.until((p) => p.state.game?.phase === 'over');
    assert.ok(['wolf', 'good'].includes(host.state.game.winner));
    assert.ok(host.state.game.players.every((p) => p.role), 'all roles are shown at the end');
    host.onState = null;
    host.send({ t: 'lobby' });
    await host.until((p) => !p.state.game && p.state.seats.every(Boolean));
  });
}

test('phones pick up a night after the server restarts', { skip: !process.env.TEST_REDIS_URL && 'set TEST_REDIS_URL to run' }, async (t) => {
  const redisUrl = process.env.TEST_REDIS_URL;
  const first = await startServer({ port: 0, speed: 0.01, redisUrl });
  const { host, phones, code } = await seated(first, 9);
  host.send({ t: 'start' });
  await host.until((p) => p.state.game);
  host.send({ t: 'next', step: host.state.game.step });
  await Promise.any(phones.map((p) => p.until((x) => x.state.game?.prompt?.kind === 'wolves')));
  const roles = phones.map((p) => p.state.game.me.role);
  await first.close();

  const second = await startServer({ port: 0, speed: 0.01, redisUrl });
  t.after(() => second.close());
  const back = await Promise.all(phones.map((p) => phone(second.port, { t: 'join', code, token: p.joined.token }).until((x) => x.state?.game)));
  assert.deepEqual(back.map((p) => p.state.game.me.role), roles);
  assert.equal(back[0].state.isHost, true);
  await back[0].until((p) => p.state.game.day === 1 && p.state.game.phase !== 'night');
});

test('one person can practise a whole game, and a friend can take a computer player\'s seat', async (t) => {
  const server = await startServer({ port: 0, speed: 0.001 });
  t.after(() => server.close());
  for (const role of ['werewolf', 'seer']) {
    const host = await phone(server.port, { t: 'create' }).until((p) => p.state);
    host.send({ t: 'name', name: 'Host' });
    host.send({ t: 'sit', seat: 3 });
    host.send({ t: 'bots', on: true });
    host.send({ t: 'wish', role });
    await host.until((p) => p.state.wish === role && p.state.seats.every(Boolean));
    const friend = await phone(server.port, { t: 'join', code: host.joined.code }).until((p) => p.state);
    friend.send({ t: 'bots', on: false });
    friend.send({ t: 'name', name: 'Friend' });
    friend.send({ t: 'sit', seat: 3 });
    friend.send({ t: 'sit', seat: 5 });
    await friend.until((p) => p.state.seat === 5);
    assert.equal(friend.state.seats.filter((s) => s.bot).length, 7);
    assert.equal(friend.state.wish, null, 'a wish stays private');
    friend.send({ t: 'stand' });
    host.send({ t: 'bots', on: true });
    await host.until((p) => p.state.seats.every(Boolean) && p.state.seats[4].bot);
    // The host does nothing except move the day along, so timeouts and computer players carry the game.
    host.onState = ({ game: g }) => { if (g?.next && ['deal', 'dusk', 'resolve', 'vote', 'talk'].includes(g.phase)) host.send({ t: 'next', step: g.step }); };
    host.send({ t: 'start' });
    await host.until((p) => p.state.game);
    assert.equal(host.state.game.me.role, role);
    await host.until((p) => p.state.game?.phase === 'over');
  }
});
