import { createHash } from 'node:crypto';
import { PERSONA } from '../persona.ts';
import { addBusinessDays, sydney, toBusinessHours } from '../time.ts';
import {
  type Effect,
  type Engine,
  type Mail,
  type Scheduled,
  type Seed,
  stableId,
  uuid,
  type World,
} from '../world.ts';
import { letter } from './letter.ts';
import type {
  Bill,
  Choice,
  Intent,
  PageView,
  Story,
  StoryCtx,
} from './types.ts';

export const STORY_START = sydney('2026-02-02', '00:00');
const CARD = '8820';
const SETTLE_DAYS = 2;

export function seedFrom(
  stories: Story[],
  extra: { history: Effect[]; scheduled: Scheduled[] } = {
    history: [],
    scheduled: [],
  },
): Seed {
  return {
    start: STORY_START,
    history: [...stories.flatMap((s) => s.history()), ...extra.history],
    scheduled: extra.scheduled,
    stories,
  };
}

export function createEngine(stories: Story[]): Engine {
  const byId = (id: string) => stories.find((s) => s.id === id);

  return {
    setup(world) {
      for (const s of stories) {
        world.state[s.id] = { ...s.initial };
        s.setup(contextOf(world, s));
      }
    },

    step(world, storyId, step) {
      const story = byId(storyId);
      if (!story) return;
      const ctx = contextOf(world, story);
      const pending = world.replies.get(step);
      if (!pending) return story.onStep(ctx, step);
      if (pending.plan.chosen === ACKNOWLEDGE)
        ctx.reply(
          pending.mail,
          `Thank you. We have received your message and will be in touch if we need anything else.\n\n${story.company}`,
        );
      else story.onReply(ctx, pending.plan.chosen, pending.mail);
    },

    mail(world, mail) {
      const address = mail.to[0]?.toLowerCase() ?? '';
      const story = stories.find((s) =>
        s.addresses.some((a) => address.includes(a)),
      );
      if (!story) return deliverBounce(world, mail, address);
      const ctx = contextOf(world, story);
      if (story.noReply)
        return ctx.reply(
          mail,
          'This mailbox is not monitored. Please do not reply to this address.',
        );
      const intent = intentOf(mail.text ?? '');
      if (intent === 'keep') withdraw(world, story.id);
      const plan = story.onMail(ctx, mail, intent) ?? {
        rule: 'anything else',
        options: [{ id: ACKNOWLEDGE, label: 'acknowledge' }],
        chosen: ACKNOWLEDGE,
        businessDays: 0,
      };
      const id = `reply:${story.id}:${mail.id}`;
      const at = toBusinessHours(
        addBusinessDays(toBusinessHours(world.now), plan.businessDays),
      );
      world.replies.set(id, { story: story.id, mail, plan });
      world.schedule({
        id,
        at: Math.max(at, world.now + 1),
        title: `${story.company} replies`,
        moment: true,
        effect: { kind: 'story', story: story.id, step: id },
      });
    },

    chooseReply(world, scheduledId, replyId) {
      const pending = world.replies.get(scheduledId);
      if (!pending || !world.scheduled().some((s) => s.id === scheduledId))
        throw new Error('that reply was already sent');
      if (!pending.plan.options.some((o) => o.id === replyId))
        throw new Error('no such reply');
      pending.plan = { ...pending.plan, chosen: replyId };
    },

    page(world, slug, button, formVersion) {
      const story = stories.find((s) => s.slug === slug);
      const view = pageOf(world, stories, slug);
      if (
        !story ||
        !view ||
        view.formVersion !== formVersion ||
        !view.buttons.some((b) => b.id === button)
      ) {
        throw new StalePage();
      }
      world.notice = story.onPage(contextOf(world, story), button).message;
    },

    setting(world, storyId, id, option) {
      const story = byId(storyId);
      const ctx = story && contextOf(world, story);
      const choice = ctx && story.choices?.(ctx).find((c) => c.id === id);
      if (!choice?.options.some((o) => o.id === option))
        throw new Error('no such choice');
      story!.onChoose!(ctx!, id, option);
    },

    payBill(world, billId) {
      const story = stories.find((s) =>
        s.bills?.(contextOf(world, s)).some((b) => b.id === billId),
      );
      if (!story?.onPay) throw new Error('that bill is not waiting to be paid');
      story.onPay(contextOf(world, story), billId);
    },
  };
}

export class StalePage extends Error {
  constructor() {
    super('This page is out of date');
  }
}

const ACKNOWLEDGE = 'acknowledge';

export function pageOf(
  world: World,
  stories: Story[],
  slug: string,
): PageView | null {
  const story = stories.find((s) => s.slug === slug);
  const view = story?.page(contextOf(world, story));
  if (!story || !view) return null;
  const digest = createHash('sha256')
    .update(JSON.stringify([view.buttons, world.state[story.id]]))
    .digest();
  return { ...view, formVersion: digest.readUInt32BE(0) };
}

