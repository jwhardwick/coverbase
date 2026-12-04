import { describe, expect, it } from 'vitest';
import { bankLine, modelLine, searchLine } from '../src/narrate.ts';

const reply = (answer: unknown) =>
  JSON.stringify({
    choices: [{ message: { content: JSON.stringify(answer) } }],
  });

describe('the lines the bridge prints', () => {
  it('says how many emails a skim kept', () => {
    const request = {
      messages: [
        { role: 'system', content: "You skim one household's mail." },
        {
          role: 'user',
          content:
            '1. From Brightwater <bills@brightwater.example> | Your bill | due soon\n2. From Sam <sam@friends.example> | Lunch | see you',
        },
      ],
    };
    expect(modelLine(request, 200, reply({ keep: [1] }), 1234)).toBe(
      'Model: skimmed 2 emails, kept 1 to read in full (1.2s)',
    );
  });

  it('names the email a read was about and what it found', () => {
    const request = {
      messages: [
        { role: 'system', content: "You read one household's mail." },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Today is Monday.\nFrom: Brightwater Energy <bills@brightwater.example>\nSubject: Your December bill\nDate: Monday',
            },
          ],
        },
      ],
    };
    expect(
      modelLine(
        request,
        200,
        reply({ kind: 'bill', company: 'Brightwater Energy' }),
        480,
      ),
    ).toBe(
      'Model: read "Your December bill" from Brightwater Energy: bill, Brightwater Energy (480ms)',
    );
  });

  it('follows the loop: what it searches for, and what it decides', () => {
    const request = {
      messages: [
        { role: 'system', content: 'You decide whether a payee is recurring.' },
        {
          role: 'user',
          content:
            'Today is 2026-12-04.\nPayee on the bank statement: Quillon Plus\nWhy it was picked: two payments.',
        },
      ],
    };
    const calls = (name: string, args: unknown) =>
      JSON.stringify({
        choices: [
          {
            message: {
              tool_calls: [
                { function: { name, arguments: JSON.stringify(args) } },
              ],
            },
          },
        ],
      });
    expect(
      modelLine(request, 200, calls('search_mail', { query: 'Quillon' }), 700),
    ).toBe('Model: Quillon Plus: searches the mail for Quillon (700ms)');
    expect(
      modelLine(
        request,
        200,
        calls('verdict', {
          recurring: true,
          what: 'membership',
          every: 'year',
        }),
        900,
      ),
    ).toBe('Model: Quillon Plus: comes again, membership, every year (900ms)');
  });

  it('says when the model failed', () => {
    expect(modelLine({ messages: [] }, 429, '{}', 50)).toBe(
      'Model: failed with 429 (50ms)',
    );
  });

  it('says what was searched for', () => {
    expect(searchLine('from:kettle.example renew', 3, 900)).toBe(
      'Gmail: searched for from:kettle.example renew, 3 found (900ms)',
    );
  });

  it('counts the payments on a page from Up', () => {
    expect(
      bankLine('/transactions?page[size]=100', { data: [{}, {}] }, 300),
    ).toBe('Up: fetched 2 payments (300ms)');
  });
});
