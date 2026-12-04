import { PERSONA } from './persona.ts';
import { pdf } from './stories/files.ts';
import { offerFiles } from './stories/insurance.ts';
import { htmlOf, letter } from './stories/letter.ts';
import { sydney } from './time.ts';
import {
  type Effect,
  type Mail,
  type Scheduled,
  stableId,
  uuid,
} from './world.ts';

export type Pattern = {
  categories: {
    name: string;
    perMonth: number;
    cents: [number, number];
    merchants: string[];
    income?: boolean;
  }[];
};

const DAY = 24 * 3600_000;
const FROM = sydney('2024-02-01', '00:00');
const START = sydney('2026-02-02', '00:00');
const END = sydney('2026-04-12', '23:00');
const NEW_CARD = sydney('2026-01-12', '00:00');
const HISTORY_MAILS = 2_380;
const WINDOW_MAILS = 1_000;

function chance(seedNumber: number) {
  let a = seedNumber >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    between: (lo: number, hi: number) =>
      lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!,
  };
}
type Chance = ReturnType<typeof chance>;

export function background(
  pattern: Pattern,
  seedNumber: number,
): { history: Effect[]; scheduled: Scheduled[] } {
  const c = chance(seedNumber);
  const history: Effect[] = [];
  const scheduled: Scheduled[] = [];

  const add = (id: string, at: number, title: string, effect: Effect) => {
    if (at < START) history.push(effect);
    else scheduled.push({ id: `bg:${id}`, at, title, moment: false, effect });
  };

  for (const category of pattern.categories)
    payments(category, c, add, scheduled);
  for (let i = 0; i < HISTORY_MAILS; i++)
    addNoise(`h${i}`, FROM + c.next() * (START - FROM - 1), c, add);
  for (let i = 0; i < WINDOW_MAILS; i++)
    addNoise(`w${i}`, START + c.next() * (END - START), c, add);
  for (const [date, time, n] of NEAR_MISSES) {
    const at = sydney(date, time);
    add(`near:${date}`, at, n.subject, {
      kind: 'mail',
      mail: noiseMail(`near:${date}`, at, n),
    });
  }
  for (const { at, mail } of mess())
    add(`mess:${mail.id}`, at, mail.subject, { kind: 'mail', mail });
  return { history, scheduled };
}

type Add = (id: string, at: number, title: string, effect: Effect) => void;

function payments(
  category: Pattern['categories'][number],
  c: Chance,
  add: Add,
  scheduled: Scheduled[],
): void {
  const gap = (30.4 * DAY) / category.perMonth;
  let n = 0;
  for (
    let t = FROM + c.next() * gap;
    t < END;
    t +=
      gap * (category.cents[0] === category.cents[1] ? 1 : 0.6 + c.next() * 0.8)
  ) {
    const at = Math.floor(t);
    const amount = c.between(category.cents[0], category.cents[1]);
    const merchant = c.pick(category.merchants);
    const key = `${category.name}:${n++}`;
    const id = uuid(`bg:${key}`);
    const card = category.income ? null : at < NEW_CARD ? '4417' : '8820';
    const base = {
      id,
      createdAt: at,
      description: merchant,
      cents: category.income ? amount : -amount,
      foreign: null,
      hold: null,
      cardSuffix: card,
    };
    if (at < START || category.income) {
      add(key, at, merchant, {
        kind: 'txn',
        txn: { ...base, status: 'SETTLED', settledAt: at },
      });
    } else {
      add(key, at, merchant, {
        kind: 'txn',
        txn: { ...base, status: 'HELD', settledAt: null },
      });
      scheduled.push({
        id: `bg:${key}:settle`,
        at: at + 2 * DAY,
        title: `${merchant} settles`,
        moment: false,
        effect: { kind: 'settle', txnId: id, cents: -amount },
      });
    }
  }
}

type Noise = { from: string; subject: string; body: string[]; bulk: boolean };