export function choicesOf(
  world: World,
  stories: Story[],
): (Choice & { story: string; company: string })[] {
  return stories.flatMap((s) =>
    (s.choices?.(contextOf(world, s)) ?? []).map((c) => ({
      ...c,
      story: s.id,
      company: s.company,
    })),
  );
}

export function billsOf(world: World, stories: Story[]): Bill[] {
  return stories.flatMap((s) => s.bills?.(contextOf(world, s)) ?? []);
}

function contextOf(world: World, story: Story): StoryCtx {
  const key = (k: string) => `${story.id}:${k}`;
  const from = `${story.company} <${story.addresses[0]}>`;
  return {
    world,
    get now() {
      return world.now;
    },
    state: world.state[story.id]!,
    mail(k, l) {
      world.deliver({
        kind: 'mail',
        mail: letter(key(k), world.now, l.from ?? from, l),
      });
    },
    reply(to, text) {
      const id = stableId(`answer:${to.id}`);
      world.deliver({
        kind: 'mail',
        mail: {
          id,
          threadId: to.threadId,
          at: world.now,
          from,
          to: [PERSONA.email],
          subject: to.subject.startsWith('Re:')
            ? to.subject
            : `Re: ${to.subject}`,
          headers: {},
          text,
          html: null,
          attachments: [],
        },
      });
    },
    later(step, at, title, moment = false) {
      world.schedule({
        id: key(step),
        at,
        title,
        moment,
        effect: { kind: 'story', story: story.id, step },
      });
    },
    forget(step) {
      world.unschedule(key(step));
    },
    charge(k, cents, over = {}) {
      const id = uuid(key(k));
      world.deliver({
        kind: 'txn',
        txn: {
          id,
          status: 'HELD',
          createdAt: world.now,
          settledAt: null,
          description: story.company,
          cents: -cents,
          foreign: over.foreign ?? null,
          hold: null,
          cardSuffix: CARD,
        },
      });
      world.schedule({
        id: key(`${k}:settle`),
        at: world.now + SETTLE_DAYS * 24 * 3600_000,
        title: `${story.company} payment settles`,
        moment: false,
        effect: {
          kind: 'settle',
          txnId: id,
          cents: -(over.settledCents ?? cents),
          ...(over.settledAs ? { newId: uuid(key(over.settledAs)) } : {}),
        },
      });
    },
    paid(k, cents, description = story.company) {
      world.deliver({
        kind: 'txn',
        txn: {
          id: uuid(key(k)),
          status: 'SETTLED',
          createdAt: world.now,
          settledAt: world.now,
          description,
          cents: -cents,
          foreign: null,
          hold: null,
          cardSuffix: null,
        },
      });
    },
  };
}

function withdraw(world: World, story: string): void {
  for (const [id, r] of world.replies) {
    if (r.story !== story || r.plan.chosen !== 'cancel') continue;
    world.unschedule(id);
    world.replies.delete(id);
  }
}

function deliverBounce(world: World, mail: Mail, address: string): void {
  world.deliver({
    kind: 'mail',
    mail: {
      id: stableId(`bounce:${mail.id}`),
      threadId: mail.threadId,
      at: world.now,
      from: 'Mail Delivery <postmaster@mailbox.example>',
      to: [PERSONA.email],
      subject: 'Delivery failed',
      headers: {},
      text: `Your message to ${address} could not be delivered.`,
      html: null,
      attachments: [],
    },
  });
}

const NOT_CANCEL =
  /\b(don't|do not|not|never|without|rather than|instead of)\b[^.,;?!\n]{0,25}\bcancel\w*/g;

export function intentOf(text: string): Intent {
  const own = text
    .split(/^On .+wrote:$/m)[0]!
    .split('\n')
    .filter((l) => !l.startsWith('>'))
    .join('\n')
    .toLowerCase()
    .replaceAll('’', "'");
  const asked =
    /^\s*(is|are|do|does|what|how|when|why|where|who|(can|could|may|will|would|if) i)\b/;
  const told = (own.match(/[^.?!\n]+[.?!\n]?/g) ?? [])
    .filter((x) => !(x.trim().endsWith('?') && asked.test(x)))
    .join('');
  const meant = told
    .replace(
      /\b(otherwise|unless|or i'll|or i will|if (you|we|it|i) (can't|cannot|can not|aren't|are unable|don't)|if not)\b[^.?!\n]*\bcancel\w*/g,
      ' ',
    )
    .replace(NOT_CANCEL, ' ');
  if (
    /\bcancel(l?ed|l?ing)?\b|\bterminate\b|\brequest\w* (a |the )?cancellation|\bcancellation of\b|\b(do not|don't|not) (auto-?)?renew/.test(
      meant,
    )
  )
    return 'cancel';
  if (
    /\b(match|discount|cheaper|competitive|reduce|lower|better (price|offer|rate|deal)|increased?|price rise)\b/.test(
      own,
    )
  )
    return 'challenge';
  if (told.search(NOT_CANCEL) >= 0) return 'keep';
  if (/\?|^(when|what|why|how|where|who)\b/m.test(own)) return 'question';
  return 'other';
}
