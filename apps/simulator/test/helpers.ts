import { sydney } from '../src/time.ts';
import type { Mail, Scheduled, Seed, Txn } from '../src/world.ts';

export const START = sydney('2026-02-02', '00:00');

export function mail(id: string, at: number, over: Partial<Mail> = {}): Mail {
  return {
    id,
    threadId: id,
    at,
    from: 'news@paper.example',
    to: ['robin@mailbox.example'],
    subject: id,
    headers: {},
    text: 'hello',
    html: null,
    attachments: [],
    ...over,
  };
}
export function txn(id: string, at: number, over: Partial<Txn> = {}): Txn {
  return {
    id,
    status: 'SETTLED',
    createdAt: at,
    settledAt: at,
    description: 'Grocer',
    cents: -1200,
    foreign: null,
    hold: null,
    cardSuffix: '8820',
    ...over,
  };
}
export function later(
  id: string,
  at: number,
  effect: Scheduled['effect'],
  moment = false,
): Scheduled {
  return { id, at, title: id, moment, effect };
}
export function seed(over: Partial<Seed> = {}): Seed {
  return { start: START, history: [], scheduled: [], stories: [], ...over };
}
