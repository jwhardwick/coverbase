import type { Instant } from '../time.ts';
import type { Attachment, Effect, Mail, StoryState, World } from '../world.ts';

export type Intent = 'cancel' | 'keep' | 'challenge' | 'question' | 'other';
export type ReplyPlan = {
  rule: string;
  options: { id: string; label: string }[];
  chosen: string;
  businessDays: number;
};
export type Button = { id: string; label: string };
export type PageView = {
  title: string;
  rows: [string, string][];
  warning?: string;
  buttons: Button[];
  formVersion: number;
};
export type Bill = { id: string; label: string; cents: number };

export type Choice = {
  id: string;
  label: string;
  options: { id: string; label: string }[];
  chosen: string;
};

export type Letter = {
  subject: string;
  paragraphs: string[];
  text?: string | null;
  html?: string | null;
  attachments?: Attachment[];
  from?: string;
  headers?: Record<string, string>;
};

export interface StoryCtx {
  readonly world: World;
  readonly now: Instant;
  readonly state: StoryState;
  mail(key: string, letter: Letter): void;
  reply(to: Mail, text: string): void;
  later(step: string, at: Instant, title: string, moment?: boolean): void;
  forget(step: string): void;
  charge(
    key: string,
    cents: number,
    over?: {
      settledCents?: number;
      foreign?: { currency: string; cents: number };
      settledAs?: string;
    },
  ): void;
  paid(key: string, cents: number, description?: string): void;
}

export interface Story {
  id: string;
  company: string;
  slug: string;
  addresses: string[];
  noReply: boolean;
  initial: StoryState;
  history(): Effect[];
  setup(ctx: StoryCtx): void;
  onStep(ctx: StoryCtx, step: string): void;
  onMail(ctx: StoryCtx, mail: Mail, intent: Intent): ReplyPlan | null;
  onReply(ctx: StoryCtx, option: string, to: Mail): void;
  page(ctx: StoryCtx): Omit<PageView, 'formVersion'> | null;
  onPage(ctx: StoryCtx, button: string): { message: string };
  choices?(ctx: StoryCtx): Choice[];
  onChoose?(ctx: StoryCtx, id: string, option: string): void;
  bills?(ctx: StoryCtx): Bill[];
  onPay?(ctx: StoryCtx, billId: string): void;
}
