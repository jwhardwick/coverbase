import type { Kind } from '../../src/core/commitments/kinds.ts';

export const KIND: Record<string, Kind> = {
  'Northbank Home Loan': 'locked_in',
  'Northbank City Council': 'locked_in',
  'Alder Street Owners': 'locked_in',
  'Tallowwood Insurance': 'free_to_change',
  'Brightgrid Energy': 'free_to_change',
  'Kelpie Energy': 'free_to_change',
  Fernlink: 'free_to_change',
  'Pebble Mobile': 'free_to_change',
  'Waveform Music': 'optional',
  'Ironbark Climbing': 'optional',
  TrailPing: 'optional',
  Framewell: 'optional',
  'Marlo Office': 'optional',
  'Quillon Plus': 'optional',
  'Quillon AI': 'optional',
};
