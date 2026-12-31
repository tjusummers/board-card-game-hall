// One game of The Resistance: Avalon. The server is the judge: this class holds every secret
// and view() decides what each phone is allowed to know.
import { isEvil, questPlan } from '../public/avalon.js';
import { Judge } from './judge.js';

const LOOK_MS = 8000;
const VOTES = 5; // team votes for one quest before evil wins

export class Avalon extends Judge {
  constructor(options) {
    super(options);
    this.plan = questPlan(this.players.length);
    this.leader = this.rand(1, this.players.length + 1);
    // The Lady of the Lake starts on the first leader's right.
    this.lady = this.settings.lady ? this.beside(this.leader, -1) : null;
    this.ladies = this.lady ? [this.lady] : []; // everyone who has held it
    this.checks = []; // { by, seat, evil, quest }
    this.quests = []; // finished quests: { team, fails, ok }
    this.attempt = 1;
    this.team = [];
    this.votes = []; // finished team votes, all public
    this.ballots = {};
    this.cards = {};
    this.winner = null;
    this.say('Everyone, look at your role card in secret.');
  }

  // ---- helpers ----
  beside(seat, step = 1) { const n = this.players.length; return ((seat - 1 + step + n) % n) + 1; }
  has(role) { return role in this.board.roles; }
  seatsOf(test) { return this.players.filter((p) => test(p.role)).map((p) => p.seat); }
  get quest() { return Math.min(this.quests.length + 1, 5); }
  get needs() { return this.plan[this.quest - 1]; }
  log(...text) { this.history.push({ quest: this.logged, text }); }

  // ---- night ----
  startNight() {
    this.bump();
    this.phase = 'night';
    this.night = { steps: ['evil', 'merlin', this.has('percival') && 'percival'].filter(Boolean), i: 0, stage: 'closed' };
    this.after(this.say('Night falls. Everyone, close your eyes.') + 2500);
  }

  called(step, role) { return step === 'evil' ? isEvil(role) && role !== 'oberon' : role === step; }

  lines(step) {
    if (step === 'evil') {
      return [this.has('oberon') ? 'Evil players, except Oberon, open your eyes. Your phone shows your allies.'
        : 'Evil players, open your eyes. Your phone shows your allies.', 'Evil players, close your eyes.'];
    }
    if (step === 'merlin') {
      return [this.has('mordred') ? 'Merlin, open your eyes. Your phone shows the evil players, except Mordred.'
        : 'Merlin, open your eyes. Your phone shows the evil players.', 'Merlin, close your eyes.'];
    }
    return [this.has('morgana') ? 'Percival, open your eyes. Your phone shows Merlin and Morgana, but not which is which.'
      : 'Percival, open your eyes. Your phone shows Merlin.', 'Percival, close your eyes.'];
  }

  // Nobody has to tap at night, so each step takes the same time whoever holds the card.
  tick() {
    if (this.phase !== 'night') return;
    const n = this.night;
    this.bump();
    if (n.stage === 'open') {
      n.stage = 'closed';
      this.after(this.say(this.lines(n.steps[n.i])[1]) + 1500);
      n.i++;
    } else if (n.i < n.steps.length) {
      n.stage = 'open';
      this.after(this.say(this.lines(n.steps[n.i])[0]) + LOOK_MS);
    } else {
      this.night = null;
      this.say('Day breaks. Everyone, open your eyes.');
      this.startTeam();
    }
  }

  // Who this role recognises. Phones get this only once their step has been called.
  sees(me) {
    const others = (test) => this.seatsOf(test).filter((s) => s !== me.seat);
    if (me.role === 'merlin') return others((r) => isEvil(r) && r !== 'mordred');
    if (me.role === 'percival') return others((r) => r === 'merlin' || r === 'morgana');
    if (this.called('evil', me.role)) return others((r) => this.called('evil', r));
    return null;
  }
  knows(me) {
    if (this.phase === 'deal') return false;
    const n = this.night;
    return !n || n.steps.findIndex((s) => this.called(s, me.role)) < n.i + (n.stage === 'open' ? 1 : 0);
  }

  // ---- choosing a team ----
  startTeam() {
    this.bump();
    this.phase = 'team';
    this.logged = this.quest; // what follows a quest still belongs to it in the history
    this.team = [];
    this.say('Number {n} is the leader. Talk it over, then choose {k} players for quest {q}.', { n: this.leader, k: this.needs.team, q: this.quest });
    if (this.needs.fails === 2 && this.attempt === 1) this.say('This quest fails only with two fail cards.');
    if (this.attempt === VOTES) this.say('This is the last vote for this quest. If the team is rejected, evil wins.');
  }

  propose() {
    this.bump();
    this.phase = 'vote';
    this.ballots = {};
    this.team.sort((a, b) => a - b);
    this.say('The team is {seats}. Everyone, vote on your phone.', { seats: this.team });
  }

