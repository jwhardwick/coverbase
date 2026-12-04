import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Choice, ChoiceInput } from '../src/core/commitments/actions.ts';
import type { Kind } from '../src/core/commitments/kinds.ts';
import {
  foundFor,
  give,
  type Icon,
  logoFor,
  picked,
  type SavedLogo,
  type Subject,
} from '../src/core/commitments/logos.ts';
import type { Evidence } from '../src/core/commitments/types.ts';
import { addDays, daysBetween, startOfDay, ZONE } from '../src/core/dates.ts';
import type { Payment } from '../src/core/types.ts';
import { type Board, boardOf, type View } from '../src/core/view.ts';
import { onDay } from '../src/present/format.ts';
import { App } from '../src/renderer/app.tsx';
import { motion } from '../src/renderer/hooks/motion.ts';
import { startPreferences } from '../src/renderer/hooks/preferences.ts';
import type { Bridge } from '../src/shared/ipc.ts';
import { build } from '../test/commitments/grouping.ts';
import '../src/tokens/tokens.css';
import '../src/renderer/styles/base.css';
import './playground.css';
import { KIND } from '../test/commitments/seedKinds.ts';
import stored from './world.json';

const world = stored as unknown as {
  from: string;
  to: string;
  evidence: Evidence[];
  payments: Payment[];
  pairs: { company: string; merchant: string; same: number }[];
};
const pairs = new Map(
  world.pairs.map((p) => [`${p.company}|${p.merchant}`, p.same === 1]),
);
const items = new Map(
  world.evidence.map((e) => [
    e.itemId,
    { title: e.title, from: e.from, at: e.at },
  ]),
);

let day = new URLSearchParams(location.search).get('day') ?? '2026-03-19';
let choices: Choice[] = [];
let saved: SavedLogo[] = [];
let signer: string | null = null;
const ICON: Record<string, Icon> = {
  'Waveform Music': 'music',
  'Ironbark Climbing': 'fitness',
  'Northbank Home Loan': 'bank',
  TrailPing: 'tracker',
  'Brightgrid Energy': 'power',
  'Kelpie Energy': 'power',
  'Pebble Mobile': 'phone',
  Fernlink: 'internet',
  'Northbank City Council': 'council',
  'Tallowwood Insurance': 'insurance',
  'Alder Street Owners': 'home',
};
const namesOf = (s: Subject): string[] => [
  ...world.payments
    .filter((p) => s.payments.includes(p.id))
    .map((p) => p.description),
  ...world.evidence
    .filter((e) => s.items.includes(e.itemId))
    .flatMap((e) =>
      e.facts.flatMap((f) => (f.kind === 'company' ? [f.text] : [])),
    ),
];
const kindOf = (s: Subject): Kind | null =>
  namesOf(s)
    .map((n) => KIND[n])
    .find((k) => k !== undefined) ?? null;
let show: (b: Board) => void = () => {};
let showView: (v: View) => void = () => {};
const same = (id: string) => id;
const nine = () => startOfDay(day, ZONE) + 9 * 3600_000;

