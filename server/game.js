// One game of Werewolf. The server is the judge: this class holds every secret
// and view() decides what each phone is allowed to know.
import { randomInt } from 'node:crypto';
import { ROLES, isWolf } from '../public/werewolf.js';
import { write } from '../public/i18n.js';

const STEP_LINES = {
  guard: ['Guard, open your eyes. Choose someone to protect.', 'Guard, close your eyes.'],
  wolves: ['Werewolves, open your eyes. Choose your target together.', 'Werewolves, close your eyes.'],
  witch: ['Witch, open your eyes. Will you use a potion?', 'Witch, close your eyes.'],
  seer: ['Seer, open your eyes. Choose someone to check.', 'Seer, close your eyes.'],
};
const RANK = { final: 0, badge: 1, words: 2 };

const DEATHS = {
  wolves: 'Number {n} was killed by the werewolves.',
  poison: 'Number {n} was poisoned.',
  'voted out': 'Number {n} was voted out.',
  shot: 'Number {n} was shot.',
  'self-destruct': 'Number {n} self-destructed.',
  duel: 'Number {n} died in the duel.',
  whiteWolfKing: 'Number {n} was taken by the White Wolf King.',
};

// Long enough for the slower of the two languages, since any phone may be the one speaking.
const speechMs = (line) => 900 + Math.max(write('en', line).length * 75, write('zh', line).length * 230);

