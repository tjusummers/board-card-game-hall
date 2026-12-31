import { ROLES, BOARDS, SIZES, findBoard, isWolf } from './werewolf.js';
import { icon } from './icons.js';

const app = document.getElementById('app');
const net = document.getElementById('net');

// ---- small helpers ----
// All text goes in as text nodes, so names can never become markup.
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'svg') el.innerHTML = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return this[`_${k}`] ?? null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { this[`_${k}`] = v; } },
};
const button = (label, onclick, cls = '', extra = {}) => h('button', { type: 'button', class: cls, onclick, ...extra }, label);

// ---- connection ----
let ws, state = null, joined = null, retry = 0, failed = null, creating = false, receivedAt = 0;
const roomCode = () => location.pathname.match(/^\/r\/([A-Za-z]{4})$/)?.[1].toUpperCase();
const send = (msg) => { if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); };
const act = (type, target) => send({ t: 'act', type, target, step: state.game.step });

function connect() {
  const code = roomCode();
  if (!code && !creating) return;
  if (ws) { ws.onclose = null; ws.close(); }
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => {
    retry = 0;
    net.hidden = true;
    send(creating ? { t: 'create' } : { t: 'join', code, token: store.get(`room-${code}`) });
  };
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.t === 'joined') {
      joined = msg;
      failed = null;
      store.set(`room-${msg.code}`, msg.token);
      if (creating) { creating = false; history.pushState(null, '', `/r/${msg.code}`); }
      const name = store.get('name');
      if (name) send({ t: 'name', name });
    } else if (msg.t === 'state') {
      state = msg;
      receivedAt = Date.now();
      render();
    } else if (msg.t === 'say') {
      if (voiceOn()) speak(msg.text);
    } else if (msg.t === 'error') {
      failed = msg.error;
      creating = false;
      ws.onclose = null;
      ws.close();
      render();
    }
  };
  ws.onclose = () => {
    net.hidden = false;
    setTimeout(connect, Math.min(5000, 400 * 2 ** retry++));
  };
}
// Free hosts put a site to sleep when no messages arrive, for example during a long speech.
setInterval(() => { if (state) send({ t: 'awake' }); }, 60000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (!failed && ws && ws.readyState > 1) connect();
  if (state?.game) stayAwake();
});
addEventListener('popstate', () => location.reload());

// ---- the judge's voice ----
const voiceOn = () => (store.get('voice') ?? (state?.isHost ? 'on' : 'off')) === 'on';
let voiceProblem = false;
function speak(text) {
  if (!('speechSynthesis' in window)) { voiceProblem = true; return; }
  const u = new SpeechSynthesisUtterance(text);
  const voices = speechSynthesis.getVoices();
  u.lang = 'en-US';
  u.voice = voices.find((v) => v.lang.startsWith('en') && v.default) || voices.find((v) => v.lang.startsWith('en')) || null;
  u.rate = 0.95;
  speechSynthesis.speak(u);
}
let lock = null;
async function stayAwake() {
  try { if (!lock || lock.released) lock = await navigator.wakeLock.request('screen'); } catch { /* not supported here */ }
}

// ---- local screen state; reset whenever the game moves to a new step ----
let ui = { step: null, pick: null, card: false, power: false };
let copied = false;
let editingName = false;
let setupOpen = false;

function render() {
  const step = state?.game ? state.game.step : 'lobby';
  if (ui.step !== step) ui = { step, pick: null, card: false, power: false };
  const night = state?.game?.phase === 'night';
  document.body.className = night ? 'night' : '';
  document.querySelector('meta[name=theme-color]').content = night ? '#0b0f14' : '#e9e4d4';
  // Keep the name being typed when someone else's action redraws the page.
  const typing = document.activeElement?.id === 'name' ? document.activeElement.value : null;
  const scroll = scrollY;
  app.replaceChildren(...[failed || !roomCode() ? home() : !state ? h('p', { class: 'center' }, 'Opening the room…')
    : !state.name || editingName ? nameForm() : state.game ? game() : lobby()].flat(9).filter(Boolean));
  if (typing !== null) { const i = document.getElementById('name'); if (i) { i.value = typing; i.focus(); } }
  scrollTo(0, scroll);
}
const set = (patch) => { Object.assign(ui, patch); render(); };

