// Line drawings for the role cards, drawn on a 48 by 48 grid.
const wolf = '<path d="M8 6l7 9h18l7-9 1 19-6 7-7 10h-8l-7-10-6-7z"/><path d="M16 23l5 3M32 23l-5 3M21 36h6l-3 3z"/>';
const crown = '<path d="M15 9l-1-7 6 4 4-5 4 5 6-4-1 7"/>';
const SHAPES = {
  werewolf: wolf,
  wolfKing: `<g transform="translate(4.5 9) scale(.81)">${wolf}</g>${crown}`,
  whiteWolfKing: `<g transform="translate(4.5 9) scale(.81)">${wolf}</g>${crown}<path d="M3 24H0M48 24h-3M6 40l-3 2M42 40l3 2"/>`,
  seer: '<path d="M3 24c6-9 13-13 21-13s15 4 21 13c-6 9-13 13-21 13S9 33 3 24z"/><circle cx="24" cy="24" r="7"/><circle cx="24" cy="24" r="2"/>',
  witch: '<path d="M19 5h10M21 5v12L9 37c-2 4 0 6 4 6h22c4 0 6-2 4-6L27 17V5"/><path d="M14 30h20M20 36h.1M27 34h.1"/>',
  hunter: '<circle cx="24" cy="24" r="14"/><path d="M24 3v13M24 32v13M3 24h13M32 24h13"/>',
  guard: '<path d="M24 4l17 6v12c0 11-7 18-17 22C14 40 7 33 7 22V10z"/><path d="M24 12v24M14 20h20"/>',
  idiot: '<path d="M10 28c-6-4-8-12-4-18 4 2 8 6 10 11 0-8 3-14 8-18 5 4 8 10 8 18 2-5 6-9 10-11 4 6 2 14-4 18z"/><path d="M10 28v6h28v-6M6 10h.1M24 3h.1M42 10h.1M18 41h12"/>',
  knight: '<path d="M41 4L18 27M41 4l-3 9-17 17M41 4l-9 3"/><path d="M10 23l15 15M17 31L6 42"/>',
  villager: '<circle cx="24" cy="15" r="9"/><path d="M7 43c1-11 8-16 17-16s16 5 17 16z"/>',
  merlin: '<path d="M8 37c9 5 23 5 32 0M12 35L21 8l12-3-5 7 8 23"/><path d="M24 19l1.5 3.5L29 24l-3.5 1.5L24 29l-1.5-3.5L19 24l3.5-1.5z"/>',
  percival: '<path d="M12 6h24v8c0 8-5 13-12 13S12 22 12 14z"/><path d="M24 27v11M15 42h18M18 42c0-3 3-4 6-4s6 1 6 4"/>',
  servant: '<path d="M10 22C10 11 16 5 24 5s14 6 14 17v18l-9 3V29l3-5H16l3 5v14l-9-3z"/><path d="M24 5v13"/>',
  assassin: '<path d="M24 45l-5-9V19h10v17zM11 19h26M21 19V8h6v11"/><circle cx="24" cy="5" r="2.5"/><path d="M24 24v12"/>',
  morgana: '<path d="M31 6A19 19 0 1 0 42 32 16 16 0 0 1 31 6z"/><path d="M38 10v8M34 14h8"/>',
  mordred: '<path d="M7 36L4 13l11 9 9-15 9 15 11-9-3 23z"/><path d="M8 42h32M24 24v7"/>',
  oberon: '<path d="M5 15c7-4 13-2 19 2 6-4 12-6 19-2 0 13-5 20-11 20-4 0-6-4-8-4s-4 4-8 4C10 35 5 28 5 15z"/><path d="M12 22c3-1 6 0 7 3M36 22c-3-1-6 0-7 3"/>',
  minion: '<path d="M10 6c0 6 2 9 6 11M38 6c0 6-2 9-6 11"/><path d="M12 24c0-6 5-10 12-10s12 4 12 10c0 9-6 18-12 18S12 33 12 24z"/><path d="M18 25l4 2M30 25l-4 2M20 34h8"/>',
};
export const icon = (role) => `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SHAPES[role]}</svg>`;