  closeVote() {
    const side = (yes) => this.players.map((p) => p.seat).filter((s) => !!this.ballots[s] === yes);
    const vote = { quest: this.quest, attempt: this.attempt, leader: this.leader, team: this.team, yes: side(true), no: side(false) };
    // A tie is a rejection.
    vote.ok = vote.yes.length > vote.no.length;
    this.votes.push(vote);
    this.log(['Number {n} chose {seats}.', { n: this.leader, seats: this.team }],
      [vote.ok ? 'Approved, {a} to {b}.' : 'Rejected, {a} to {b}.', { a: vote.yes.length, b: vote.no.length }]);
    this.say(vote.ok ? 'The team is approved, {a} to {b}.' : 'The team is rejected, {a} to {b}.', { a: vote.yes.length, b: vote.no.length });
    if (vote.ok) {
      this.bump();
      this.phase = 'quest';
      this.cards = {};
      this.say('Quest team, play your cards in secret.');
      return;
    }
    if (this.attempt === VOTES) return this.finish('evil', 'Five teams in a row were rejected.');
    this.attempt++;
    this.leader = this.beside(this.leader);
    this.startTeam();
  }

  // ---- the quest ----
  closeQuest() {
    const failed = this.team.filter((s) => this.cards[s] === false);
    const ok = failed.length < this.needs.fails;
    const q = this.quest;
    const cards = [['Quest {q} fails.', 'Quest {q} succeeds.'], ['Quest {q} fails, with one fail card.', 'Quest {q} succeeds, with one fail card.'],
      ['Quest {q} fails, with {f} fail cards.']][Math.min(failed.length, 2)];
    const line = [cards[ok ? 1 : 0], { q, f: failed.length }];
    // Who played a fail card stays secret until the game is over.
    this.log(line, ...(failed.length ? [['Fail cards came from {seats}.', { seats: failed }]] : []));
    this.say(...line);
    this.quests.push({ team: this.team, fails: failed.length, ok });
    this.cards = {};
    this.team = [];
    this.attempt = 1;
    this.leader = this.beside(this.leader);
    const count = (x) => this.quests.filter((r) => r.ok === x).length;
    if (count(false) === 3) return this.finish('evil', 'Three quests failed.');
    if (count(true) === 3) return this.startAssassin();
    if (this.lady && this.quests.length >= 2) return this.startLady();
    this.startTeam();
  }

  // ---- Lady of the Lake ----
  startLady() {
    this.bump();
    this.phase = 'lady';
    this.checking = null;
    this.say('Number {n} holds the Lady of the Lake. Choose one player and learn their side.', { n: this.lady });
  }
  ladyTargets() { return this.players.map((p) => p.seat).filter((s) => !this.ladies.includes(s)); }
  check(seat) {
    this.bump();
    this.checking = { by: this.lady, seat, evil: isEvil(this.p(seat).role), quest: this.quests.length };
    this.checks.push(this.checking);
    this.log(['Number {n} checked number {t} with the Lady of the Lake.', { n: this.lady, t: seat }]);
    this.say('Number {n} checks number {t}, who now holds the Lady of the Lake.', { n: this.lady, t: seat });
    this.lady = seat;
    this.ladies.push(seat);
  }

  // ---- the end ----
  startAssassin() {
    this.bump();
    this.phase = 'assassin';
    this.assassin = this.seatsOf((r) => r === 'assassin')[0];
    this.say('Three quests have succeeded. Evil players, show yourselves and talk it over.');
    this.say('Number {n} is the Assassin. Choose who you think is Merlin.', { n: this.assassin });
  }

  stab(target) {
    const hit = this.p(target).role === 'merlin';
    this.stabbed = target;
    const line = [hit ? 'The Assassin names number {t}, who is Merlin.' : 'The Assassin names number {t}, who is not Merlin.', { t: target }];
    this.log(line);
    this.say(...line);
    this.finish(hit ? 'evil' : 'good');
  }

  finish(winner, reason) {
    this.stop();
    this.bump();
    this.winner = winner;
    this.phase = 'over';
    if (reason) { this.log([reason]); this.say(reason); }
    this.say(winner === 'evil' ? 'Game over. Evil wins.' : 'Game over. Good wins.');
  }

  // ---- input ----
  // The game moves itself along. These let the host carry on when somebody has left.
  next() {
    this.fresh = true;
    switch (this.phase) {
      case 'deal': return this.startNight();
      case 'team': this.leader = this.beside(this.leader); return this.startTeam();
      case 'vote': return this.closeVote();
      case 'quest': return this.closeQuest();
      case 'lady': return this.startTeam();
      case 'assassin': return this.finish('good', 'The Assassin named nobody.');
    }
  }

  nextLabel() {
    return { deal: this.startLabel(), team: ['Pass to the next leader'], vote: ['Close the vote now'], quest: ['Finish the quest now'],
      lady: ['Skip this step'], assassin: ['End without a guess'] }[this.phase] ?? null;
  }
  nextWarning() {
    return { team: ['Skip this leader? Only do this if they cannot play.'], vote: ['Anyone who has not voted counts as a rejection.'],
      quest: ['Anyone who has not played a card counts as a success.'], lady: ['Go on to the next team?'],
      assassin: ['Good wins if nobody is named.'] }[this.phase] ?? null;
  }

