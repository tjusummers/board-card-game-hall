// What every game in the hall shares: dealing cards, the judge's lines, the clock, and saving.
// A game class adds the rules, tick() for whatever the clock starts, and view() for what one phone may see.
import { randomInt } from 'node:crypto';
import { write } from '../public/i18n.js';

const CLOCK = { set: setTimeout, clear: clearTimeout, now: Date.now };

// Long enough for the slower of the two languages, since any phone may be the one speaking.
const speechMs = (line) => 900 + Math.max(write('en', line).length * 75, write('zh', line).length * 230);

export class Judge {
  constructor({ board, settings, seats, wishes = [], onChange = () => {}, onSay = () => {}, rand = randomInt, timers = CLOCK, speed = 1 }) {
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
    this.players = seats.map((s, i) => ({ seat: i + 1, name: s.name, role: deck[i], ready: false }));
    this.phase = 'deal';
    this.stepId = 1;
    this.caption = [];
    this.fresh = true;
    this.history = [];
  }

  p(seat) { return this.players[seat - 1]; }

  // Lines spoken in response to one event are shown together as one caption.
  // Nothing here is a finished sentence: phones write each line in their own language.
  say(template, params) {
    const line = [template, params];
    this.caption = this.fresh ? [line] : [...this.caption, line];
    this.fresh = false;
    this.onSay([line]);
    return speechMs(line);
  }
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
  timeLeft() { return { left: Math.max(0, this.deadline - this.timers.now()), total: this.stepMs }; }

  save() {
    const { onChange, onSay, rand, timers, timer, speed, ...data } = this;
    return data;
  }
  static restore(data, { onChange, onSay, speed = 1, rand = randomInt, timers = CLOCK }) {
    // Games saved before the Chinese version hold the caption as one sentence.
    data.caption = [data.caption].flat();
    return Object.assign(Object.create(this.prototype), data, { onChange, onSay, speed, rand, timers, timer: null });
  }
  // Repeats the judge's last line and restarts the clock that the old process was running.
  resume() {
    if (this.timer) return;
    this.onSay(this.caption);
    if (['night', 'dawn'].includes(this.phase)) this.after(this.stepMs / this.speed);
  }

  startLabel() {
    const n = this.players.filter((p) => !p.ready).length;
    return n ? ['Start the night ({n} not ready)', { n }] : ['Start the night'];
  }
}
