import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { write, writeAll, missing, roleName, roleText, boardName } from '../public/i18n.js';
import { GAMES } from '../public/games.js';

test('Chinese covers every screen text, role and board', () => {
  missing.clear();
  for (const { ROLES, BOARDS, name, about } of Object.values(GAMES)) {
    for (const [id, r] of Object.entries(ROLES)) for (const f of [roleName, roleText]) assert.match(f('zh', id, r), /\p{Script=Han}/u);
    for (const b of Object.values(BOARDS).flat()) assert.match(boardName('zh', b), /\p{Script=Han}/u);
    for (const s of [name, about]) write('zh', [s]);
  }
  const code = ['app.js', 'avalon-view.js'].map((f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8')).join('\n');
  const texts = [...code.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map((m) => m[1].replaceAll("\\'", "'"));
  // Sentences and labels start with a capital letter or hold a {parameter}.
  for (const s of texts.filter((x) => /^[A-Z][a-z]+( |$|[.:?])|\{\w+\}/.test(x))) write('zh', [s]);
  for (const [, s] of code.matchAll(/\bt\('((?:[^'\\]|\\.)+)'/g)) write('zh', [s.replaceAll("\\'", "'")]);
  assert.deepEqual([...missing].filter((s) => s !== 'AbortError'), []);
  assert.deepEqual(code.match(/`[A-Z][a-z]+ [^`]*`/g), null, 'text must go through t()');
  assert.equal(write('zh', ['Last night, {seats} died.', { seats: [3, 7] }]), '昨晚，3号和7号死亡。');
  assert.equal(write('en', ['{seats} are running for sheriff.', { seats: [1, 2, 3] }]), 'Number 1, number 2 and number 3 are running for sheriff.');
  assert.equal(writeAll('zh', ['An old saved sentence.']), 'An old saved sentence.');
});