  // Every rule is checked here; anything not allowed is ignored.
  act(seat, { type, target, step }) {
    const p = this.p(seat);
    if (!p || step !== this.stepId) return false;
    this.fresh = true;
    const leading = this.phase === 'team' && seat === this.leader;
    const real = Number.isInteger(target) && !!this.p(target);
    switch (type) {
      case 'ready':
        if (this.phase !== 'deal') return false;
        p.ready = true;
        return true;
      case 'teamPick': // adds a player to the team, or takes them off again
        if (!leading || !real) return false;
        if (this.team.includes(target)) this.team = this.team.filter((s) => s !== target);
        else if (this.team.length < this.needs.team) this.team = [...this.team, target];
        else return false;
        return true;
      case 'propose':
        if (!leading || this.team.length !== this.needs.team) return false;
        this.propose();
        return true;
      case 'vote':
        if (this.phase !== 'vote' || seat in this.ballots || ![0, 1].includes(target)) return false;
        this.ballots[seat] = !!target;
        if (Object.keys(this.ballots).length === this.players.length) this.closeVote();
        return true;
      case 'quest':
        if (this.phase !== 'quest' || !this.team.includes(seat) || seat in this.cards || ![0, 1].includes(target)) return false;
        if (!target && !isEvil(p.role)) return false; // good players can only succeed
        this.cards[seat] = !!target;
        if (Object.keys(this.cards).length === this.team.length) this.closeQuest();
        return true;
      case 'check':
        if (this.phase !== 'lady' || this.checking || seat !== this.lady || !this.ladyTargets().includes(target)) return false;
        this.check(target);
        return true;
      case 'checkSeen':
        if (this.phase !== 'lady' || this.checking?.by !== seat) return false;
        this.startTeam();
        return true;
      case 'stab':
        if (this.phase !== 'assassin' || seat !== this.assassin || !real || isEvil(this.p(target).role)) return false;
        this.stab(target);
        return true;
    }
    return false;
  }

  // ---- what one phone may see ----
  view(seat) {
    const me = seat ? this.p(seat) : null;
    const over = this.phase === 'over';
    const showdown = this.phase === 'assassin';
    const acted = this.phase === 'vote' ? this.ballots : this.phase === 'quest' ? this.cards : {};
    return {
      phase: this.phase, step: this.stepId, caption: this.caption, board: this.board.id, winner: this.winner,
      quest: this.quest, attempt: this.attempt, plan: this.plan,
      quests: this.quests, votes: this.votes,
      players: this.players.map((p) => ({
        seat: p.seat, name: p.name, role: over || p === me ? p.role : undefined,
        evil: showdown && isEvil(p.role) ? true : undefined,
        leader: ['team', 'vote', 'quest'].includes(this.phase) && this.leader === p.seat,
        team: this.team.includes(p.seat), lady: this.lady === p.seat, acted: p.seat in acted,
        stabbed: over && this.stabbed === p.seat,
      })),
      me: me && { seat, role: me.role, sees: this.knows(me) ? this.sees(me) : null, checks: this.checks.filter((c) => c.by === seat) },
      prompt: me ? this.prompt(me) : null,
      progress: this.progress(),
      history: over ? this.history : undefined,
      next: this.nextLabel(), nextWarning: this.nextWarning(),
    };
  }

  progress() {
    if (this.phase === 'deal') return { done: this.players.filter((p) => p.ready).length, total: this.players.length };
    if (this.phase === 'vote') return { done: Object.keys(this.ballots).length, total: this.players.length };
    if (this.phase === 'quest') return { done: Object.keys(this.cards).length, total: this.team.length };
    return null;
  }

  prompt(me) {
    const { seat } = me;
    switch (this.phase) {
      case 'deal': return me.ready ? null : { kind: 'ready' };
      case 'night': {
        const n = this.night;
        return n.stage === 'open' && this.called(n.steps[n.i], me.role) ? { kind: 'see', seats: this.sees(me), ...this.timeLeft() } : null;
      }
      case 'team': return seat === this.leader ? { kind: 'team', size: this.needs.team, picks: this.team } : null;
      case 'vote': return seat in this.ballots ? null : { kind: 'vote', team: this.team };
      case 'quest': return this.team.includes(seat) && !(seat in this.cards) ? { kind: 'quest', canFail: isEvil(me.role) } : null;
      case 'lady':
        if (this.checking) return this.checking.by === seat ? { kind: 'lady', result: this.checking } : null;
        return seat === this.lady ? { kind: 'lady', targets: this.ladyTargets() } : null;
      case 'assassin': return seat === this.assassin ? { kind: 'stab', targets: this.seatsOf((r) => !isEvil(r)) } : null;
    }
    return null;
  }
}