const TOPICS = [
  'gardens',
  'the tram network',
  'sourdough',
  'small museums',
  'night trains',
  'birdwatching',
  'old maps',
  'street trees',
  'typefaces',
  'tide pools',
  'bicycles',
  'radio plays',
] as const;
const ANGLES = [
  'What we got wrong about',
  'A short history of',
  'Five things we love about',
  'The quiet return of',
  'An afternoon with',
  'In praise of',
  'Letters about',
] as const;
const GOODS = [
  'linen sheets',
  'hiking socks',
  'a desk lamp',
  'coffee beans',
  'rain jackets',
  'ceramic mugs',
  'running shoes',
  'notebooks',
  'a bread knife',
  'indoor plants',
] as const;
const OFFERS = [
  '20% off',
  'Final hours:',
  'New in:',
  'Back in stock:',
  'Members only:',
  'Weekend deal:',
] as const;
const PAPERS = [
  ['The Tide Table', 'editor@tidetable.example'],
  ['Slow News Weekly', 'hello@slownews.example'],
  ['Margins', 'post@margins.example'],
  ['Field Notes Daily', 'daily@fieldnotes.example'],
] as const;
const SHOPS = [
  ['Linen Press', 'shop@linenpress.example'],
  ['Hammer & Tin', 'news@hammertin.example'],
  ['Trailhead Outfitters', 'hello@trailhead.example'],
  ['Second Shelf Books', 'books@secondshelf.example'],
  ['Bean & Barrow', 'offers@beanbarrow.example'],
] as const;
const FRIENDS = [
  ['Priya Nand', 'priya@friends.example'],
  ['Tomas Vell', 'tomas@friends.example'],
  ['Jo Aster', 'jo@friends.example'],
] as const;
const PLANS = [
  'Dinner on Friday?',
  'Photos from the weekend',
  'That film you mentioned',
  'Running late, sorry',
  'Book club moved to Tuesday',
  'Can you bring the tent?',
] as const;
const APPS = [
  ['Groupwalk', 'notify@groupwalk.example'],
  ['Pinboard Club', 'updates@pinboardclub.example'],
  ['Ridgeline Maps', 'noreply@ridgeline.example'],
] as const;

function makeNoise(c: Chance): Noise {
  const roll = c.next();
  if (roll < 0.34) {
    const [name, address] = c.pick(PAPERS);
    const topic = c.pick(TOPICS);
    return {
      from: `${name} <${address}>`,
      bulk: true,
      subject: `${c.pick(ANGLES)} ${topic}`,
      body: [
        `This week we are thinking about ${topic}.`,
        `Also inside: ${c.pick(TOPICS)}, ${c.pick(TOPICS)} and your letters.`,
        'You are receiving this because you subscribed.',
      ],
    };
  }
  if (roll < 0.66) {
    const [name, address] = c.pick(SHOPS);
    const goods = c.pick(GOODS);
    const price = c.between(19, 249);
    return {
      from: `${name} <${address}>`,
      bulk: true,
      subject: `${c.pick(OFFERS)} ${goods}`,
      body: [
        `Our favourite ${goods}, now from $${price}.00.`,
        'While stocks last. Unsubscribe at any time.',
      ],
    };
  }
  if (roll < 0.8) {
    const [name, address] = c.pick(APPS);
    return {
      from: `${name} <${address}>`,
      bulk: true,
      subject: `${c.between(2, 9)} new updates on ${name}`,
      body: [
        `Someone replied to your post about ${c.pick(TOPICS)}.`,
        'Change how often you hear from us in settings.',
      ],
    };
  }
  if (roll < 0.9) {
    const [name] = c.pick(SHOPS);
    const order = `N${c.between(10_000, 99_999)}`;
    const step = c.pick([
      'has been packed',
      'is on its way',
      'was delivered',
    ] as const);
    return {
      from: `${name} <orders@parcelpost.example>`,
      bulk: false,
      subject: `Your order ${order} ${step}`,
      body: [
        `Hi ${PERSONA.first},`,
        `Your order ${order} of ${c.pick(GOODS)} ${step}.`,
      ],
    };
  }
  if (roll < 0.96) {
    const [name, address] = c.pick(FRIENDS);
    return {
      from: `${name} <${address}>`,
      bulk: false,
      subject: c.pick(PLANS),
      body: [
        `Hey ${PERSONA.first},`,
        `I was reading about ${c.pick(TOPICS)} and thought of you. Talk soon.`,
      ],
    };
  }
  const merchant = c.pick(['Corner Pantry', 'Greenleaf Markets'] as const);
  return {
    from: `${merchant} <receipts@${merchant.toLowerCase().replace(' ', '')}.example>`,
    bulk: false,
    subject: `Your ${merchant} receipt`,
    body: [
      `Thanks for shopping with us, ${PERSONA.first}.`,
      `Total: $${(c.between(2_800, 14_800) / 100).toFixed(2)}, paid by card.`,
    ],
  };
}

