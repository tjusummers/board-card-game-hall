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
};
export const icon = (role) => `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SHAPES[role]}</svg>`;
