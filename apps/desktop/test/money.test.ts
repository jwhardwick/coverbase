import { expect, test } from 'vitest';
import { money } from '../src/core/money.ts';

test.each([
  ['$495.10', 49510, 'AUD'],
  ['AUD 169.00', 16900, 'AUD'],
  ['A$29.00', 2900, 'AUD'],
  ['$20.00 USD', 2000, 'USD'],
  ['US$20.00', 2000, 'USD'],
  ['$1,234.50', 123450, 'AUD'],
  ['$69', 6900, 'AUD'],
  ['130', 13000, 'AUD'],
  ['1.234,56 €', 123456, 'EUR'],
  ['1 250,00 €', 125000, 'EUR'],
  ['95 euros', 9500, 'EUR'],
  ['£89.99', 8999, 'GBP'],
  ['¥12,000', 1200000, 'JPY'],
  ['CN¥1,280.00', 128000, 'CNY'],
  ['12,480円', 1248000, 'JPY'],
  ['₹1,25,000.00', 12500000, 'INR'],
  ["CHF 1'234.50", 123450, 'CHF'],
  ['R1 450.00 ZAR', 145000, 'ZAR'],
  ['Rp 1.250.000', 125000000, 'IDR'],
  ['R$ 199,90', 19990, 'BRL'],
  ['-$19.30', -1930, 'AUD'],
  ['(USD 60.00)', -6000, 'USD'],
  ['$495.10 paid annually', 49510, 'AUD'],
  ['AUD 169.00/1 year', 16900, 'AUD'],
  ['-$0.00', 0, 'AUD'],
  ['$10.5', 1050, 'AUD'],
  ['$79.00 a month', 7900, 'AUD'],
])('%s is %i cents %s', (printed, cents, currency) => {
  expect(money(printed)).toEqual({ cents, currency });
});

test.each([
  '',
  'BHD 12.345',
  '0.00042000 BTC',
  '24,500 points',
  'about five hundred',
  '$',
  '20%',
  '2026-03-27',
  '16.03.2026',
  '1.2.3',
  '10..00',
  '1,000,00',
  '12.34,56',
  '1234-567',
  '100-',
  '($10.00',
  '(-$10.00)',
])('%s is not an amount', (printed) => {
  expect(money(printed)).toBeNull();
});
