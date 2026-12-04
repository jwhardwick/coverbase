import { expect, test } from 'vitest';
import { htmlToText } from '../src/core/text.ts';

test.each([
  ['a run of <', '<'.repeat(100_000)],
  ['comments never closed', '<!--'.repeat(50_000)],
  ['stray less-than signs', 'a < b '.repeat(40_000)],
  ['styles never closed', '<style>'.repeat(30_000)],
  ['a 5 MB page', '<p>hello there</p>'.repeat(280_000)],
])('%s is turned into text quickly', (_name, html) => {
  const began = performance.now();
  htmlToText(html);
  expect(performance.now() - began).toBeLessThan(500);
});

test.each([
  ['<p>One</p><p>Two<br>Three</p>', 'One\nTwo\nThree'],
  [
    '<style>p{}</style><p>Hi <b>there</b></p><script>x()</script><!-- no -->',
    'Hi there',
  ],
  [
    'Fish &amp; chips &#36;5 &#x27;now&#x27; &euro;',
    "Fish & chips $5 'now' &euro;",
  ],
  ['&#9999999; &#xFFFFFFF; ok', '&#9999999; &#xFFFFFFF; ok'],
  ['5 < 6 and 7 > 3', '5 < 6 and 7 > 3'],
  ['<a href="x>y">link</a>', 'link'],
])('%s', (html, text) => expect(htmlToText(html)).toBe(text));
