import { ROLES, isWolf } from './werewolf.js';
import { GAMES, findBoard } from './games.js';
import { avalonView } from './avalon-view.js';
import { icon } from './icons.js';
import { LANGS, write, writeAll, roleName, roleText, boardName } from './i18n.js';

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

// ---- language: each phone has its own ----
let lang = store.get('lang');
if (!LANGS[lang]) lang = (navigator.languages?.[0] || navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';
const t = (template, params) => write(lang, [template, params]);
const comma = () => (lang === 'zh' ? '、' : ', ');
function langButton() {
  const other = lang === 'zh' ? 'en' : 'zh';
  return button(LANGS[other], () => { store.set('lang', other); lang = other; window.speechSynthesis?.cancel(); render(); }, 'quiet lang', { lang: other === 'zh' ? 'zh-CN' : 'en' });
}
const button = (label, onclick, cls = '', extra = {}) => h('button', { type: 'button', class: cls, onclick, ...extra }, label);

// ---- connection ----
let ws, state = null, joined = null, retry = 0, failed = null, creating = null, receivedAt = 0, version = null;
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
    send(creating ? { t: 'create', kind: creating } : { t: 'join', code, token: store.get(`room-${code}`) });
  };
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.t === 'joined') {
      if (version && msg.version !== version) return location.reload();
      version = msg.version;
      joined = msg;
      failed = null;
      store.set(`room-${msg.code}`, msg.token);
      if (creating) { creating = null; history.pushState(null, '', `/r/${msg.code}`); }
      const name = store.get('name');
      if (name) send({ t: 'name', name });
    } else if (msg.t === 'state') {
      state = msg;
      receivedAt = Date.now();
      render();
    } else if (msg.t === 'say') {
      if (voiceOn()) speak(writeAll(lang, msg.lines));
    } else if (msg.t === 'error') {
      failed = msg.error;
      creating = null;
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
let primed = false; // phones only allow speech after a tap
function prime() {
  if (primed || !voiceOn() || !('speechSynthesis' in window)) return;
  primed = true;
  speechSynthesis.speak(new SpeechSynthesisUtterance(' '));
}
function findVoice() {
  const wanted = lang === 'zh' ? /^(zh$|zh-cn|zh-hans|cmn)/ : /^en/;
  const fits = (window.speechSynthesis?.getVoices() || []).filter((v) => wanted.test(v.lang.replace('_', '-').toLowerCase()));
  return fits.find((v) => v.default) || fits[0] || null;
}
// Some phones list their voices late, so only an actual list without a match counts.
const lacksVoice = () => (window.speechSynthesis?.getVoices().length ?? 0) > 0 && !findVoice();
window.speechSynthesis?.addEventListener?.('voiceschanged', () => { if (state && !state.game) render(); });
function speak(text) {
  if (!('speechSynthesis' in window)) { voiceProblem = true; return; }
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang === 'zh' ? 'zh-CN' : 'en-US';
  u.voice = findVoice();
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
  // Computer players are named here, so each phone sees them in its own language.
  state?.seats.forEach((p, i) => {
    if (!p?.bot) return;
    p.name = t('Computer {n}', { n: i + 1 });
    if (state.game) state.game.players[i].name = p.name;
  });
  const step = state?.game ? state.game.step : 'lobby';
  // Someone choosing a daytime power keeps their place when the next speaker starts.
  const power = ['selfDestruct', 'duel'].includes(ui.power) && state?.game?.me?.powers?.[ui.power];
  if (ui.step !== step) ui = power ? { ...ui, step } : { step, pick: null, card: false, power: false };
  const night = state?.game?.phase === 'night';
  document.body.className = night ? 'night' : '';
  document.querySelector('meta[name=theme-color]').content = night ? '#0b0f14' : '#e9e4d4';
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.title = t(state ? GAMES[state.kind].name : 'Game Hall');
  net.textContent = t('Reconnecting…');
  // Keep the name being typed when someone else's action redraws the page.
  const typing = document.activeElement?.id === 'name' ? document.activeElement.value : null;
  const scroll = scrollY;
  app.replaceChildren(...[failed || !roomCode() ? home() : !state ? h('p', { class: 'center' }, t('Opening the room…'))
    : !state.name || editingName ? nameForm() : state.game ? (state.kind === 'avalon' ? avalon() : game()) : lobby()].flat(9).filter(Boolean));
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
  return h('section', { class: 'home' }, langButton(),
    h('h1', null, t('Game Hall')),
    h('p', null, t('For friends in one room. Everyone plays on their own phone, and the game is the judge.')),
    failed === 'missing' && h('p', { class: 'alert' }, t('That room is not open any more. Check the code, or create a new room.')),
    failed === 'full' && h('p', { class: 'alert' }, t('That room is full.')),
    failed === 'busy' && h('p', { class: 'alert' }, t('Too many rooms are open right now. Try again later.')),
    h('h2', null, t('Create a room')),
    h('div', { class: 'games' }, Object.entries(GAMES).map(([kind, g]) => button(
      [h('span', { class: 'moon', svg: icon(g.ICON) }), h('span', null, h('b', null, t(g.name)), h('small', null, t(g.about)))],
      () => { if (creating) return; failed = null; creating = kind; history.replaceState(null, '', '/'); connect(); }, 'game'))),
    h('h2', null, t('Join a room')),
    h('form', { class: 'row', onsubmit: open },
      h('input', { name: 'code', maxlength: 4, placeholder: t('Room code'), 'aria-label': t('Room code'), autocapitalize: 'characters', autocomplete: 'off' }),
      h('button', { type: 'submit' }, t('Join'))));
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
  langButton(),
  h('h1', null, t('Room {code}', { code: state.code })),
  h('label', { for: 'name' }, t('What should the table call you?')),
  h('input', { id: 'name', name: 'name', maxlength: 14, autocomplete: 'nickname', value: state.name || store.get('name') || '' }),
  h('button', { type: 'submit', class: 'primary' }, t('Continue')));
}

