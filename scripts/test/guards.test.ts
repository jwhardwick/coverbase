import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { findGuardBreaks } from '../check-guards.ts';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'guards-'));
});
afterEach(() => rmSync(root, { recursive: true }));
function put(file: string, text: string) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}

test.each([
  'Date.now()',
  'new Date()',
  'setTimeout(f, 1)',
  'setInterval(f, 1)',
])('%s is caught outside the clock', (code) => {
  put('core/queue.ts', `const a = 1;\nconst b = ${code};`);
  put('core/clock.ts', `const b = ${code};`);
  expect(findGuardBreaks(root)).toEqual([
    expect.stringMatching(/^core\/queue\.ts:2 /),
  ]);
});

test('formatting a known time is allowed', () => {
  put(
    'core/a.ts',
    'const s = new Date(item.occurredAt).toISOString(); const t = performance.now();',
  );
  expect(findGuardBreaks(root)).toEqual([]);
});

test.each(['simulator', 'Simulated', 'fake', 'mock', 'demo'])(
  'the word %s is caught',
  (word) => {
    put('core/agent.ts', `const prompt = 'this is a ${word}';`);
    expect(findGuardBreaks(root)).toHaveLength(1);
  },
);

test('words that only contain one are allowed', () => {
  put('core/a.ts', 'const a = "democracy";');
  expect(findGuardBreaks(root)).toEqual([]);
});
