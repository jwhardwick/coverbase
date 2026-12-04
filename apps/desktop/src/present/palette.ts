import type { Colour } from '../core/commitments/logos.ts';

export const PALETTE: Record<Colour, string> = {
  teal: '#0f8a8a',
  blue: '#2f6fd0',
  plum: '#8e3a86',
  amber: '#b07a08',
  green: '#3d8f3f',
  indigo: '#4a4fc0',
  pink: '#cf4a8b',
  olive: '#7d7f1f',
  violet: '#7c54cf',
  brown: '#86612f',
  forest: '#1f6b4a',
  slate: '#5d6b7c',
};

export function initials(company: string): string {
  return (
    company
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => [...w][0] ?? '')
      .join('') || '?'
  );
}