// ---- lobby ----
function shareLink() {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const base = local && joined?.lan ? `http://${joined.lan}:${joined.port}` : location.origin;
  return `${base}/r/${state.code}`;
}

async function share() {
  const url = shareLink();
  if (navigator.share) { try { await navigator.share({ title: t(GAMES[state.kind].name), text: t('Join room {code}', { code: state.code }), url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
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
  return h('div', { class: 'qr', role: 'img', 'aria-label': t('QR code for the room link'), svg: q.createSvgTag({ scalable: true, margin: 2 }) });
}

function lobby() {
  const s = state;
  const filled = s.seats.filter(Boolean).length;
  const b = findBoard(s.kind, s.board);
  return [
    h('header', { class: 'top' }, h('h1', null, t('Room {code}', { code: s.code })), langButton(),
      button(s.name, () => { editingName = true; render(); }, 'quiet', { 'aria-label': t('Change your name, {name}', { name: s.name }) })),
    h('section', { class: 'invite' }, qr(shareLink()),
      h('div', null, h('p', null, t('Friends scan this, or open the link:')), h('p', { class: 'link' }, shareLink()),
        button(copied ? t('Link copied') : t('Share link'), share))),
    h('h2', null, s.seat ? t('You are number {n}', { n: s.seat }) : t('Choose your number')),
    h('p', { class: 'sub' }, t('{n} of {total} seated.', { n: filled, total: s.size }), ' ', s.standing.length ? t('Still standing: {names}.', { names: s.standing.join(comma()) }) : ''),
    h('div', { class: 'seats' }, s.seats.map((p, i) => {
      const seat = i + 1;
      const mine = s.seat === seat;
      return h('div', { class: 'cell' },
        button([h('span', { class: 'num' }, seat), h('span', { class: 'who' }, p ? p.name : t('Free')), p && !p.online && h('small', null, t('offline'))],
          () => (mine ? send({ t: 'stand' }) : send({ t: 'sit', seat })),
          `seat ${mine ? 'mine' : p ? 'taken' : 'free'}`, { disabled: p && !p.bot && !mine, 'aria-label': t('Number {n}, {name}', { n: seat, name: p ? p.name : t('Free') }) }),
        s.isHost && p && !mine && button('×', () => send({ t: 'unseat', seat }), 'x', { 'aria-label': t('Free number {n}', { n: seat }) }));
    })),
    s.isHost && (s.practice || filled < s.size) && [
      button(s.practice ? t('Remove computer players') : t('Practice with computer players'), () => send({ t: 'bots', on: !s.practice })),
      !s.practice && h('p', { class: 'sub' }, t('Computer players take the empty seats, so you can try the game alone or with a few friends.'))],
    s.practice && s.seat && wishRow(b),
    h('h2', null, t('{game}, {n} players: {board}', { game: t(GAMES[s.kind].name), n: s.size, board: boardName(lang, b) })),
    roleRow(b),
    h('p', { class: 'sub' }, rulesLine(s)),
    s.isHost ? hostSetup() : h('p', { class: 'wait' }, filled === s.size ? t('Everyone is seated. Waiting for the host to start.') : t('The host starts the game when every number is taken.')),
  ];
}

function wishRow(b) {
  const { ROLES } = GAMES[state.kind];
  const options = [[null, t('Random')], ...Object.keys(b.roles).map((r) => [r, roleName(lang, r, ROLES[r])])];
  const wish = b.roles[state.wish] ? state.wish : null;
  return h('fieldset', null, h('legend', null, t('Your role in this practice game')),
    h('div', { class: 'choices' }, options.map(([r, text]) => button(text, () => send({ t: 'wish', role: r }), r === wish ? 'on' : '', { 'aria-pressed': String(r === wish) }))));
}

const SELF_SAVE = { first: 'The witch can save herself on the first night only.', never: 'The witch can never save herself.', always: 'The witch can save herself on any night.' };
const BADGE_LOSS = { double: 'Two self-destructs during the election destroy the badge.', single: 'One self-destruct during the election destroys the badge.' };
const werewolfRules = (o) => [[o.sheriff ? 'With sheriff.' : 'No sheriff.'], ...(o.sheriff ? [[BADGE_LOSS[o.badgeLoss ?? 'single']]] : []), [SELF_SAVE[o.selfSave]], ['Up to {n} seconds for each night action.', { n: o.nightSeconds }]];
const rulesLine = (s) => writeAll(lang, s.kind === 'avalon' ? avalon.rules(s) : werewolfRules(s.settings));
const roleRow = (b) => h('ul', { class: 'roles' }, Object.entries(b.roles).map(([r, n]) => {
  const role = GAMES[state.kind].ROLES[r];
  return h('li', { class: role.team }, h('span', { svg: icon(r) }), h('span', null, `${roleName(lang, r, role)}${n > 1 ? ` × ${n}` : ''}`));
}));

function hostSetup() {
  const s = state;
  const o = s.settings;
  const { SIZES, BOARDS, allowed } = GAMES[s.kind];
  const setup = (patch) => send({ t: 'setup', ...patch });
  const choice = (label, options, value, key) => h('fieldset', null, h('legend', null, label),
    h('div', { class: 'choices' }, options.map(([v, text]) => button(text, () => setup({ [key]: v }), v === value ? 'on' : '', { 'aria-pressed': String(v === value) }))));
  const missing = s.seats.filter((x) => !x).length;
  return [
    h('section', { class: 'setup' },
      choice(t('Game'), Object.entries(GAMES).map(([k, g]) => [k, t(g.name)]), s.kind, 'kind'),
      choice(t('Players'), SIZES.map((n) => [n, n]), s.size, 'size'),
      choice(t('Roles'), BOARDS[s.size].map((b) => [b.id, boardName(lang, b)]), s.board, 'board'),
      s.kind === 'avalon' && allowed(s.size).lady.length > 1 && choice(t('Lady of the Lake'), [[true, t('Yes')], [false, t('No')]], o.lady, 'lady'),
      s.kind === 'werewolf' && h('details', { open: setupOpen, ontoggle: (e) => { setupOpen = e.target.open; } }, h('summary', null, t('More rules')),
        choice(t('Sheriff'), [[true, t('Yes')], [false, t('No')]], o.sheriff, 'sheriff'),
        o.sheriff && choice(t('Self-destructs that destroy the badge'), [['double', t('Two')], ['single', t('One')]], o.badgeLoss ?? 'single', 'badgeLoss'),
        choice(t('Witch can save herself'), [['first', t('First night')], ['always', t('Any night')], ['never', t('Never')]], o.selfSave, 'selfSave'),
        choice(t('Seconds for each night action'), [30, 45, 60, 90].map((n) => [n, n]), o.nightSeconds, 'nightSeconds')),
      voiceRow()),
    h('div', { class: 'bar' }, button(missing ? t('{n} more to sit down', { n: missing }) : t('Deal the cards'), () => {
      stayAwake();
      prime();
      send({ t: 'start' });
    }, 'primary', { disabled: missing > 0 })),
  ];
}

function voiceRow() {
  return h('div', { class: 'voice' },
    h('p', null, voiceProblem || !('speechSynthesis' in window) ? t('This browser cannot speak. Open the room in Safari or Chrome on the phone that will be the judge.')
      : voiceOn() && lacksVoice() ? t('This phone may have no English voice. Tap Test voice to check, or add one in the phone\'s text-to-speech settings.')
      : voiceOn() ? t('This phone speaks for the judge. Turn the volume up so the whole room can hear.') : t('The judge is silent on this phone.')),
    h('div', { class: 'row' },
      button(voiceOn() ? t('Turn voice off') : t('Turn voice on'), () => { const on = !voiceOn(); store.set('voice', on ? 'on' : 'off'); if (on) speak(t('The judge will speak from this phone.')); else window.speechSynthesis?.cancel(); render(); }),
      voiceOn() && button(t('Test voice'), () => { speak(t('Night falls. Everyone, close your eyes.')); render(); })));
}

// ---- game ----
const TITLES = { deal: 'Role cards', dawn: 'Daybreak', signup: 'Sheriff election', direction: 'Speeches', talk: 'Speeches', vote: 'Vote', resolve: 'Before we go on', dusk: 'Day is over' };

function game() {
  const g = state.game;
  if (g.phase === 'over') return over();
  const me = g.me;
  const night = g.phase === 'night';
  if (night) {
    return [h('header', { class: 'top' }, h('h1', null, t('Night {n}', { n: g.day })), me && h('span', { class: 'tag' }, t('You are {n}', { n: me.seat }))),
      state.practice && h('p', { class: 'caption' }, writeAll(lang, g.caption)),
      g.prompt ? promptPanel(g.prompt) : h('section', { class: 'sleep' }, h('div', { class: 'moon' }),
        h('p', null, !me ? t('The table is asleep.') : me.alive ? t('Keep your eyes closed until your role is called.') : t('You are out of the game. Please stay silent.')))];
  }
  const title = g.phase === 'talk' && g.players.some((p) => p.candidate) ? t('Sheriff election') : t(TITLES[g.phase]);
  return [
    h('header', { class: 'top' }, h('h1', null, g.day ? t('Day {n}: {title}', { n: g.day, title }) : title), me && h('span', { class: 'tag' }, t('You are {n}', { n: me.seat }))),
    h('p', { class: 'caption', 'aria-live': 'polite' }, writeAll(lang, g.caption)),
    g.progress && h('p', { class: 'sub' }, t('{n} of {total} done', { n: g.progress.done, total: g.progress.total })),
    g.prompt && promptPanel(g.prompt),
    me && myCard(me),
    table(),
    g.lastVote && voteResult(g.lastVote),
    footer(),
  ];
}

// What every game shows below its table: language, judge settings, and the host's button.
function footer() {
  const g = state.game;
  const next = () => { stayAwake(); send({ t: 'next', step: g.step }); };
  return [
    langButton(),
    voiceOn() || state.isHost ? h('details', { class: 'setup' }, h('summary', null, t('Judge settings')), voiceRow(),
      state.isHost && button(t('End this game'), () => { if (ui.power === 'end') send({ t: 'lobby' }); else set({ power: 'end' }); }, 'danger')) : null,
    ui.power === 'end' && confirmBox(t('End the game and return everyone to the lobby?'), () => send({ t: 'lobby' })),
    state.isHost && g.next && h('div', { class: 'bar' }, ui.power === 'next' ? confirmBox(write(lang, g.nextWarning), next) : button(write(lang, g.next), g.nextWarning ? () => set({ power: 'next' }) : next, g.nextWarning ? '' : 'primary')),
  ];
}

const confirmBox = (text, yes) => h('div', { class: 'confirm', role: 'alertdialog', 'aria-label': text }, h('p', null, text),
  h('div', { class: 'row' }, button(t('Cancel'), () => set({ power: false })), button(t('Yes'), yes, 'danger')));

function table() {
  const g = state.game;
  return h('div', { class: 'seats table' }, g.players.map((p) => h('div', { class: 'cell' },
    h('div', { class: `seat still ${p.alive ? '' : 'dead'} ${p.speaking ? 'speaking' : ''} ${state.seat === p.seat ? 'mine' : ''}` },
      h('span', { class: 'num' }, p.seat), h('span', { class: 'who' }, p.name),
      h('small', null, [!p.alive && t('out'), p.sheriff && t('sheriff'), p.candidate && t('running'), p.voted && t('voted'),
        p.role && p.seat !== state.seat && roleName(lang, p.role, ROLES[p.role]), p.alive && !state.seats[p.seat - 1]?.online && t('offline')].filter(Boolean).join(comma()))))));
}

function cardFace(role) {
  const r = GAMES[state.kind].ROLES[role];
  return h('div', { class: `card ${r.team}` }, h('div', { class: 'art', svg: icon(role) }), h('h2', null, roleName(lang, role, r)), h('p', null, roleText(lang, role, r)));
}

function myCard(me) {
  const g = state.game;
  // Everyone sees the same words, so the button gives nothing away.
  if (!ui.card) return button(['signup', 'direction', 'talk'].includes(g.phase) ? t('Look at my card or use a power') : t('Look at my card'), () => set({ card: true }), 'cardback');
  const mates = g.players.filter((p) => p.mate);
  const power = me.powers.selfDestruct ? 'selfDestruct' : me.powers.duel ? 'duel' : null;
  return h('section', { class: 'mine-panel' }, cardFace(me.role),
    mates.length > 0 && h('p', null, t('Your fellow wolves: {names}.', { names: mates.map((p) => `${p.seat} ${p.name}`).join(comma()) })),
    me.checks?.length > 0 && h('ul', { class: 'plain' }, me.checks.map((c) => h('li', null, t(c.wolf ? 'Night {n}: number {t} is a werewolf.' : 'Night {n}: number {t} is good.', { n: c.night, t: c.seat })))),
    me.potions && h('p', null, t(me.potions.antidote ? 'Antidote ready.' : 'Antidote used.'), ' ', t(me.potions.poison ? 'Poison ready.' : 'Poison used.')),
    power && !ui.power && button(power === 'duel' ? t('Duel a player') : t('Self-destruct'), () => set({ power, pick: null }), 'danger'),
    power && ui.power === power && powerPanel(power, me),
    button(t('Hide my card'), () => set({ card: false, power: false })));
}

function powerPanel(power, me) {
  const needs = power === 'duel' || me.role === 'whiteWolfKing';
  const targets = state.game.players.filter((p) => p.alive && p.seat !== me.seat).map((p) => p.seat);
  return h('div', { class: 'confirm' },
    h('p', null, power === 'duel' ? t('Choose who to duel. This reveals you to everyone.')
      : needs ? t('Choose who to take with you. This reveals you and ends the day.') : t('This reveals you as a werewolf, removes you, and ends the day.')),
    needs && picker(targets),
    h('div', { class: 'row' }, button(t('Cancel'), () => set({ power: false, pick: null })),
      button(power === 'duel' ? t('Duel') : t('Self-destruct'), () => act(power, needs ? ui.pick : undefined), 'danger', { disabled: needs && !ui.pick })));
}

// By day a neighbour may glance over, so fellow wolves are only marked at night.
// A grid of numbers to choose from. notes adds a line under a seat, such as another wolf's pick.
function picker(targets, onpick = (seat) => set({ pick: seat }), selected = ui.pick, notes = {}) {
  return h('div', { class: 'seats pick' }, state.game.players.filter((p) => targets.includes(p.seat)).map((p) => h('div', { class: 'cell' },
    button([h('span', { class: 'num' }, p.seat), h('span', { class: 'who' }, p.seat === state.seat ? t('{name} (you)', { name: p.name }) : p.name),
      h('small', null, notes[p.seat] || (p.mate && state.game.phase === 'night' ? t('wolf') : ''))],
    () => onpick(p.seat), `seat ${selected === p.seat ? 'on' : ''}`, { 'aria-pressed': String(selected === p.seat) }))));
}

const promptBox = (p, title, ...kids) => h('section', { class: 'prompt' }, h('h2', null, title), kids,
  p.left !== undefined && h('div', { class: 'timer' }, h('i', { style: `animation-duration:${p.total}ms;animation-delay:${p.left - p.total - (Date.now() - receivedAt)}ms` })));

function promptPanel(p) {
  const panel = (title, ...kids) => promptBox(p, title, ...kids);
  const confirm = (label, type) => button(label, () => act(type, ui.pick), 'primary', { disabled: !ui.pick });

  switch (p.kind) {
    case 'ready':
      return panel(t('Your role is ready'), h('p', null, t('Make sure nobody can see your screen.')),
        ui.card ? button(t('I know my role'), () => act('ready'), 'primary') : null);
    case 'guard':
      return panel(t('Who do you protect tonight?'), p.last && h('p', null, t('Not number {n}, whom you protected last night.', { n: p.last })), picker(p.targets),
        h('div', { class: 'row' }, button(t('Protect nobody'), () => act('guard', 0)), confirm(t('Protect'), 'guard')));
    case 'wolves': {
      const mine = p.picks[state.seat];
      const notes = {};
      const by = (target) => Object.keys(p.picks).filter((s) => p.picks[s] === target).join(comma());
      for (const target of Object.values(p.picks)) if (target) notes[target] = t('chosen by {names}', { names: by(target) });
      const none = by(0);
      return panel(t('Choose one target together'), h('p', null, t('Every wolf must choose the same number. Point, do not speak.')),
        picker(p.targets, (s) => act('wolfPick', s), mine, notes),
        none.length > 0 && h('p', null, t('Attack nobody: chosen by {names}.', { names: none })),
        h('div', { class: 'row' }, button(t('Attack nobody'), () => act('wolfPick', 0), mine === 0 ? 'on' : ''),
          button(p.agreed ? (mine ? t('Attack {n}', { n: mine }) : t('Attack nobody, confirm')) : t('Not agreed yet'), () => act('wolfConfirm'), 'primary', { disabled: !p.agreed })));
    }
    case 'witch':
      return panel(t('Witch'), h('p', null, !p.knows ? t('Your antidote is used, so you are not told who was attacked.')
        : p.victim === state.seat ? t('The werewolves attacked you.')
        : p.victim ? t('The werewolves attacked number {n}, {name}.', { n: p.victim, name: state.game.players[p.victim - 1].name }) : t('Nobody was attacked tonight.')),
      p.canSave && button(p.victim === state.seat ? t('Use the antidote on yourself') : t('Save number {n}', { n: p.victim }), () => act('save'), 'save'),
      p.knows && p.victim === state.seat && !p.canSave && h('p', null, t('You cannot save yourself tonight.')),
      p.canPoison && (ui.power === 'poison' ? [h('p', null, t('Who do you poison?')), picker(p.targets), confirm(t('Poison'), 'poison')]
        : button(t('Use the poison'), () => set({ power: 'poison' }), 'danger')),
      button(t('Do nothing tonight'), () => act('witchPass')));
    case 'seer':
      if (p.result) return panel(t(p.result.wolf ? 'Number {n} is a werewolf' : 'Number {n} is good', { n: p.result.seat }),
        h('div', { class: `verdict ${p.result.wolf ? 'wolf' : 'good'}`, svg: icon(p.result.wolf ? 'werewolf' : 'villager') }),
        button(t('Close my eyes'), () => act('checkSeen'), 'primary'));
      return panel(t('Who do you check tonight?'), picker(p.targets), confirm(t('Check'), 'check'));
    case 'run':
      return panel(t('Run for sheriff?'), h('p', null, t('The sheriff\'s vote counts as 1.5, and they choose the speaking order. Candidates cannot vote in the election.')),
        h('div', { class: 'row' }, button(t('Do not run'), () => act('run', 0)), button(t('Run'), () => act('run', 1), 'primary')));
    case 'direction':
      return panel(t('Who speaks first?'), h('p', null, t('You speak last.')),
        h('div', { class: 'row' }, button(t('Lower numbers'), () => act('direction', 0)), button(t('Higher numbers'), () => act('direction', 1))));
    case 'speak':
      return panel(t('Your turn to speak'), button(t('I have finished'), () => act('doneSpeaking'), 'primary'), p.withdraw && button(t('Withdraw from the election'), () => act('withdraw')));
    case 'withdraw': return panel(t('You are running for sheriff'), button(t('Withdraw from the election'), () => act('withdraw')));
    case 'vote':
      return panel(p.mode === 'sheriff' ? t('Who should be sheriff?') : t('Who do you vote out?'), picker(p.targets),
        h('div', { class: 'row' }, button(t('Abstain'), () => act('vote', 0)), confirm(ui.pick ? t('Vote for {n}', { n: ui.pick }) : t('Vote'), 'vote')));
    case 'final':
      // Everyone who dies gets this step, so it does not give away the hunter.
      return panel(t('You are out of the game'), h('p', null, p.canShoot ? t('You may take one player with you.') : p.skilled ? t('You were poisoned, so you cannot shoot.') : t('You have no final action. Tap continue so the game can go on.')),
        p.canShoot && picker(p.targets), p.canShoot && confirm(t('Shoot'), 'final'),
        button(p.canShoot ? t('Do not shoot') : t('Continue'), () => act('final', 0), p.canShoot ? '' : 'primary'));
    case 'badge':
      return panel(t('Who gets the badge?'), picker(p.targets), h('div', { class: 'row' }, button(t('Tear it up'), () => act('badge', 0)), confirm(t('Pass the badge'), 'badge')));
  }
}

function voteResult(v) {
  const rows = Object.entries(v.tally).sort((a, b) => b[1] - a[1]);
  const from = (target) => v.votes.filter((x) => x.target === target).map((x) => x.seat).join(comma());
  return h('section', { class: 'result' }, h('h2', null, v.mode === 'sheriff' ? t('Sheriff vote') : t('Last vote')),
    h('ul', { class: 'plain' }, rows.map(([n, c]) => h('li', null, h('b', null, t('Number {n}: {c}', { n, c })), ' ', t('from {names}', { names: from(Number(n)) }))),
      from(0) && h('li', null, t('Abstained: {names}', { names: from(0) }))));
}

function over() {
  const g = state.game;
  const won = g.me && (isWolf(g.me.role) ? 'wolf' : 'good') === g.winner;
  return [
    h('header', { class: 'top' }, h('h1', null, t(g.winner === 'wolf' ? 'The werewolves win.' : 'The village wins.'))),
    g.me && h('p', { class: 'caption' }, won ? t('Your side won.') : t('Your side lost.')),
    h('ul', { class: 'reveal' }, g.players.map((p) => h('li', { class: `${ROLES[p.role].team} ${p.alive ? '' : 'dead'}` },
      h('span', { class: 'num' }, p.seat), h('span', { svg: icon(p.role) }), h('span', { class: 'who' }, p.name), h('span', null, roleName(lang, p.role, ROLES[p.role]))))),
    h('details', { class: 'result', open: true }, h('summary', null, t('What happened')),
      h('ol', { class: 'plain' }, g.history.map((x) => h('li', null, h('b', null, t(x.night ? 'Night {n} ' : 'Day {n} ', { n: x.day })), writeAll(lang, x.text))))),
    backToRoom(),
  ];
}
const backToRoom = () => (state.isHost ? h('div', { class: 'bar' }, button(t('Back to the room'), () => send({ t: 'lobby' }), 'primary'))
  : h('p', { class: 'wait' }, t('The host can take everyone back to the room for another game.')));

const avalon = avalonView({ h, button, t, act, set, promptBox, cardFace, footer, backToRoom,
  comma, state: () => state, ui: () => ui, lang: () => lang });

addEventListener('pointerdown', () => { if (state?.game) { stayAwake(); prime(); } });
render();
connect();
