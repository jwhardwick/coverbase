import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { readAppearance, saveAppearance } from '../src/core/appearance.ts';

const dir = mkdtempSync(join(tmpdir(), 'appearance-'));
const file = join(dir, 'user', 'appearance.json');
afterEach(() => rmSync(join(dir, 'user'), { recursive: true, force: true }));

test('with nothing saved, the app matches the system', () => {
  expect(readAppearance(file)).toBe('system');
});

test('a choice is read back after a relaunch', () => {
  saveAppearance(file, 'light');
  expect(readAppearance(file)).toBe('light');
  saveAppearance(file, 'dark');
  expect(readAppearance(file)).toBe('dark');
});

test('a file that cannot be read, or holds something else, falls back to the system', () => {
  saveAppearance(file, 'dark');
  writeFileSync(file, '{"appearance":');
  expect(readAppearance(file)).toBe('system');
  writeFileSync(file, '{"appearance":"sepia"}');
  expect(readAppearance(file)).toBe('system');
});
