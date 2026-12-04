import { type Instant, sydney } from './time.ts';

export type StartingPoint = { id: string; label: string; at: Instant };

const DAY_ONE = sydney('2026-02-02');

export const startingPoints: StartingPoint[] = [
  { id: 'day-one', label: 'Day one', at: DAY_ONE },
  { id: 'rates-due', label: 'Rates due', at: sydney('2026-02-26') },
  { id: 'renewal-arrives', label: 'Renewal arrives', at: sydney('2026-03-04') },
  { id: 'trial-deadline', label: 'Trial deadline', at: sydney('2026-03-19') },
  { id: 'renewal-day', label: 'Renewal day', at: sydney('2026-03-26') },
  { id: 'back-from-holiday', label: 'Back from holiday', at: DAY_ONE },
  { id: 'everything-at-once', label: 'Everything at once', at: DAY_ONE },
];