function board(): Board {
  const now = nine();
  const payments = world.payments.filter((p) => p.createdAt <= now);
  const built = build({
    evidence: world.evidence.filter((e) => e.at <= now),
    payments,
    choices: choices.filter((c) => c.at <= now),
    same: (c, m) => pairs.get(`${c}|${m}`) ?? null,
    now,
    bankSeenTo: now,
    kind: kindOf,
  });
  for (const l of give(built.commitments, saved, same)) {
    const icon =
      ICON[
        built.commitments.find(
          (c) =>
            c.items.includes(l.anchors[0]!) ||
            c.payments.includes(l.anchors[0]!),
        )!.company
      ];
    saved = [
      ...saved,
      {
        ...l,
        mark: icon ? { type: 'icon', icon } : { type: 'initials' },
        id: saved.length,
      },
    ];
  }
  const logos = Object.fromEntries(
    built.commitments.map((c) => {
      const { colour, mark } = logoFor(c, saved, same)!;
      return [c.id, { colour, mark, found: foundFor(c, saved, same) }];
    }),
  );
  return boardOf(built, now, (id) => items.get(id) ?? null, payments, logos);
}
function refresh() {
  show(board());
  showView({
    time: nine(),
    connected: true,
    lastChecked: nine(),
    modelReachable: true,
    progress: null,
    mail: {
      address: null,
      messages: world.evidence.length,
      lastChecked: nine(),
      failing: false,
    },
    bank: {
      payments: world.payments.length,
      lastChecked: nine(),
      failing: false,
    },
    signer,
    firstRead: {
      done: true,
      mail: world.evidence.length,
      money: world.evidence.length,
      commitments: 0,
      reading: null,
    },
  });
}
const bridge: Bridge = {
  onBoard: (fn) => {
    show = fn;
    refresh();
    return () => {
      if (show === fn) show = () => {};
    };
  },
  onView: (fn) => {
    showView = fn;
    refresh();
    return () => {
      if (showView === fn) showView = () => {};
    };
  },
  onOpen: () => () => {},
  choose(id, choice: ChoiceInput) {
    const c = board().commitments.find((x) => x.id === id);
    if (c)
      choices = [
        ...choices,
        { anchors: [...c.items, ...c.payments], at: nine(), ...choice },
      ];
    refresh();
  },
  send: async () => false,
  check: refresh,
  mark(id, pick) {
    const c = board().commitments.find((x) => x.id === id);
    const logo = c && picked(c, pick, saved, same);
    if (logo) saved = [...saved, { ...logo, id: saved.length }];
    refresh();
  },
  sign(name) {
    signer = name;
    refresh();
  },
  letter: async (id) => ({
    text: [
      ...new Set(
        world.evidence.find((e) => e.itemId === id)?.facts.map((f) => f.quote),
      ),
    ].join('\n\n'),
    files: [],
    missing: null,
  }),
  openFile: async () => 'unreachable',
  openLink: (url) => alert(`In the app this opens ${url}`),
};

const JUMPS: [string, string][] = [
  ['2026-02-02', 'Day one'],
  ['2026-02-26', 'Rates due'],
  ['2026-03-05', 'Renewal arrives'],
  ['2026-03-19', 'Trial deadline'],
  ['2026-03-26', 'Renewal day'],
];

function Controls() {
  const [, again] = useState(0);
  const [slow, setSlow] = useState(false);
  const go = (to: string) => {
    day = to < world.from ? world.from : to > world.to ? world.to : to;
    refresh();
    again((n) => n + 1);
  };
  return (
    <div className="controls">
      <button
        type="button"
        onClick={() => go(addDays(day, -1))}
        aria-label="Day before"
      >
        ‹
      </button>
      <input
        type="range"
        min={0}
        max={daysBetween(world.from, world.to)}
        value={daysBetween(world.from, day)}
        aria-label="Day"
        onPointerUp={(e) => e.currentTarget.blur()}
        onChange={(e) => go(addDays(world.from, Number(e.target.value)))}
      />
      <button
        type="button"
        onClick={() => go(addDays(day, 1))}
        aria-label="Day after"
      >
        ›
      </button>
      <b>{onDay(day)}</b>
      <select
        value={JUMPS.some(([d]) => d === day) ? day : ''}
        onChange={(e) => {
          go(e.target.value);
          e.target.blur();
        }}
      >
        <option value="" disabled>
          Jump to
        </option>
        {JUMPS.map(([d, l]) => (
          <option key={d} value={d}>
            {l}
          </option>
        ))}
      </select>
      <label>
        <input
          type="checkbox"
          checked={slow}
          onChange={() => {
            motion.slow = slow ? 1 : 5;
            setSlow(!slow);
          }}
        />{' '}
        Slow motion
      </label>
      <button
        type="button"
        onClick={() => {
          choices = [];
          location.search = `?day=${day}`;
        }}
      >
        Start over
      </button>
    </div>
  );
}

startPreferences();
createRoot(document.getElementById('root')!).render(<App bridge={bridge} />);
createRoot(document.getElementById('controls')!).render(<Controls />);