const NEAR_MISSES: [string, string, Noise][] = [
  [
    '2025-05-06',
    '08:00',
    {
      from: 'CompareNest <email@comparenest.example>',
      bulk: true,
      subject: '$734 less: what could your renewal look like?',
      body: [
        'People who compared car insurance with us could have saved.',
        'Compare now.',
      ],
    },
  ],
  [
    '2026-02-11',
    '08:05',
    {
      from: 'Margins <post@margins.example>',
      bulk: true,
      subject: 'The most important internet bill ever?',
      body: [
        'Parliament debates a bill about the internet this week. We explain what it would change.',
      ],
    },
  ],
  [
    '2026-02-19',
    '10:30',
    {
      from: 'Copperline Bank <noreply@copperline.example>',
      bulk: false,
      subject: 'Your savings rate is changing',
      body: [
        `Hi ${PERSONA.first},`,
        'From 1 March 2026 the rate on your Copperline Saver changes from 4.60% to 4.45% a year. You do not need to do anything.',
      ],
    },
  ],
  [
    '2026-03-07',
    '08:00',
    {
      from: 'CompareNest <email@comparenest.example>',
      bulk: true,
      subject: '$412 less: what could your renewal look like?',
      body: ['Contents insurance due? See what others pay.', 'Compare now.'],
    },
  ],
  [
    '2026-03-18',
    '08:10',
    {
      from: 'Slow News Weekly <hello@slownews.example>',
      bulk: true,
      subject: 'Are council rates about to rise?',
      body: [
        'Our reporters look at rates across the state. This is general news.',
      ],
    },
  ],
  [
    '2026-03-31',
    '18:20',
    {
      from: 'Pebble Mobile <hello@pebblemobile.example>',
      bulk: true,
      subject: 'Your renewal bonus: 10 GB on us',
      body: ['Your plan renewed as usual. Here is 10 GB extra, free.'],
    },
  ],
];

function addNoise(key: string, when: number, c: Chance, add: Add): void {
  const at = Math.floor(when);
  const n = makeNoise(c);
  add(`mail:${key}`, at, n.subject, {
    kind: 'mail',
    mail: noiseMail(`bg:${key}`, at, n),
  });
}

function noiseMail(key: string, at: number, n: Noise): Mail {
  const id = stableId(key);
  return {
    id,
    threadId: id,
    at,
    from: n.from,
    to: [PERSONA.email],
    subject: n.subject,
    headers: n.bulk
      ? { 'List-Unsubscribe': `<https://unsubscribe.example/${id}>` }
      : {},
    text: n.body.join('\n\n'),
    html: n.bulk ? htmlOf(n.body) : null,
    attachments: [],
  };
}

function mess(): { at: number; mail: Mail }[] {
  const forwardAt = sydney('2026-03-08', '20:14');
  const scan = (
    date: string,
    from: string,
    subject: string,
    file: string,
  ): { at: number; mail: Mail } => {
    const at = sydney(date, '12:40');
    return {
      at,
      mail: letter(`mess:${file}`, at, from, {
        subject,
        paragraphs: ['Please see attached.'],
        attachments: [pdf(file)],
      }),
    };
  };
  return [
    {
      at: forwardAt,
      mail: letter(
        'mess:forward',
        forwardAt,
        `${PERSONA.full} <r.ellery@oldmail.example>`,
        {
          subject: 'Fwd: Your Tallowwood contents insurance renewal offer',
          paragraphs: [
            '---------- Forwarded message ---------',
            'From: Tallowwood Insurance <service@tallowwood.example>',
            'Your contents cover is due to renew on 27 March 2026.',
          ],
          attachments: offerFiles('tallowwood-2026'),
        },
      ),
    },
    scan(
      '2026-02-18',
      'Alder Street Owners <office@alderowners.example>',
      'Levy notice',
      'scan0031.pdf',
    ),
    scan(
      '2026-02-20',
      'Ridge Plumbing <accounts@ridgeplumbing.example>',
      'Invoice',
      'scan0032.pdf',
    ),
  ];
}
