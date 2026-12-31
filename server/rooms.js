// Rooms: who is here, who sits where, and which game they are playing.
import { randomBytes, randomInt } from 'node:crypto';
import { GAMES, findBoard } from '../public/games.js';
import { Werewolf } from './werewolf.js';
import { Avalon } from './avalon.js';
import * as werewolfBots from './werewolf-bots.js';
import * as avalonBots from './avalon-bots.js';

const ENGINES = { werewolf: { Game: Werewolf, bots: werewolfBots }, avalon: { Game: Avalon, bots: avalonBots } };

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const MAX_ROOMS = 500;
const MAX_PEOPLE = 30;
const EMPTY_MS = 2 * 60 * 60 * 1000;
const id = (n) => randomBytes(n).toString('base64url');
const cleanName = (s) => [...String(s ?? '').replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, 14).join('');

export class Room {
  constructor(code, options, kind = 'werewolf') {
    this.code = code;
    this.options = options;
    this.people = new Map(); // token -> person
    this.seats = []; // tokens
    this.setKind(kind);
    this.game = null;
    this.gameSeats = null;
    this.emptySince = Date.now();
  }

  save() {
    return { kind: this.kind, host: this.host, size: this.size, board: this.board, settings: this.settings, seats: this.seats,
      gameSeats: this.gameSeats, game: this.game?.save() ?? null,
      people: [...this.people.values()].map(({ token, id, name, bot, wish }) => ({ token, id, name, bot, wish })) };
  }

  static restore(code, options, { people, game, ...data }) {
    // Rooms saved before there was a second game have no kind, and keep the default.
    const room = Object.assign(new Room(code, options), data);
    for (const p of people) room.people.set(p.token, { ...p, sends: new Set() });
    if (game) room.game = ENGINES[room.kind].Game.restore(game, room.gameHooks());
    room.waiting = !!game;
    return room;
  }

  gameHooks() {
    return { speed: this.options.speed, onChange: () => this.broadcast(), onSay: (lines) => this.sendAll(() => ({ t: 'say', lines })) };
  }

  // After a restart the night waits until the host's phone, which is the judge's voice, is back.
  resumeFor(person) {
    if (!this.waiting || person.token !== this.host) return;
    this.waiting = false;
    this.game?.resume();
    this.playBots();
  }

  join(token, send) {
    let person = this.people.get(token);
    if (!person || person.bot) {
      if ([...this.people.values()].filter((p) => !p.bot).length >= MAX_PEOPLE) return null;
      token = id(18);
      person = { token, id: id(6), name: '', sends: new Set() };
      this.people.set(token, person);
      this.host ??= token;
    }
    person.sends.add(send);
    this.emptySince = null;
    return person;
  }

  leave(person, send) {
    person.sends.delete(send);
    if (![...this.people.values()].some((p) => p.sends.size)) this.emptySince = Date.now();
    this.broadcast();
  }

  seatOf(token, seats = this.game ? this.gameSeats : this.seats) { return seats.indexOf(token) + 1; }