export class Game {
  constructor({ board, settings, seats, wishes = [], onChange = () => {}, onSay = () => {}, rand = randomInt,
    timers = { set: setTimeout, clear: clearTimeout, now: Date.now }, speed = 1 }) {
    Object.assign(this, { board, settings, onChange, onSay, rand, timers, speed });
    const deck = Object.entries(board.roles).flatMap(([r, n]) => Array(n).fill(r));
    if (deck.length !== seats.length) throw new Error('Seat count does not match the board');
    for (let i = deck.length - 1; i > 0; i--) {
      const j = rand(0, i + 1);
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    // Practice games let people ask for a role. When two want the same card, the lower seat gets it.
    const given = new Set();
    wishes.forEach((role, seat) => {
      const from = role ? deck.findIndex((r, i) => r === role && !given.has(i)) : -1;
      if (from < 0) return;
      [deck[seat], deck[from]] = [deck[from], deck[seat]];
      given.add(seat);
    });
    this.players = seats.map((s, i) => ({ seat: i + 1, name: s.name, role: deck[i],
      alive: true, canVote: true, revealed: false, ready: false }));
    this.phase = 'deal';
    this.day = 0;
    this.stepId = 1;
    this.caption = [];
    this.fresh = true;
    this.sheriff = null;
    this.badge = settings.sheriff ? 'open' : 'off'; // open, held, lost, off
    this.potions = { antidote: true, poison: true };
    this.lastGuard = null;
    this.checks = [];
    this.duelUsed = false;
    this.pending = [];
    this.queue = [];
    this.then = null;
    this.history = [];
    this.lastVote = null;
    this.say('Everyone, look at your role card in secret.');
  }

  // ---- helpers ----
  p(seat) { return this.players[seat - 1]; }
  get alive() { return this.players.filter((p) => p.alive); }
  aliveSeats() { return this.alive.map((p) => p.seat); }
  // Lines spoken in response to one event are shown together as one caption.
  // Nothing here is a finished sentence: phones write each line in their own language.
  say(template, params) {
    const line = [template, params];
    this.caption = this.fresh ? [line] : [...this.caption, line];
    this.fresh = false;
    this.onSay([line]);
    return speechMs(line);
  }
  log(...lines) { this.history.push({ day: this.day, night: this.phase === 'night', text: lines }); }
  bump() { this.stepId++; }
  // Every timer runs tick(), which works out what is due from the state alone.
  // That is what lets a saved game carry on in a new process.
  after(ms) {
    this.timers.clear(this.timer);
    this.stepMs = ms * this.speed;
    this.deadline = this.timers.now() + this.stepMs;
    this.timer = this.timers.set(() => { this.timer = null; this.fresh = true; this.tick(); this.onChange(); }, ms * this.speed);
  }
  stop() { this.timers.clear(this.timer); this.timer = null; }

  tick() {
    if (this.phase === 'dawn') return this.badge === 'open' ? this.startSignup() : this.announceDeaths();
    if (this.phase !== 'night') return;
    const n = this.night;
    if (n.stage === 'closed') this.openStep(n.i + 1);
    else if (n.stage === 'open' && this.actors(n.steps[n.i]).length) this.timeoutStep();
    else this.closeStep();
  }

  // ---- saving and restoring ----
  save() {
    const { onChange, onSay, rand, timers, timer, speed, ...data } = this;
    return data;
  }
  static restore(data, { onChange, onSay, speed = 1, rand = randomInt,
    timers = { set: setTimeout, clear: clearTimeout, now: Date.now } }) {
    // Games saved before the Chinese version hold the caption as one sentence.
    data.caption = [data.caption].flat();
    return Object.assign(Object.create(Game.prototype), data, { onChange, onSay, speed, rand, timers, timer: null });
  }
  // Repeats the judge's last line and restarts the clock that the old process was running.
  resume() {
    if (this.timer) return;
    this.onSay(this.caption);
    if (['night', 'dawn'].includes(this.phase)) this.after(this.stepMs / this.speed);
  }

  // ---- night ----
  startNight() {
    this.stop();
    this.bump();
    this.day++;
    this.phase = 'night';
    const has = (r) => r in this.board.roles;
    this.night = { steps: [has('guard') && 'guard', 'wolves', 'witch', 'seer'].filter(Boolean),
      i: -1, stage: 'closed', picks: {}, guard: null, kill: null, save: false, poison: null, check: null };
    this.after(this.say('Night falls. Everyone, close your eyes.') + 2500);
  }

  actors(step) {
    return this.alive.filter((p) => step === 'wolves' ? isWolf(p.role) : p.role === step);
  }

  openStep(i) {
    const n = this.night;
    if (i >= n.steps.length) return this.dawn();
    this.bump();
    n.i = i;
    n.stage = 'open';
    const ms = this.say(STEP_LINES[n.steps[i]][0]);
    n.minEnd = this.timers.now() + (ms + 3000) * this.speed;
    // A dead role is still called, for a believable time, so the table learns nothing.
    if (!this.actors(n.steps[i]).length) this.after(ms + this.rand(6000, 15000));
    else this.after(ms + this.settings.nightSeconds * 1000);
  }

  timeoutStep() {
    if (this.night.steps[this.night.i] === 'wolves') this.settleWolves();
    this.closeStep();
  }

  finishStep() {
    this.bump();
    this.night.stage = 'done';
    const left = (this.night.minEnd - this.timers.now()) / this.speed;
    this.after(Math.max(1200, left));
  }

  closeStep() {
    this.bump();
    const n = this.night;
    n.stage = 'closed';
    this.after(this.say(STEP_LINES[n.steps[n.i]][1]) + 1500);
  }

  wolvesAgreed() {
    const picks = this.actors('wolves').map((p) => this.night.picks[p.seat]);
    return picks.every((x) => x !== undefined && x === picks[0]);
  }

  settleWolves() {
    const counts = new Map();
    for (const t of Object.values(this.night.picks)) counts.set(t, (counts.get(t) || 0) + 1);
    const max = Math.max(0, ...counts.values());
    const top = [...counts].filter(([, c]) => c === max).map(([t]) => t);
    this.night.kill = top.length ? top[this.rand(0, top.length)] || null : null;
  }

  dawn() {
    const n = this.night;
    const deaths = [];
    // Guard and antidote on the same player cancel each other out.
    if (n.kill && (n.guard === n.kill) === n.save) deaths.push({ seat: n.kill, cause: 'wolves' });
    if (n.poison) {
      const same = deaths.find((d) => d.seat === n.poison);
      if (same) same.cause = 'poison'; else deaths.push({ seat: n.poison, cause: 'poison' });
    }
    this.lastGuard = n.guard;
    const bits = [];
    if (n.guard) bits.push(['Guard protected {n}.', { n: n.guard }]);
    bits.push(n.kill ? ['Werewolves attacked {n}.', { n: n.kill }] : ['Werewolves attacked nobody.']);
    if (n.save) bits.push(['Witch saved {n}.', { n: n.kill }]);
    if (n.poison) bits.push(['Witch poisoned {n}.', { n: n.poison }]);
    if (n.check) bits.push(['Seer checked {n}.', { n: n.check }]);
    this.log(...bits);
    this.pending = deaths.sort((a, b) => a.seat - b.seat);
    this.night = null;
    this.phase = 'dawn';
    this.bump();
    const ms = this.say('Day breaks. Everyone, open your eyes.');
    this.after(ms + 500);
  }

  // ---- sheriff election ----
  startSignup() {
    this.bump();
    this.phase = 'signup';
    this.election = { answers: {}, candidates: [], ran: [] };
    this.say('Sheriff election. Choose on your phone whether to run.');
  }

  closeSignup() {
    const e = this.election;
    e.ran = this.aliveSeats().filter((s) => e.answers[s]);
    e.candidates = [...e.ran];
    if (e.candidates.length < 2 || e.ran.length === this.alive.length) return this.settleElection();
    const start = this.rand(0, e.candidates.length);
    this.say('{seats} are running for sheriff.', { seats: e.candidates });
    this.startTalk('elect', [...e.candidates.slice(start), ...e.candidates.slice(0, start)]);
  }

  settleElection() {
    const c = this.election.candidates;
    this.elect(c.length === 1 ? c[0] : null);
  }

  elect(seat) {
    this.election = null;
    if (seat) {
      this.sheriff = seat;
      this.badge = 'held';
      this.say('Number {n} is the sheriff.', { n: seat });
      this.log(['Number {n} is the sheriff.', { n: seat }]);
    } else {
      this.badge = 'lost';
      this.say('There is no sheriff this game.');
    }
    this.announceDeaths();
  }

  // ---- deaths and what follows them ----
  announceDeaths() {
    this.stop();
    const d = this.pending;
    this.pending = [];
    this.lastDeaths = d.map((x) => x.seat);
    if (d.length) this.say('Last night, {seats} died.', { seats: this.lastDeaths });
    else this.say('It was a peaceful night. Nobody died.');
    this.then = 'speech';
    if (!this.killAll(d, this.day === 1)) this.runQueue();
  }

  // Returns true when the deaths end the game.
  killAll(deaths, words = false) {
    for (const { seat, cause } of deaths) {
      const p = this.p(seat);
      if (!p.alive) continue;
      p.alive = false;
      this.log([DEATHS[cause], { n: seat }]);
      if (!['self-destruct', 'duel'].includes(cause)) {
        this.queue.push({ type: 'final', seat,
          canShoot: ['hunter', 'wolfKing'].includes(p.role) && cause !== 'poison' });
      }
      if (this.sheriff === seat) this.queue.push({ type: 'badge', seat });
      if (words) this.queue.push({ type: 'words', seat });
    }
    this.queue.sort((a, b) => RANK[a.type] - RANK[b.type]);
    return this.checkWin();
  }

  checkWin() {
    const left = (kind) => this.alive.some((p) => ROLES[p.role].kind === kind);
    // If one night empties both sides, the werewolves' attack counts first.
    if (!left('god') || !left('villager')) return this.finish('wolf');
    if (!left('wolf')) return this.finish('good');
    return false;
  }

  finish(winner) {
    this.stop();
    this.bump();
    this.winner = winner;
    this.phase = 'over';
    this.queue = [];
    const line = winner === 'wolf' ? 'The werewolves win.' : 'The village wins.';
    this.log([line]);
    this.say(`Game over. ${line}`);
    return true;
  }

  runQueue() {
    this.bump();
    const s = this.queue[0];
    if (s) {
      this.phase = 'resolve';
      if (s.type === 'final') this.say('Number {n}, check your phone for your final action.', { n: s.seat });
      if (s.type === 'badge') this.say('Number {n}, pass on the sheriff badge or tear it up.', { n: s.seat });
      if (s.type === 'words') this.say('Number {n}, your last words, please.', { n: s.seat });
      return;
    }
    if (this.then === 'speech') this.startSpeech();
    else if (this.then === 'resume') { this.phase = 'talk'; if (!this.p(this.speaker).alive) this.nextSpeaker(); }
    else { this.phase = 'dusk'; }
  }

  doneQueue() { this.queue.shift(); this.runQueue(); }

  shoot(target) {
    const s = this.queue.shift();
    if (target) {
      this.say('Number {n} takes number {t} with them.', { n: s.seat, t: target });
      this.log(['Number {n} takes number {t} with them.', { n: s.seat, t: target }]);
      if (this.killAll([{ seat: target, cause: 'shot' }])) return;
    }
    this.runQueue();
  }

  passBadge(target) {
    const from = this.sheriff;
    this.sheriff = target || null;
    this.badge = target ? 'held' : 'lost';
    this.say(target ? 'Number {n} passes the badge to number {t}.' : 'Number {n} tears up the badge.', { n: from, t: target });
    this.doneQueue();
  }

  // ---- speeches ----
  startSpeech() {
    if (this.sheriff) {
      this.phase = 'direction';
      this.say('Sheriff, number {n}, choose who speaks first.', { n: this.sheriff });
      return;
    }
    const seats = this.aliveSeats();
    let start;
    if (this.lastDeaths.length === 1) start = Math.max(0, seats.findIndex((s) => s > this.lastDeaths[0]));
    else start = this.rand(0, seats.length);
    this.startTalk('day', [...seats.slice(start), ...seats.slice(0, start)]);
  }

  chooseDirection(up) {
    const seats = this.aliveSeats();
    const i = seats.indexOf(this.sheriff);
    const order = [...seats.slice(i + 1), ...seats.slice(0, i)];
    this.startTalk('day', [...(up ? order : order.reverse()), this.sheriff]);
  }

  startTalk(mode, order) {
    this.bump();
    this.phase = 'talk';
    this.talk = { mode, order, i: 0 };
    this.announceSpeaker();
  }

  get speaker() { return this.phase === 'talk' ? this.talk.order[this.talk.i] : null; }
  announceSpeaker() { this.say('Number {n}, please speak.', { n: this.speaker }); }

  nextSpeaker() {
    this.bump();
    const t = this.talk;
    do t.i++; while (t.i < t.order.length && !this.p(t.order[t.i]).alive);
    if (t.i >= t.order.length) this.endTalk(); else this.announceSpeaker();
  }

  endTalk() {
    const { mode, order } = this.talk;
    this.talk = null;
    if (mode === 'day') this.startVote('exile', 1);
    else if (mode === 'pk') this.startVote('exile', 2, order.filter((s) => this.p(s).alive));
    else this.startVote('sheriff', mode === 'elect' ? 1 : 2, this.election.candidates);
  }

  // ---- votes ----
  startVote(mode, round, only) {
    this.bump();
    this.phase = 'vote';
    const targets = only || this.alive.filter((p) => p.canVote).map((p) => p.seat);
    let voters = this.alive.filter((p) => p.canVote).map((p) => p.seat);
    if (mode === 'sheriff') voters = voters.filter((s) => !this.election.ran.includes(s));
    else if (round === 2) voters = voters.filter((s) => !targets.includes(s));
    this.vote = { mode, round, targets, voters, votes: {} };
    this.say(mode === 'sheriff' ? 'Vote for the sheriff on your phone.' : 'Everyone, vote on your phone.');
    if (!voters.length) this.closeVote();
  }

  closeVote() {
    const v = this.vote;
    const tally = {};
    for (const [s, t] of Object.entries(v.votes)) {
      if (t) tally[t] = (tally[t] || 0) + (Number(s) === this.sheriff ? 1.5 : 1);
    }
    const max = Math.max(0, ...Object.values(tally));
    const top = max ? Object.keys(tally).map(Number).filter((t) => tally[t] === max) : [];
    this.lastVote = { mode: v.mode, round: v.round, tally,
      votes: v.voters.map((s) => ({ seat: s, target: v.votes[s] || 0 })) };
    this.vote = null;
    const counts = Object.entries(tally).map(([n, c]) => ['number {n} got {c}.', { n, c }]);
    this.log([v.mode === 'sheriff' ? 'Sheriff vote:' : 'Vote:'], ...(counts.length ? counts : [['nobody voted.']]));
    if (top.length > 1 && v.round === 1) {
      if (v.mode === 'sheriff') this.election.candidates = top;
      this.say('It is a tie between {seats}.', { seats: top });
      return this.startTalk(v.mode === 'sheriff' ? 'elect2' : 'pk', top);
    }
    const winner = top.length === 1 ? top[0] : null;
    if (v.mode === 'sheriff') return this.elect(winner);
    this.then = 'dusk';
    if (!winner) {
      this.say('Nobody is voted out today.');
      return this.runQueue();
    }
    const p = this.p(winner);
    if (p.role === 'idiot') {
      p.revealed = true;
      p.canVote = false;
      this.say('Number {n} is the idiot and survives, but can no longer vote.', { n: winner });
      this.log(['Number {n} revealed the idiot and survived the vote.', { n: winner }]);
      if (this.sheriff === winner) this.queue.push({ type: 'badge', seat: winner });
      return this.runQueue();
    }
    this.say('Number {n} is voted out.', { n: winner });
    if (!this.killAll([{ seat: winner, cause: 'voted out' }], true)) this.runQueue();
  }

  // ---- daytime powers ----
  selfDestruct(p, target) {
    this.then = 'dusk';
    const deaths = [...this.pending, { seat: p.seat, cause: 'self-destruct' }];
    if (this.pending.length) this.say('Last night, {seats} died.', { seats: this.pending.map((d) => d.seat) });
    this.say('Number {n} is a werewolf and self-destructs.', { n: p.seat });
    if (target) {
      deaths.push({ seat: target, cause: 'whiteWolfKing' });
      this.say('Number {t} goes with them.', { t: target });
    }
    if (this.election) { this.election = null; this.badge = 'lost'; this.say('The badge is lost.'); }
    const words = this.pending.map((d) => d.seat).filter((s) => s !== p.seat);
    this.pending = [];
    this.talk = null;
    p.revealed = true;
    const over = this.killAll(deaths);
    if (over) return;
    for (const seat of words) this.queue.push({ type: 'words', seat });
    this.runQueue();
  }

  duel(p, target) {
    this.duelUsed = true;
    p.revealed = true;
    const t = this.p(target);
    const hit = isWolf(t.role);
    if (hit) t.revealed = true;
    this.say(hit ? 'The knight, number {n}, duels number {t}. Number {t} is a werewolf and dies.'
      : 'The knight, number {n}, duels number {t}, who is not a werewolf. The knight dies.', { n: p.seat, t: target });
    this.then = hit ? 'dusk' : 'resume';
    if (hit) this.talk = null;
    if (!this.killAll([{ seat: hit ? target : p.seat, cause: 'duel' }])) this.runQueue();
  }

  // ---- input ----
  // The host moves the day along. Nights run by themselves so the host can keep their eyes closed.
  next() {
    this.fresh = true;
    switch (this.phase) {
      case 'deal': case 'dusk': return this.startNight();
      case 'signup': return this.closeSignup();
      case 'direction': return this.chooseDirection(true);
      case 'talk': return this.nextSpeaker();
      case 'vote': return this.closeVote();
      case 'resolve': {
        const { type } = this.queue[0];
        if (type === 'final') return this.shoot(null);
        if (type === 'badge') return this.passBadge(null);
        return this.doneQueue();
      }
    }
  }

  nextLabel() {
    switch (this.phase) {
      case 'deal': { const n = this.players.filter((p) => !p.ready).length;
        return n ? ['Start the night ({n} not ready)', { n }] : ['Start the night']; }
      case 'dusk': return ['Start the night'];
      case 'signup': return ['Close sign-up'];
      case 'direction': return ['Choose for the sheriff'];
      case 'talk': return ['Next speaker'];
      case 'vote': return ['Close the vote now'];
      case 'resolve': return [this.queue[0].type === 'words' ? 'End last words' : 'Skip this step'];
      default: return null;
    }
  }

  // Every rule is checked here; anything not allowed is ignored.
  act(seat, { type, target, step }) {
    const p = this.p(seat);
    if (!p || step !== this.stepId) return false;
    this.fresh = true;
    const aliveTarget = Number.isInteger(target) && this.p(target)?.alive;
    const night = this.phase === 'night' && this.night.stage === 'open' && p.alive ? this.night.steps[this.night.i] : null;
    const n = this.night;
    const q = this.phase === 'resolve' && this.queue[0].seat === seat ? this.queue[0].type : null;

    switch (type) {
      case 'ready':
        if (this.phase !== 'deal') return false;
        p.ready = true;
        return true;
      case 'guard':
        if (night !== 'guard' || p.role !== 'guard' || (target && (!aliveTarget || target === this.lastGuard))) return false;
        n.guard = target || null;
        this.finishStep();
        return true;
      case 'wolfPick':
        if (night !== 'wolves' || !isWolf(p.role) || (target !== 0 && !aliveTarget)) return false;
        n.picks[seat] = target;
        return true;
      case 'wolfConfirm':
        if (night !== 'wolves' || !isWolf(p.role) || !this.wolvesAgreed()) return false;
        n.kill = n.picks[seat] || null;
        this.finishStep();
        return true;
      case 'save':
        if (night !== 'witch' || p.role !== 'witch' || !this.canSave(seat)) return false;
        n.save = true;
        this.potions.antidote = false;
        this.finishStep();
        return true;
      case 'poison':
        if (night !== 'witch' || p.role !== 'witch' || !this.potions.poison || !aliveTarget || target === seat) return false;
        n.poison = target;
        this.potions.poison = false;
        this.finishStep();
        return true;
      case 'witchPass':
        if (night !== 'witch' || p.role !== 'witch') return false;
        this.finishStep();
        return true;
      case 'check':
        if (night !== 'seer' || p.role !== 'seer' || n.check || !aliveTarget || target === seat) return false;
        n.check = target;
        this.checks.push({ night: this.day, seat: target, wolf: isWolf(this.p(target).role) });
        return true;
      case 'checkSeen':
        if (night !== 'seer' || p.role !== 'seer' || !n.check) return false;
        this.finishStep();
        return true;
      case 'run':
        if (this.phase !== 'signup' || seat in this.election.answers) return false;
        this.election.answers[seat] = !!target;
        if (Object.keys(this.election.answers).length === this.alive.length) this.closeSignup();
        return true;
      case 'withdraw': {
        if (this.phase !== 'talk' || this.talk.mode !== 'elect' || !this.election.candidates.includes(seat)) return false;
        const t = this.talk;
        const idx = t.order.indexOf(seat);
        this.election.candidates = this.election.candidates.filter((s) => s !== seat);
        t.order.splice(idx, 1);
        this.bump();
        this.say('Number {n} withdraws.', { n: seat });
        if (this.election.candidates.length < 2) { this.talk = null; this.settleElection(); }
        else if (idx < t.i) t.i--;
        else if (idx === t.i) { if (t.i >= t.order.length) this.endTalk(); else this.announceSpeaker(); }
        return true;
      }
      case 'direction':
        if (this.phase !== 'direction' || seat !== this.sheriff) return false;
        this.chooseDirection(!!target);
        return true;
      case 'doneSpeaking':
        if (this.speaker === seat) { this.nextSpeaker(); return true; }
        if (q === 'words') { this.doneQueue(); return true; }
        return false;
      case 'vote':
        if (this.phase !== 'vote' || !this.vote.voters.includes(seat) || seat in this.vote.votes
          || (target !== 0 && !this.vote.targets.includes(target))) return false;
        this.vote.votes[seat] = target;
        if (Object.keys(this.vote.votes).length === this.vote.voters.length) this.closeVote();
        return true;
      case 'final':
        if (q !== 'final' || (target && (!this.queue[0].canShoot || !aliveTarget))) return false;
        this.shoot(target || null);
        return true;
      case 'badge':
        if (q !== 'badge' || (target && (!aliveTarget || !this.p(target).canVote))) return false;
        this.passBadge(target || null);
        return true;
      case 'selfDestruct':
        if (!this.canSelfDestruct(p)) return false;
        if (p.role === 'whiteWolfKing' ? !aliveTarget || target === seat : target) return false;
        this.selfDestruct(p, target || null);
        return true;
      case 'duel':
        if (!this.canDuel(p) || !aliveTarget || target === seat) return false;
        this.duel(p, target);
        return true;
    }
    return false;
  }

  canSave(seat) {
    const { kill } = this.night;
    if (!kill || !this.potions.antidote) return false;
    if (kill !== seat) return true;
    return this.settings.selfSave === 'always' || (this.settings.selfSave === 'first' && this.day === 1);
  }
  canSelfDestruct(p) { return this.phase === 'talk' && p.alive && isWolf(p.role); }
  canDuel(p) {
    return this.phase === 'talk' && ['day', 'pk'].includes(this.talk.mode) && p.alive && p.role === 'knight' && !this.duelUsed;
  }

  // ---- what one phone may see ----
  view(seat) {
    const me = seat ? this.p(seat) : null;
    const over = this.phase === 'over';
    const wolfEyes = me && isWolf(me.role);
    return {
      phase: this.phase, day: this.day, step: this.stepId, caption: this.caption,
      board: this.board.id, winner: this.winner, badge: this.badge,
      players: this.players.map((p) => ({
        seat: p.seat, name: p.name, alive: p.alive, sheriff: this.sheriff === p.seat,
        role: over || p.revealed || p === me ? p.role : undefined,
        mate: !!(wolfEyes && p !== me && isWolf(p.role)),
        candidate: !!this.election?.candidates.includes(p.seat),
        speaking: this.speaker === p.seat || (this.phase === 'resolve' && this.queue[0].seat === p.seat),
        voted: this.phase === 'vote' && p.seat in this.vote.votes,
      })),
      me: me && { seat, role: me.role, alive: me.alive,
        checks: me.role === 'seer' ? this.checks : undefined,
        potions: me.role === 'witch' ? this.potions : undefined,
        powers: { selfDestruct: this.canSelfDestruct(me), duel: this.canDuel(me) } },
      prompt: me ? this.prompt(me) : null,
      progress: this.progress(),
      lastVote: this.phase === 'vote' ? null : this.lastVote,
      history: over ? this.history : undefined,
      next: this.nextLabel(),
    };
  }

  progress() {
    if (this.phase === 'deal') return { done: this.players.filter((p) => p.ready).length, total: this.players.length };
    if (this.phase === 'signup') return { done: Object.keys(this.election.answers).length, total: this.alive.length };
    if (this.phase === 'vote') return { done: Object.keys(this.vote.votes).length, total: this.vote.voters.length };
    return null;
  }

  prompt(me) {
    const seat = me.seat;
    const alive = this.aliveSeats();
    const others = alive.filter((s) => s !== seat);
    if (this.phase === 'deal') return me.ready ? null : { kind: 'ready' };
    if (this.phase === 'night') {
      const n = this.night;
      const step = n.steps[n.i];
      if (n.stage !== 'open' || !this.actors(step).includes(me)) return null;
      const left = { left: Math.max(0, this.deadline - this.timers.now()), total: this.stepMs };
      if (step === 'guard') return { kind: 'guard', targets: alive.filter((s) => s !== this.lastGuard), last: this.lastGuard, ...left };
      if (step === 'wolves') return { kind: 'wolves', targets: alive, picks: n.picks, agreed: this.wolvesAgreed(), ...left };
      if (step === 'witch') return { kind: 'witch', knows: this.potions.antidote, victim: this.potions.antidote ? n.kill : null,
        canSave: this.canSave(seat), canPoison: this.potions.poison, targets: others, ...left };
      return { kind: 'seer', targets: others, result: n.check ? this.checks.at(-1) : null, ...left };
    }
    if (this.phase === 'signup' && !(seat in this.election.answers)) return { kind: 'run' };
    if (this.phase === 'direction' && seat === this.sheriff) return { kind: 'direction' };
    if (this.phase === 'talk') {
      const withdraw = this.talk.mode === 'elect' && this.election.candidates.includes(seat);
      if (this.speaker === seat) return { kind: 'speak', withdraw };
      return withdraw ? { kind: 'withdraw' } : null;
    }
    if (this.phase === 'vote' && this.vote.voters.includes(seat) && !(seat in this.vote.votes)) {
      return { kind: 'vote', mode: this.vote.mode, targets: this.vote.targets };
    }
    if (this.phase === 'resolve' && this.queue[0].seat === seat) {
      const q = this.queue[0];
      if (q.type === 'final') return { kind: 'final', canShoot: q.canShoot, skilled: ['hunter', 'wolfKing'].includes(me.role), targets: others };
      if (q.type === 'badge') return { kind: 'badge', targets: others.filter((s) => this.p(s).canVote) };
      return { kind: 'speak' };
    }
    return null;
  }
}
