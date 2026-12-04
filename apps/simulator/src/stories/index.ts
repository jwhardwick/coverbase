import { insurance } from './insurance.ts';
import { internet } from './internet.ts';
import { brightgrid, framewell, quillon } from './light.ts';
import { rates } from './rates.ts';
import { tracker } from './tracker.ts';
import { trial } from './trial.ts';
import type { Story } from './types.ts';

export const stories: Story[] = [
  insurance,
  rates,
  trial,
  tracker,
  internet,
  quillon,
  framewell,
  brightgrid,
];
