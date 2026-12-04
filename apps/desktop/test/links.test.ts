import { expect, test } from 'vitest';
import { loadConfig } from '../src/core/config.ts';
import { resolveLink } from '../src/core/links.ts';

const map = {
  'account.tallowwood.example': 'http://127.0.0.1:4810/pages/tallowwood',
};

test.each([
  [
    'https://account.tallowwood.example/policy?x=1',
    'http://127.0.0.1:4810/pages/tallowwood/policy?x=1',
  ],
  [
    'https://account.tallowwood.example',
    'http://127.0.0.1:4810/pages/tallowwood',
  ],
  ['https://other.example/policy', 'https://other.example/policy'],
  [
    'https://evil.account.tallowwood.example/',
    'https://evil.account.tallowwood.example/',
  ],
])('%s', (from, to) => expect(resolveLink(from, map)).toBe(to));

test.each(['file:///etc/passwd', 'javascript:alert(1)', 'not a link'])(
  'refuses %s',
  (link) => {
    expect(() => resolveLink(link, map)).toThrow('cannot open');
  },
);

test('configuration needs mail and bank, and leaves the clock and links unset by default', () => {
  expect(() => loadConfig({})).toThrow('MAIL_URL');
  const c = loadConfig({
    MAIL_URL: 'http://m/',
    BANK_URL: 'http://b',
    MODEL_URL: 'http://x',
    DATA_DIR: '/d',
    DOCUMENTS_DIR: '/f',
  });
  expect(c).toMatchObject({
    mailUrl: 'http://m',
    clockUrl: null,
    linkMapUrl: null,
  });
});
