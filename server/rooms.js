// Rooms: who is here, who sits where, and which game they are playing.
import { randomBytes, randomInt } from 'node:crypto';
import { BOARDS, SIZES, findBoard, defaultSheriff } from '../public/werewolf.js';
import { Game } from './game.js';

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const MAX_ROOMS = 500;
const MAX_PEOPLE = 30;
const EMPTY_MS = 2 * 60 * 60 * 1000;
const id = (n) => randomBytes(n).toString('base64url');
const cleanName = (s) => [...String(s ?? '').replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, 14).join('');

export class Room {
  constructor(code, options) {
    this.code = code;
    this.options = options;
    this.people = new Map(); // token -> person
    this.size = 9;
    this.board = BOARDS[9][0].id;
    this.settings = { sheriff: false, selfSave: 'first', nightSeconds: 45 };
    this.seats = Array(9).fill(null); // tokens
    this.game = null;
    this.gameSeats = null;
    this.emptySince = Date.now();
  }

  join(token, send) {
    let person = this.people.get(token);
    if (!person) {
      if (this.people.size >= MAX_PEOPLE) return null;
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
        if (!lobby || !person.name || !Number.isInteger(i) || i < 0 || i >= this.size || this.seats[i]) return;
        const old = this.seats.indexOf(person.token);
        if (old >= 0) this.seats[old] = null;
        this.seats[i] = person.token;
        break;
      }
      case 'stand': {
        const i = this.seats.indexOf(person.token);
        if (lobby && i >= 0) this.seats[i] = null;
        break;
      }
      case 'unseat': host(() => { if (lobby && this.seats[msg.seat - 1]) this.seats[msg.seat - 1] = null; }); break;
      case 'setup': host(() => { if (lobby) this.setup(msg); }); break;
      case 'start': host(() => { if (lobby && this.seats.every(Boolean)) this.start(); }); break;
      case 'next': host(() => { if (this.game && msg.step === this.game.stepId) this.game.next(); }); break;
      case 'lobby': host(() => { this.game?.stop(); this.game = null; this.gameSeats = null; }); break;
      case 'act': {
        const seat = this.game && this.seatOf(person.token);
        if (!seat || !this.game.act(seat, { type: msg.type, target: msg.target, step: msg.step })) return;
        break;
      }
      default: return;
    }
    this.broadcast();
  }

  setup({ size, board, sheriff, selfSave, nightSeconds }) {
    if (SIZES.includes(size) && size !== this.size) {
      // Keep everyone who still fits, and move the others to free seats.
      const extra = this.seats.slice(size).filter(Boolean);
      this.seats = Array.from({ length: size }, (_, i) => this.seats[i] || extra.shift() || null);
      for (const t of extra) { const free = this.seats.indexOf(null); if (free >= 0) this.seats[free] = t; }
      this.size = size;
      this.board = BOARDS[size][0].id;
      this.settings.sheriff = defaultSheriff(size);
    }
    if (BOARDS[this.size].some((b) => b.id === board)) this.board = board;
    if (typeof sheriff === 'boolean') this.settings.sheriff = sheriff;
    if (['first', 'never', 'always'].includes(selfSave)) this.settings.selfSave = selfSave;
    if ([30, 45, 60, 90].includes(nightSeconds)) this.settings.nightSeconds = nightSeconds;
  }

  start() {
    this.gameSeats = [...this.seats];
    this.game = new Game({
      board: findBoard(this.board), settings: { ...this.settings }, speed: this.options.speed,
      seats: this.gameSeats.map((t) => ({ name: this.people.get(t).name })),
      onChange: () => this.broadcast(),
      onSay: (text) => this.sendAll(() => ({ t: 'say', text })),
    });
  }

  sendAll(make) {
    for (const p of this.people.values()) {
      if (!p.sends.size) continue;
      const data = JSON.stringify(make(p));
      for (const send of p.sends) send(data);
    }
  }

  broadcast() { this.sendAll((p) => this.view(p)); }

  view(person) {
    const seats = this.game ? this.gameSeats : this.seats;
    return {
      t: 'state', code: this.code, name: person.name,
      isHost: person.token === this.host, seat: this.seatOf(person.token) || null,
      size: this.size, board: this.board, settings: this.settings,
      seats: seats.map((t) => { const p = this.people.get(t);
        return p ? { name: p.name, online: p.sends.size > 0, host: t === this.host } : null; }),
      standing: [...this.people.values()].filter((p) => p.name && p.sends.size && !seats.includes(p.token)).map((p) => p.name),
      game: this.game?.view(this.seatOf(person.token)) ?? null,
    };
  }
}

export class Rooms {
  constructor(options = {}) { this.options = { speed: 1, ...options }; this.map = new Map(); }
  get(code) { return this.map.get(String(code).toUpperCase()); }
  create() {
    this.sweep();
    if (this.map.size >= MAX_ROOMS) return null;
    let code;
    do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (this.map.has(code));
    const room = new Room(code, this.options);
    this.map.set(code, room);
    return room;
  }
  sweep(now = Date.now()) {
    for (const [code, r] of this.map) {
      if (r.emptySince && now - r.emptySince > EMPTY_MS) { r.game?.stop(); this.map.delete(code); }
    }
  }
}