// ---- home and name ----
function home() {
  const open = (e) => {
    e.preventDefault();
    const code = e.target.code.value.trim().toUpperCase();
    if (/^[A-Z]{4}$/.test(code)) location.href = `/r/${code}`;
  };
  return h('section', { class: 'home' },
    h('div', { class: 'moon', svg: icon('werewolf') }),
    h('h1', null, 'Werewolf'),
    h('p', null, 'For 9 to 12 friends in one room. Everyone plays on their own phone, and the game is the judge.'),
    failed === 'missing' && h('p', { class: 'alert' }, 'That room is not open any more. Check the code, or create a new room.'),
    failed === 'full' && h('p', { class: 'alert' }, 'That room is full.'),
    failed === 'busy' && h('p', { class: 'alert' }, 'Too many rooms are open right now. Try again later.'),
    button('Create a room', () => { failed = null; creating = true; history.replaceState(null, '', '/'); connect(); }, 'primary'),
    h('form', { class: 'row', onsubmit: open },
      h('input', { name: 'code', maxlength: 4, placeholder: 'Room code', 'aria-label': 'Room code', autocapitalize: 'characters', autocomplete: 'off' }),
      h('button', { type: 'submit' }, 'Join')));
}

function nameForm() {
  return h('form', { class: 'home', onsubmit: (e) => {
    e.preventDefault();
    const name = e.target.elements.name.value.trim();
    if (!name) return;
    store.set('name', name);
    editingName = false;
    send({ t: 'name', name });
  } },
  h('h1', null, `Room ${state.code}`),
  h('label', { for: 'name' }, 'What should the table call you?'),
  h('input', { id: 'name', name: 'name', maxlength: 14, autocomplete: 'nickname', value: state.name || store.get('name') || '' }),
  h('button', { type: 'submit', class: 'primary' }, 'Continue'));
}

// ---- lobby ----
function shareLink() {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const base = local && joined?.lan ? `http://${joined.lan}:${joined.port}` : location.origin;
  return `${base}/r/${state.code}`;
}