  handle(person, msg) {
    const isHost = person.token === this.host;
    const host = (fn) => { if (isHost) fn(); };
    const lobby = !this.game;
    switch (msg.t) {
      case 'name': {
        const name = cleanName(msg.name);
        if (name && lobby) person.name = name;
        else if (name && !person.name) person.name = name;
        break;
      }
      case 'sit': {
        const i = msg.seat - 1;
        if (!lobby || !person.name || !Number.isInteger(i) || i < 0 || i >= this.size) return;
        if (this.seats[i] && !this.isBot(this.seats[i])) return;
        const old = this.seats.indexOf(person.token);
        if (old >= 0) this.seats[old] = null;
        this.seats[i] = person.token;
        this.dropBots();
        break;
      }
      case 'stand': {
        const i = this.seats.indexOf(person.token);
        if (lobby && i >= 0) this.seats[i] = null;
        break;
      }
      case 'unseat': host(() => { if (lobby && this.seats[msg.seat - 1]) this.seats[msg.seat - 1] = null; this.dropBots(); }); break;
      case 'bots': host(() => { if (lobby) this.setBots(!!msg.on); }); break;
      case 'wish': if (lobby) person.wish = Object.hasOwn(GAMES[this.kind].ROLES, msg.role) ? msg.role : null; break;
      case 'setup': host(() => { if (lobby) { this.setup(msg); this.dropBots(); } }); break;
      case 'start': host(() => { if (lobby && this.seats.every(Boolean)) this.start(); }); break;
      case 'next': host(() => { if (this.game && msg.step === this.game.stepId) this.game.next(); }); break;
      case 'lobby': host(() => { this.stop(); this.game = null; this.gameSeats = null; }); break;
      case 'act': {
        const seat = this.game && this.seatOf(person.token);
        if (!seat || !this.game.act(seat, { type: msg.type, target: msg.target, step: msg.step })) return;
        break;
      }
      default: return;
    }
    this.broadcast();
  }

  setKind(kind) {
    this.kind = kind;
    this.settings = { ...GAMES[kind].defaults };
    this.setSize(GAMES[kind].SIZES.reduce((best, n) => (Math.abs(n - this.seats.length) < Math.abs(best - this.seats.length) ? n : best)));
  }

  setSize(size) {
    // Keep everyone who still fits, and move the others to free seats. People come before computer players.
    const extra = this.seats.slice(size).filter(Boolean);
    this.seats = Array.from({ length: size }, (_, i) => this.seats[i] || extra.shift() || null);
    for (const t of extra.filter((x) => !this.isBot(x))) {
      const free = this.seats.findIndex((x) => !x || this.isBot(x));
      if (free >= 0) this.seats[free] = t;
    }
    this.size = size;
    this.board = GAMES[this.kind].BOARDS[size][0].id;
    Object.assign(this.settings, GAMES[this.kind].bySize(size));
  }

  setup({ kind, size, board, ...changes }) {
    if (Object.hasOwn(GAMES, kind) && kind !== this.kind) this.setKind(kind);
    const { SIZES, BOARDS, allowed } = GAMES[this.kind];
    if (SIZES.includes(size) && size !== this.size) this.setSize(size);
    if (BOARDS[this.size].some((b) => b.id === board)) this.board = board;
    for (const [key, values] of Object.entries(allowed(this.size))) if (values.includes(changes[key])) this.settings[key] = changes[key];
  }

  // ---- computer players ----
  isBot(token) { return !!this.people.get(token)?.bot; }
  botSeats(seats = this.game ? this.gameSeats : this.seats) {
    return seats.flatMap((t, i) => (this.isBot(t) ? [i + 1] : []));
  }

  setBots(on) {
    this.seats = this.seats.map((t) => {
      if (!on) return this.isBot(t) ? null : t;
      if (t) return t;
      const token = id(18);
      this.people.set(token, { token, id: id(6), name: 'Computer', bot: true, sends: new Set() });
      return token;
    });
    this.dropBots();
  }

  // Forgets computer players who no longer have a seat.
  dropBots() {
    for (const [token, p] of this.people) if (p.bot && !this.seats.includes(token)) this.people.delete(token);
  }

  // Lets one computer player act after a natural pause. Each move broadcasts, which plans the next one.
  playBots() {
    const { game } = this;
    if (!game || this.botTimer || this.waiting || this.emptySince) return;
    const { decide, TOGETHER } = ENGINES[this.kind].bots;
    const bots = this.botSeats();
    if (!bots.length) return;
    const people = game.players.map((p) => p.seat).filter((s) => !bots.includes(s));
    const ready = bots.filter((s) => decide(game, s, people, randomInt));
    if (!ready.length) return;
    this.botTimer = setTimeout(() => {
      this.botTimer = null;
      if (this.game !== game || this.waiting) return;
      for (const seat of ready) {
        const kind = game.view(seat).prompt?.kind;
        const move = decide(game, seat, people, randomInt);
        if (!move) continue;
        game.act(seat, { type: move[0], target: move[1], step: game.stepId });
        if (!TOGETHER.includes(kind)) break;
      }
      this.broadcast();
    }, randomInt(1500, 3000) * this.options.speed);
  }

