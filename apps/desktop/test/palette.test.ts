import { expect, test } from 'vitest';
import { COLOURS } from '../src/core/commitments/logos.ts';
import { initials, PALETTE } from '../src/present/palette.ts';

const channels = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];

function withWhite(hex: string): number {
  const [r, g, b] = channels(hex).map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  ) as [number, number, number];
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

function hueAndSaturation(hex: string): [number, number] {
  const [r, g, b] = channels(hex);
  const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)];
  const spread = most - least;
  if (spread === 0) return [0, 0];
  const turn =
    most === r
      ? (g - b) / spread
      : most === g
        ? (b - r) / spread + 2
        : (r - g) / spread + 4;
  return [(turn * 60 + 360) % 360, spread / (1 - Math.abs(most + least - 1))];
}

test.each(COLOURS)('white can be read on %s', (c) => {
  expect(withWhite(PALETTE[c])).toBeGreaterThanOrEqual(3);
});

test.each(COLOURS)('%s could not be taken for an alert', (c) => {
  const [hue, saturation] = hueAndSaturation(PALETTE[c]);
  if (saturation < 0.25) return;
  for (const alert of ['#b3321f', '#f0705a']) {
    const apart = Math.abs(hue - hueAndSaturation(alert)[0]);
    expect(Math.min(apart, 360 - apart)).toBeGreaterThanOrEqual(20);
  }
});

test('every colour is different', () => {
  expect(new Set(Object.values(PALETTE)).size).toBe(COLOURS.length);
});

test.each([
  ['Northbank City Council', 'NC'],
  ['Fernlink', 'F'],
  ['  Marlo   Office ', 'MO'],
  ['', '?'],
  ['  ', '?'],
  ['🧗 Gym', '🧗G'],
])('initials of "%s"', (name, want) => {
  expect(initials(name)).toBe(want);
});
