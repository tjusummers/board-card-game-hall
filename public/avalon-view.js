// The Avalon screens. app.js owns the page, the lobby and the connection, and passes its helpers in.
import { ROLES, isEvil } from './avalon.js';
import { icon } from './icons.js';
import { writeAll, roleName } from './i18n.js';

const TITLES = { deal: 'Role cards', team: 'Choose the team', vote: 'Team vote', quest: 'On the quest', lady: 'Lady of the Lake', assassin: 'Find Merlin' };

export function avalonView({ h, button, t, act, set, promptBox, cardFace, footer, backToRoom, comma, state, ui, lang }) {
  const game = () => state().game;
  const name = (seat) => `${seat} ${game().players[seat - 1].name}`;
  const names = (seats) => seats.map(name).join(comma());
  const numbers = (seats) => seats.join(comma());

  function screen() {
    const g = game();
    if (g.phase === 'over') return over();
    const { me } = g;
    const you = me && h('span', { class: 'tag' }, t('You are {n}', { n: me.seat }));
    if (g.phase === 'night') {
      return [h('header', { class: 'top' }, h('h1', null, t('Night')), you),
        state().practice && h('p', { class: 'caption' }, writeAll(lang(), g.caption)),
        g.prompt ? promptBox(g.prompt, roleName(lang(), me.role, ROLES[me.role]), h('p', null, seen(me.role, g.prompt.seats)), seats(g.prompt.seats))
          : h('section', { class: 'sleep' }, h('div', { class: 'moon' }),
            h('p', null, me ? t('Keep your eyes closed until your role is called.') : t('The table is asleep.')))];
    }
    const title = t(TITLES[g.phase]);
    return [
      h('header', { class: 'top' }, h('h1', null, ['team', 'vote', 'quest'].includes(g.phase) ? t('Quest {n}: {title}', { n: g.quest, title }) : title), you),
      h('p', { class: 'caption', 'aria-live': 'polite' }, writeAll(lang(), g.caption)),
      g.phase !== 'deal' && track(),
      g.progress && h('p', { class: 'sub' }, t('{n} of {total} done', { n: g.progress.done, total: g.progress.total })),
      g.prompt && prompt(g.prompt),
      me && myCard(me),
      table(),
      voteList(),
      footer(),
    ];
  }

  // The five quests: how many go, how each one ended, and how many votes are left for this one.
  function track() {
    const g = game();
    return h('section', { class: 'track' },
      h('ol', null, g.plan.map((q, i) => {
        const done = g.quests[i];
        const now = !done && i === g.quests.length && g.phase !== 'over';
        const result = done ? t(done.ok ? 'success' : 'failed') : t(q.fails === 2 ? '2 fails' : 'players');
        return h('li', { class: done ? (done.ok ? 'ok' : 'bad') : now ? 'now' : '', 'aria-label': t('Quest {n}: {title}', { n: i + 1, title: `${q.team} ${result}` }) },
          h('b', null, q.team), h('small', null, result));
      })),
      ['team', 'vote'].includes(g.phase) && h('p', { class: 'sub' }, t('Team vote {n} of 5. Evil wins if all five are rejected.', { n: g.attempt })));
  }

  function table() {
    const g = game();
    return h('div', { class: 'seats table' }, g.players.map((p) => h('div', { class: 'cell' },
      h('div', { class: `seat still ${p.team ? 'chosen' : ''} ${p.evil ? 'evil' : ''} ${state().seat === p.seat ? 'mine' : ''}` },
        h('span', { class: 'num' }, p.seat), h('span', { class: 'who' }, p.name),
        h('small', null, [p.leader && t('leader'), p.team && t('on the team'), p.lady && t('Lady'), p.acted && t('done'), p.evil && t('evil'),
          !state().seats[p.seat - 1]?.online && t('offline')].filter(Boolean).join(comma()))))));
  }

  // Seats to look at, or to choose from when onpick is given.
  function seats(list, onpick, chosen = []) {
    return h('div', { class: 'seats pick' }, list.map((s) => {
      const label = game().players[s - 1].name;
      const inside = [h('span', { class: 'num' }, s), h('span', { class: 'who' }, s === state().seat ? t('{name} (you)', { name: label }) : label)];
      return h('div', { class: 'cell' }, onpick
        ? button(inside, () => onpick(s), `seat still ${chosen.includes(s) ? 'on' : ''}`, { 'aria-pressed': String(chosen.includes(s)) })
        : h('div', { class: 'seat still' }, inside));
    }));
  }

  function seen(role, list) {
    if (role === 'percival') return t(list.length > 1 ? 'One is Merlin and the other is Morgana.' : 'This is Merlin.');
    if (role === 'merlin') return t('These players are evil.');
    return t('These are your evil allies.');
  }

  function myCard(me) {
    if (!ui().card) return button(t('Look at my card'), () => set({ card: true }), 'cardback');
    return h('section', { class: 'mine-panel' }, cardFace(me.role),
      me.sees && h('p', null, `${seen(me.role, me.sees)} ${names(me.sees)}`),
      me.checks.length > 0 && h('ul', { class: 'plain' }, me.checks.map((c) => h('li', null, t(c.evil ? 'Lady of the Lake: number {n} is evil.' : 'Lady of the Lake: number {n} is good.', { n: c.seat })))),
      button(t('Hide my card'), () => set({ card: false })));
  }

  function prompt(p) {
    const g = game();
    const panel = (title, ...kids) => promptBox(p, title, ...kids);
    const pickOne = (label, type) => [seats(p.targets, (s) => set({ pick: s }), [ui().pick]),
      button(ui().pick ? label(ui().pick) : t('Choose a player'), () => act(type, ui().pick), 'primary', { disabled: !ui().pick })];
    switch (p.kind) {
      case 'ready':
        return panel(t('Your role is ready'), h('p', null, t('Make sure nobody can see your screen.')),
          ui().card ? button(t('I know my role'), () => act('ready'), 'primary') : null);
      case 'team':
        return panel(t('You are the leader'), h('p', null, t('Choose {k} players. You may choose yourself. Everyone sees your choice as you make it.', { k: p.size })),
          seats(g.players.map((x) => x.seat), (s) => act('teamPick', s), p.picks),
          button(p.picks.length === p.size ? t('Put this team to the vote') : t('{n} more to choose', { n: p.size - p.picks.length }), () => act('propose'), 'primary', { disabled: p.picks.length !== p.size }));
      case 'vote':
        return panel(t('Do you approve this team?'), h('p', null, names(p.team)),
          h('div', { class: 'row' }, button(t('Reject'), () => act('vote', 0)), button(t('Approve'), () => act('vote', 1))));
      case 'quest': {
        // Every player on the quest sees the same two cards and confirms, so a neighbour learns nothing from the screen.
        const { pick } = ui();
        const barred = pick === 'fail' && !p.canFail;
        const card = (id, label) => button(label, () => set({ pick: id }), `play ${pick === id ? 'on' : ''}`, { 'aria-pressed': String(pick === id) });
        return panel(t('Play your quest card'), h('p', null, t('Keep your screen hidden. Only the number of fail cards is announced.')),
          h('div', { class: 'row' }, card('success', t('Success')), card('fail', t('Fail'))),
          barred && h('p', null, t('You are good, so you can only play Success.')),
          button(t('Play this card'), () => act('quest', pick === 'fail' ? 0 : 1), 'primary', { disabled: !pick || barred }));
      }
      case 'lady':
        if (p.result) {
          return panel(t(p.result.evil ? 'Number {n} is evil' : 'Number {n} is good', { n: p.result.seat }),
            h('p', null, t('You may say what you saw, or lie about it. Do not show your screen.')),
            button(t('Continue'), () => act('checkSeen'), 'primary'));
        }
        return panel(t('Whose side do you want to know?'), h('p', null, t('Only you will see it. That player holds the Lady of the Lake next.')), pickOne((n) => t('Check number {n}', { n }), 'check'));
      case 'stab':
        return panel(t('Who is Merlin?'), h('p', null, t('Talk with the other evil players first. You have one guess.')), pickOne((n) => t('Number {n} is Merlin', { n }), 'stab'));
    }
    return null;
  }

  function voteList() {
    const g = game();
    if (!g.votes.length) return null;
    const row = (v) => h('li', null,
      h('b', null, t('Quest {q}, vote {n}: {result}', { q: v.quest, n: v.attempt, result: t(v.ok ? 'approved' : 'rejected') })),
      h('div', null, t('Leader {n}, team {names}', { n: v.leader, names: numbers(v.team) })),
      h('div', null, t('Approve: {names}', { names: numbers(v.yes) || t('nobody') })),
      h('div', null, t('Reject: {names}', { names: numbers(v.no) || t('nobody') })));
    const [last, ...older] = [...g.votes].reverse();
    return h('section', { class: 'result' }, h('h2', null, t('Last vote')), h('ul', { class: 'plain votes' }, row(last)),
      older.length > 0 && h('details', { open: ui().votes, ontoggle: (e) => { ui().votes = e.target.open; } }, h('summary', null, t('Earlier votes')), h('ul', { class: 'plain votes' }, older.map(row))));
  }

  function over() {
    const g = game();
    const won = g.me && (isEvil(g.me.role) ? 'evil' : 'good') === g.winner;
    return [
      h('header', { class: 'top' }, h('h1', null, t(g.winner === 'evil' ? 'Evil wins.' : 'Good wins.'))),
      h('p', { class: 'caption' }, writeAll(lang(), g.caption)),
      g.me && h('p', { class: 'caption' }, won ? t('Your side won.') : t('Your side lost.')),
      track(),
      h('ul', { class: 'reveal' }, g.players.map((p) => h('li', { class: ROLES[p.role].team },
        h('span', { class: 'num' }, p.seat), h('span', { svg: icon(p.role) }), h('span', { class: 'who' }, p.name),
        h('span', null, roleName(lang(), p.role, ROLES[p.role]), p.stabbed && ` (${t('named by the Assassin')})`)))),
      h('details', { class: 'result', open: true }, h('summary', null, t('What happened')),
        h('ol', { class: 'plain votes' }, [...new Set(g.history.map((x) => x.quest))].map((n) => h('li', null, h('b', null, t('Quest {n}', { n })),
          g.history.filter((x) => x.quest === n).map((x) => h('div', null, writeAll(lang(), x.text))))))),
      backToRoom(),
    ];
  }

  return Object.assign(screen, {
    rules: (s) => [s.settings.lady ? ['With the Lady of the Lake.'] : null, s.size >= 7 ? ['The fourth quest needs two fail cards to fail.'] : ['One fail card is enough to fail a quest.']].filter(Boolean),
  });
}
