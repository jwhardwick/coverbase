import { useEffect, useRef, useState } from 'react';
import type { Commitment } from '../../../core/commitments/build.ts';
import { theCase } from '../../../present/copy.ts';
import { money, onDayYear, paidFrom, today } from '../../../present/format.ts';
import { useBoard } from '../../state/desk.tsx';
import { CheckIcon, ReceivedIcon, SentIcon } from '../../ui/Icons.tsx';
import styles from './ActivityLog.module.css';
import { Mail } from './MailViewer.tsx';

export function ActivityLog({
  c,
  showing,
}: {
  c: Commitment;
  showing: string | null;
}) {
  const board = useBoard();
  const list = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (showing === null) return;
    const at =
      showing &&
      list.current?.querySelector(`[data-id="${CSS.escape(showing)}"]`);
    (at || list.current)?.scrollIntoView({ block: 'start' });
  }, [showing]);

  const mine = new Set(c.letters.filter((l) => l.mine).map((l) => l.itemId));
  const replies = new Set(
    c.letters.filter((l) => !l.mine).map((l) => l.itemId),
  );

  const rows = [
    ...c.payments.flatMap((id) => {
      const p = board.payments[id];
      return p
        ? [
            {
              key: id,
              at: p.at,
              what: p.aud < 0 ? 'Paid' : 'Received',
              text:
                p.aud < 0 ? paidFrom(c.record.paidBy?.value, p.card) : 'Bank',
              title: p.description,
              value: money(p.money),
            },
          ]
        : [];
    }),
    ...[...new Set([...c.items, ...mine, ...replies])].flatMap((id) => {
      const i = board.items[id];
      return i
        ? [
            {
              key: id,
              at: i.at,
              what: mine.has(id)
                ? theCase.sent
                : replies.has(id)
                  ? theCase.reply
                  : i.from
                    ? 'Mail'
                    : 'Document',
              text: i.title,
              title: undefined,
              value: '',
            },
          ]
        : [];
    }),
  ].sort((a, b) => b.at - a.at);

  const count = (n: number, one: string, more: string) =>
    n === 0 ? [] : [`${n} ${n === 1 ? one : more}`];
  const kinds = (what: string) => rows.filter((r) => r.what === what).length;
  const summary = [
    ...count(kinds('Paid'), 'payment', 'payments'),
    ...count(kinds('Mail') + kinds('Document'), 'mail', 'mails'),
    ...count(kinds(theCase.sent), 'letter of yours', 'letters of yours'),
    ...count(kinds(theCase.reply), 'reply', 'replies'),
  ];
  const [open, setOpen] = useState(showing !== null);

  return (
    <details
      ref={list}
      data-everything="true"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className={styles.summary}>
        <h2>Everything so far</h2>
        <small>{summary.join(', ')}</small>
        <span className={styles.toggle}>{open ? 'Hide' : 'Show'}</span>
      </summary>
      <ol data-log="true">
        {rows.map((r) => {
          const line = (
            <>
              <time>{onDayYear(today(r.at))}</time>
              <span className={styles.what} data-what={r.what}>
                {r.what === 'Paid' ? (
                  <CheckIcon />
                ) : r.what === theCase.sent ? (
                  <SentIcon />
                ) : r.what === theCase.reply ? (
                  <ReceivedIcon />
                ) : null}
                {r.what}
              </span>
              <span title={r.title}>{r.text}</span>
              <b>{r.value}</b>
            </>
          );
          const opens =
            r.what !== 'Paid' && r.what !== 'Received' && r.what !== 'Document';
          return (
            <li className={styles.item} key={r.key} data-id={r.key}>
              {opens ? (
                <Mail
                  key={String(r.key === showing)}
                  id={r.key}
                  startOpen={r.key === showing}
                  variant="log"
                >
                  {line}
                </Mail>
              ) : (
                <div className={styles.staticRow}>{line}</div>
              )}
            </li>
          );
        })}
      </ol>
    </details>
  );
}