  stop() {
    clearTimeout(this.botTimer);
    this.botTimer = null;
    this.game?.stop();
  }

  start() {
    this.gameSeats = [...this.seats];
    this.game = new ENGINES[this.kind].Game({
      board: findBoard(this.kind, this.board), settings: { ...this.settings },
      seats: this.gameSeats.map((t) => ({ name: this.people.get(t).name })),
      wishes: this.botSeats().length ? this.gameSeats.map((t) => this.people.get(t).wish) : [],
      ...this.gameHooks(),
    });
  }

  sendAll(make) {
    for (const p of this.people.values()) {
      if (!p.sends.size) continue;
      const data = JSON.stringify(make(p));
      for (const send of p.sends) send(data);
    }
  }

  broadcast() {
    this.sendAll((p) => this.view(p));
    this.options.changed?.(this);
    this.playBots();
  }

  view(person) {
    const seats = this.game ? this.gameSeats : this.seats;
    return {
      t: 'state', kind: this.kind, code: this.code, name: person.name,
      isHost: person.token === this.host, seat: this.seatOf(person.token) || null,
      practice: this.botSeats().length > 0, wish: person.wish ?? null,
      size: this.size, board: this.board, settings: this.settings,
      seats: seats.map((t) => { const p = this.people.get(t);
        return p ? { name: p.name, online: !!p.bot || p.sends.size > 0, host: t === this.host, bot: !!p.bot } : null; }),
      standing: [...this.people.values()].filter((p) => p.name && p.sends.size && !seats.includes(p.token)).map((p) => p.name),
      game: this.game?.view(this.seatOf(person.token)) ?? null,
    };
  }
}

export class Rooms {
  constructor({ store = null, ...options } = {}) {
    this.options = { speed: 1, ...options, changed: (room) => this.saveSoon(room) };
    this.store = store;
    this.map = new Map();
    this.loading = new Map(); // code -> promise, so friends who return together share one load
    this.unsaved = new Set();
  }

  async find(raw) {
    const code = String(raw).toUpperCase();
    if (this.map.has(code)) return this.map.get(code);
    if (!this.store || !/^[A-Z]{4}$/.test(code)) return undefined;
    if (!this.loading.has(code)) {
      this.loading.set(code, this.store.load(code)
        .then((data) => { if (data) this.map.set(code, Room.restore(code, this.options, data)); })
        .finally(() => this.loading.delete(code)));
    }
    await this.loading.get(code);
    return this.map.get(code);
  }

  // Many taps close together become one write.
  saveSoon(room) {
    if (!this.store || this.closed) return;
    this.unsaved.add(room);
    this.saveTimer ??= setTimeout(() => this.saveNow(), 250);
  }
  async saveNow() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const rooms = [...this.unsaved];
    this.unsaved.clear();
    await Promise.allSettled(rooms.map((r) => this.store.save(r.code, r.save())));
  }
  async shutdown() {
    for (const r of this.map.values()) r.stop();
    await this.saveNow();
    this.closed = true;
  }

  create(kind) {
    this.sweep();
    if (this.map.size >= MAX_ROOMS) return null;
    let code;
    do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (this.map.has(code));
    const room = new Room(code, this.options, Object.hasOwn(GAMES, kind) ? kind : undefined);
    this.map.set(code, room);
    return room;
  }
  sweep(now = Date.now()) {
    for (const [code, r] of this.map) {
      if (r.emptySince && now - r.emptySince > EMPTY_MS) { r.stop(); this.map.delete(code); }
    }
  }
}
