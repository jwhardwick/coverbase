import { mkdirSync, writeFileSync } from 'node:fs';
import { insurancePdfs } from '../seed/pdf-src/insurance.ts';
import { internetPdfs } from '../seed/pdf-src/internet.ts';
import { messPdfs } from '../seed/pdf-src/mess.ts';
import { ratesPdfs } from '../seed/pdf-src/rates.ts';
import { buildPdf } from './pdf.ts';

const out = new URL('../seed/pdf/', import.meta.url);
mkdirSync(out, { recursive: true });
for (const def of [
  ...insurancePdfs,
  ...internetPdfs,
  ...ratesPdfs,
  ...messPdfs,
])
  writeFileSync(new URL(def.file, out), await buildPdf(def));