async function share() {
  const url = shareLink();
  if (navigator.share) { try { await navigator.share({ title: 'Werewolf', text: `Join room ${state.code}`, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); } catch {
    const t = h('textarea', { value: url });
    document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
  }
  copied = true; render();
  setTimeout(() => { copied = false; render(); }, 2000);
}

function qr(text) {
  const q = window.qrcode(0, 'M');
  q.addData(text);
  q.make();
  return h('div', { class: 'qr', role: 'img', 'aria-label': 'QR code for the room link', svg: q.createSvgTag({ scalable: true, margin: 2 }) });
}

function lobby() {
  const s = state;
  const filled = s.seats.filter(Boolean).length;
  const b = findBoard(s.board);
  return [
    h('header', { class: 'top' }, h('h1', null, 'Room ', h('b', null, s.code)),
      button(s.name, () => { editingName = true; render(); }, 'quiet', { 'aria-label': `Change your name, ${s.name}` })),
    h('section', { class: 'invite' }, qr(shareLink()),
      h('div', null, h('p', null, 'Friends scan this, or open the link:'), h('p', { class: 'link' }, shareLink()),
        button(copied ? 'Link copied' : 'Share link', share))),
    h('h2', null, s.seat ? `You are number ${s.seat}` : 'Choose your number'),
    h('p', { class: 'sub' }, `${filled} of ${s.size} seated.`, s.standing.length ? ` Still standing: ${s.standing.join(', ')}.` : ''),
    h('div', { class: 'seats' }, s.seats.map((p, i) => {
      const seat = i + 1;
      const mine = s.seat === seat;
      return h('div', { class: 'cell' },
        button([h('span', { class: 'num' }, seat), h('span', { class: 'who' }, p ? p.name : 'Free'), p && !p.online && h('small', null, 'offline')],
          () => (mine ? send({ t: 'stand' }) : send({ t: 'sit', seat })),
          `seat ${mine ? 'mine' : p ? 'taken' : 'free'}`, { disabled: p && !mine, 'aria-label': `Number ${seat}, ${p ? p.name : 'free'}` }),
        s.isHost && p && !mine && button('×', () => send({ t: 'unseat', seat }), 'x', { 'aria-label': `Free number ${seat}` }));
    })),
    h('h2', null, `${s.size} players: ${b.name}`),
    roleRow(b),
    h('p', { class: 'sub' }, rulesLine(s.settings)),
    s.isHost ? hostSetup() : h('p', { class: 'wait' }, filled === s.size ? 'Everyone is seated. Waiting for the host to start.' : 'The host starts the game when every number is taken.'),
  ];
}

const rulesLine = (o) => `${o.sheriff ? 'With' : 'No'} sheriff. Witch can save herself ${{ first: 'on the first night only', never: 'never', always: 'on any night' }[o.selfSave]}. Up to ${o.nightSeconds} seconds for each night action.`;
const roleRow = (b) => h('ul', { class: 'roles' }, Object.entries(b.roles).map(([r, n]) =>
  h('li', { class: ROLES[r].team }, h('span', { svg: icon(r) }), h('span', null, `${ROLES[r].name}${n > 1 ? ` × ${n}` : ''}`))));

function hostSetup() {
  const s = state;
  const o = s.settings;
  const setup = (patch) => send({ t: 'setup', ...patch });
  const choice = (label, options, value, key) => h('fieldset', null, h('legend', null, label),
    h('div', { class: 'choices' }, options.map(([v, text]) => button(text, () => setup({ [key]: v }), v === value ? 'on' : '', { 'aria-pressed': String(v === value) }))));
  const missing = s.seats.filter((x) => !x).length;
  return [
    h('section', { class: 'setup' },
      choice('Players', SIZES.map((n) => [n, n]), s.size, 'size'),
      choice('Roles', BOARDS[s.size].map((b) => [b.id, b.name]), s.board, 'board'),
      h('details', { open: setupOpen, ontoggle: (e) => { setupOpen = e.target.open; } }, h('summary', null, 'More rules'),
        choice('Sheriff', [[true, 'Yes'], [false, 'No']], o.sheriff, 'sheriff'),
        choice('Witch can save herself', [['first', 'First night'], ['always', 'Any night'], ['never', 'Never']], o.selfSave, 'selfSave'),
        choice('Seconds for each night action', [30, 45, 60, 90].map((n) => [n, n]), o.nightSeconds, 'nightSeconds')),
      voiceRow()),
    h('div', { class: 'bar' }, button(missing ? `${missing} more to sit down` : 'Deal the cards', () => {
      stayAwake();
      if (voiceOn() && 'speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance(' '));
      send({ t: 'start' });
    }, 'primary', { disabled: missing > 0 })),
  ];
}

function voiceRow() {
  return h('div', { class: 'voice' },
    h('p', null, voiceProblem || !('speechSynthesis' in window) ? 'This browser cannot speak. Open the room in Safari or Chrome on the phone that will be the judge.'
      : voiceOn() ? 'This phone speaks for the judge. Turn the volume up so the whole room can hear.' : 'The judge is silent on this phone.'),
    h('div', { class: 'row' },
      button(voiceOn() ? 'Turn voice off' : 'Turn voice on', () => { const on = !voiceOn(); store.set('voice', on ? 'on' : 'off'); if (on) speak('The judge will speak from this phone.'); else window.speechSynthesis?.cancel(); render(); }),
      voiceOn() && button('Test voice', () => { speak('Night falls. Everyone, close your eyes.'); render(); })));
}

// ---- game ----
const TITLES = { deal: 'Role cards', dawn: 'Daybreak', signup: 'Sheriff election', direction: 'Speeches', talk: 'Speeches', vote: 'Vote', resolve: 'Before we go on', dusk: 'Day is over' };

function game() {
  const g = state.game;
  if (g.phase === 'over') return over();
  const me = g.me;
  const night = g.phase === 'night';
  if (night) {
    return [h('header', { class: 'top' }, h('h1', null, `Night ${g.day}`), me && h('span', { class: 'tag' }, `You are ${me.seat}`)),
      g.prompt ? promptPanel(g.prompt) : h('section', { class: 'sleep' }, h('div', { class: 'moon' }),
        h('p', null, !me ? 'The table is asleep.' : me.alive ? 'Keep your eyes closed until your role is called.' : 'You are out of the game. Please stay silent.'))];
  }
  const title = g.phase === 'talk' && g.players.some((p) => p.candidate) ? 'Sheriff election' : TITLES[g.phase];
  return [
    h('header', { class: 'top' }, h('h1', null, g.day ? `Day ${g.day}: ${title}` : title), me && h('span', { class: 'tag' }, `You are ${me.seat}`)),
    h('p', { class: 'caption', 'aria-live': 'polite' }, g.caption),
    g.progress && h('p', { class: 'sub' }, `${g.progress.done} of ${g.progress.total} done`),
    g.prompt && promptPanel(g.prompt),
    me && myCard(me),
    table(),
    g.lastVote && voteResult(g.lastVote),
    voiceOn() || state.isHost ? h('details', { class: 'setup' }, h('summary', null, 'Judge settings'), voiceRow(),
      state.isHost && button('End this game', () => { if (ui.power === 'end') send({ t: 'lobby' }); else set({ power: 'end' }); }, 'danger')) : null,
    ui.power === 'end' && confirmBox('End the game and return everyone to the lobby?', () => send({ t: 'lobby' })),
    state.isHost && g.next && h('div', { class: 'bar' }, button(g.next, () => { stayAwake(); send({ t: 'next', step: g.step }); }, 'primary')),
  ];
}

const confirmBox = (text, yes) => h('div', { class: 'confirm', role: 'alertdialog', 'aria-label': text }, h('p', null, text),
  h('div', { class: 'row' }, button('Cancel', () => set({ power: false })), button('Yes', yes, 'danger')));

function table() {
  const g = state.game;
  return h('div', { class: 'seats table' }, g.players.map((p) => h('div', { class: 'cell' },
    h('div', { class: `seat still ${p.alive ? '' : 'dead'} ${p.speaking ? 'speaking' : ''} ${state.seat === p.seat ? 'mine' : ''}` },
      h('span', { class: 'num' }, p.seat), h('span', { class: 'who' }, p.name),
      h('small', null, [!p.alive && 'out', p.sheriff && 'sheriff', p.candidate && 'running', p.voted && 'voted',
        p.role && p.seat !== state.seat && ROLES[p.role].name, p.alive && !state.seats[p.seat - 1]?.online && 'offline'].filter(Boolean).join(', '))))));
}

function cardFace(role) {
  const r = ROLES[role];
  return h('div', { class: `card ${r.team}` }, h('div', { class: 'art', svg: icon(role) }), h('h2', null, r.name), h('p', null, r.text));
}

function myCard(me) {
  const g = state.game;
  if (!ui.card) return button('Look at my card', () => set({ card: true }), 'cardback');
  const mates = g.players.filter((p) => p.mate);
  const power = me.powers.selfDestruct ? 'selfDestruct' : me.powers.duel ? 'duel' : null;
  return h('section', { class: 'mine-panel' }, cardFace(me.role),
    mates.length > 0 && h('p', null, `Your fellow wolves: ${mates.map((p) => `${p.seat} ${p.name}`).join(', ')}.`),
    me.checks?.length > 0 && h('ul', { class: 'plain' }, me.checks.map((c) => h('li', null, `Night ${c.night}: number ${c.seat} is ${c.wolf ? 'a werewolf' : 'good'}.`))),
    me.potions && h('p', null, `Antidote ${me.potions.antidote ? 'ready' : 'used'}. Poison ${me.potions.poison ? 'ready' : 'used'}.`),
    power && !ui.power && button(power === 'duel' ? 'Duel a player' : 'Self-destruct', () => set({ power, pick: null }), 'danger'),
    power && ui.power === power && powerPanel(power, me),
    button('Hide my card', () => set({ card: false, power: false })));
}

function powerPanel(power, me) {
  const needs = power === 'duel' || me.role === 'whiteWolfKing';
  const targets = state.game.players.filter((p) => p.alive && p.seat !== me.seat).map((p) => p.seat);
  return h('div', { class: 'confirm' },
    h('p', null, power === 'duel' ? 'Choose who to duel. This reveals you to everyone.'
      : needs ? 'Choose who to take with you. This reveals you and ends the day.' : 'This reveals you as a werewolf, removes you, and ends the day.'),
    needs && picker(targets),
    h('div', { class: 'row' }, button('Cancel', () => set({ power: false, pick: null })),
      button(power === 'duel' ? 'Duel' : 'Self-destruct', () => act(power, needs ? ui.pick : undefined), 'danger', { disabled: needs && !ui.pick })));
}

// By day a neighbour may glance over, so fellow wolves are only marked at night.
// A grid of numbers to choose from. notes adds a line under a seat, such as another wolf's pick.
function picker(targets, onpick = (seat) => set({ pick: seat }), selected = ui.pick, notes = {}) {
  return h('div', { class: 'seats pick' }, state.game.players.filter((p) => targets.includes(p.seat)).map((p) => h('div', { class: 'cell' },
    button([h('span', { class: 'num' }, p.seat), h('span', { class: 'who' }, p.seat === state.seat ? `${p.name} (you)` : p.name),
      h('small', null, notes[p.seat] || (p.mate && state.game.phase === 'night' ? 'wolf' : ''))],
    () => onpick(p.seat), `seat ${selected === p.seat ? 'on' : ''}`, { 'aria-pressed': String(selected === p.seat) }))));
}

function promptPanel(p) {
  const panel = (title, ...kids) => h('section', { class: 'prompt' }, h('h2', null, title), kids,
    p.left !== undefined && h('div', { class: 'timer' }, h('i', { style: `animation-duration:${p.total}ms;animation-delay:${p.left - p.total - (Date.now() - receivedAt)}ms` })));
  const confirm = (label, type) => button(label, () => act(type, ui.pick), 'primary', { disabled: !ui.pick });
  const nameOf = (s) => `number ${s}, ${state.game.players[s - 1].name}`;

  switch (p.kind) {
    case 'ready':
      return panel('Your role is ready', h('p', null, 'Make sure nobody can see your screen.'),
        ui.card ? button('I know my role', () => act('ready'), 'primary') : null);
    case 'guard':
      return panel('Who do you protect tonight?', p.last && h('p', null, `Not number ${p.last}, whom you protected last night.`), picker(p.targets),
        h('div', { class: 'row' }, button('Protect nobody', () => act('guard', 0)), confirm('Protect', 'guard')));
    case 'wolves': {
      const mine = p.picks[state.seat];
      const notes = {};
      for (const [s, t] of Object.entries(p.picks)) if (t) notes[t] = notes[t] ? `${notes[t]}, ${s}` : `chosen by ${s}`;
      const none = Object.entries(p.picks).filter(([, t]) => t === 0).map(([s]) => s);
      return panel('Choose one target together', h('p', null, 'Every wolf must choose the same number. Point, do not speak.'),
        picker(p.targets, (s) => act('wolfPick', s), mine, notes),
        none.length > 0 && h('p', null, `Attack nobody: chosen by ${none.join(', ')}.`),
        h('div', { class: 'row' }, button('Attack nobody', () => act('wolfPick', 0), mine === 0 ? 'on' : ''),
          button(p.agreed ? (mine ? `Attack ${mine}` : 'Attack nobody, confirm') : 'Not agreed yet', () => act('wolfConfirm'), 'primary', { disabled: !p.agreed })));
    }
    case 'witch':
      return panel('Witch', h('p', null, !p.knows ? 'Your antidote is used, so you are not told who was attacked.'
        : p.victim ? `The werewolves attacked ${p.victim === state.seat ? 'you' : nameOf(p.victim)}.` : 'Nobody was attacked tonight.'),
      p.canSave && button(p.victim === state.seat ? 'Use the antidote on yourself' : `Save number ${p.victim}`, () => act('save'), 'save'),
      p.knows && p.victim === state.seat && !p.canSave && h('p', null, 'You cannot save yourself tonight.'),
      p.canPoison && (ui.power === 'poison' ? [h('p', null, 'Who do you poison?'), picker(p.targets), confirm('Poison', 'poison')]
        : button('Use the poison', () => set({ power: 'poison' }), 'danger')),
      button('Do nothing tonight', () => act('witchPass')));
    case 'seer':
      if (p.result) return panel(`Number ${p.result.seat} is ${p.result.wolf ? 'a werewolf' : 'good'}`,
        h('div', { class: `verdict ${p.result.wolf ? 'wolf' : 'good'}`, svg: icon(p.result.wolf ? 'werewolf' : 'villager') }),
        button('Close my eyes', () => act('checkSeen'), 'primary'));
      return panel('Who do you check tonight?', picker(p.targets), confirm('Check', 'check'));
    case 'run':
      return panel('Run for sheriff?', h('p', null, 'The sheriff\'s vote counts as 1.5, and they choose the speaking order. Candidates cannot vote in the election.'),
        h('div', { class: 'row' }, button('Do not run', () => act('run', 0)), button('Run', () => act('run', 1), 'primary')));
    case 'direction':
      return panel('Who speaks first?', h('p', null, 'You speak last.'),
        h('div', { class: 'row' }, button('Lower numbers', () => act('direction', 0)), button('Higher numbers', () => act('direction', 1))));
    case 'speak':
      return panel('Your turn to speak', button('I have finished', () => act('doneSpeaking'), 'primary'), p.withdraw && button('Withdraw from the election', () => act('withdraw')));
    case 'withdraw': return panel('You are running for sheriff', button('Withdraw from the election', () => act('withdraw')));
    case 'vote':
      return panel(p.mode === 'sheriff' ? 'Who should be sheriff?' : 'Who do you vote out?', picker(p.targets),
        h('div', { class: 'row' }, button('Abstain', () => act('vote', 0)), confirm(ui.pick ? `Vote for ${ui.pick}` : 'Vote', 'vote')));
    case 'final':
      // Everyone who dies gets this step, so it does not give away the hunter.
      return panel('You are out of the game', h('p', null, p.canShoot ? 'You may take one player with you.' : p.skilled ? 'You were poisoned, so you cannot shoot.' : 'You have no final action. Tap continue so the game can go on.'),
        p.canShoot && picker(p.targets), p.canShoot && confirm('Shoot', 'final'),
        button(p.canShoot ? 'Do not shoot' : 'Continue', () => act('final', 0), p.canShoot ? '' : 'primary'));
    case 'badge':
      return panel('Who gets the badge?', picker(p.targets), h('div', { class: 'row' }, button('Tear it up', () => act('badge', 0)), confirm('Pass the badge', 'badge')));
  }
}

function voteResult(v) {
  const rows = Object.entries(v.tally).sort((a, b) => b[1] - a[1]);
  const from = (t) => v.votes.filter((x) => x.target === t).map((x) => x.seat).join(', ');
  return h('section', { class: 'result' }, h('h2', null, v.mode === 'sheriff' ? 'Sheriff vote' : 'Last vote'),
    h('ul', { class: 'plain' }, rows.map(([t, n]) => h('li', null, h('b', null, `Number ${t}: ${n}`), ` from ${from(Number(t))}`)),
      from(0) && h('li', null, h('b', null, 'Abstained: '), from(0))));
}

function over() {
  const g = state.game;
  const won = g.me && (isWolf(g.me.role) ? 'wolf' : 'good') === g.winner;
  return [
    h('header', { class: 'top' }, h('h1', null, g.winner === 'wolf' ? 'The werewolves win' : 'The village wins')),
    g.me && h('p', { class: 'caption' }, won ? 'Your side won.' : 'Your side lost.'),
    h('ul', { class: 'reveal' }, g.players.map((p) => h('li', { class: `${ROLES[p.role].team} ${p.alive ? '' : 'dead'}` },
      h('span', { class: 'num' }, p.seat), h('span', { svg: icon(p.role) }), h('span', { class: 'who' }, p.name), h('span', null, ROLES[p.role].name)))),
    h('details', { class: 'result', open: true }, h('summary', null, 'What happened'),
      h('ol', { class: 'plain' }, g.history.map((x) => h('li', null, h('b', null, `${x.night ? 'Night' : 'Day'} ${x.day} `), x.text)))),
    state.isHost ? h('div', { class: 'bar' }, button('Back to the room', () => send({ t: 'lobby' }), 'primary'))
      : h('p', { class: 'wait' }, 'The host can take everyone back to the room for another game.'),
  ];
}

addEventListener('pointerdown', () => { if (state?.game) stayAwake(); });
render();
connect();
