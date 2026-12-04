import {
  billsOf,
  createEngine,
  pageOf,
  seedFrom,
} from '../src/stories/engine.ts';
import type { Story } from '../src/stories/types.ts';
import { sydney } from '../src/time.ts';
import { World } from '../src/world.ts';
import { mail } from './helpers.ts';

const ME = 'robin.ellery@mailbox.example';

export function driver(stories: Story[]) {
  const world = new World(seedFrom(stories), createEngine(stories));
  let n = 0;
  return {
    world,
    go: (date: string, time?: string) =>
      world.apply({ type: 'advance', at: world.now, to: sydney(date, time) }),
    send: (to: string, text: string, threadId?: string) =>
      world.apply({
        type: 'sendMail',
        at: world.now,
        clientId: `c${n++}`,
        mail: mail('new', world.now, {
          from: ME,
          to: [to],
          text,
          threadId: threadId ?? 'new',
        }),
      }),
    choose: (replyId: string) =>
      world.apply({
        type: 'chooseReply',
        at: world.now,
        scheduledId: world.scheduled().find((s) => s.id.startsWith('reply:'))!
          .id,
        replyId,
      }),
    press: (company: string, button: string) =>
      world.apply({
        type: 'page',
        at: world.now,
        company,
        button,
        formVersion: pageOf(world, stories, company)!.formVersion,
      }),
    page: (company: string) => pageOf(world, stories, company),
    pay: (billId: string) =>
      world.apply({ type: 'payBill', at: world.now, billId }),
    bills: () => billsOf(world, stories),
    setting: (story: string, id: string, option: string) =>
      world.apply({ type: 'setting', at: world.now, story, id, option }),
    inbox: () => world.mails().filter((m) => m.to.includes(ME)),
    charges: (description: string) =>
      world.txns().filter((t) => t.description === description),
  };
}
