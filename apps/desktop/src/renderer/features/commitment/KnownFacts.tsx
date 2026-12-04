import { useState } from 'react';
import type { Commitment } from '../../../core/commitments/build.ts';
import type { Source } from '../../../core/commitments/record.ts';
import { Button } from '../../ui/Button.tsx';
import { Quote } from '../../ui/Quote.tsx';
import styles from './KnownFacts.module.css';

export function KnownFacts({
  c,
  actBy,
}: {
  c: Commitment;
  actBy: string | null;
}) {
  const r = c.record;
  return (
    <section>
      <h2 className={styles.heading}>What is known</h2>
      <dl className={styles.known}>
        <KnownRow
          label="Paid"
          value={
            r.paidBy
              ? r.paidBy.value === 'automatic'
                ? 'Automatically'
                : 'By hand'
              : null
          }
          from={r.paidBy?.from}
        />
        {actBy && <KnownRow label="Last day to act" value={actBy} />}
        <KnownRow
          label="How to stop"
          value={r.stop?.value ?? null}
          from={r.stop?.from}
        />
        <KnownRow
          label="They warn"
          value={r.warning?.value ?? null}
          from={r.warning?.from}
        />
        <KnownRow
          label="Reference"
          value={c.reference?.value ?? null}
          from={c.reference?.from}
        />
        {r.details.map((d) => (
          <KnownRow
            key={d.label}
            label={d.label}
            value={d.value}
            from={d.from}
          />
        ))}
      </dl>
    </section>
  );
}

function KnownRow({
  label,
  value,
  from,
}: {
  label: string;
  value: string | null;
  from?: Source[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.row}>
      <dt>{label}</dt>
      <dd data-selectable="true">
        {value ?? <em>Not found</em>}
        {open &&
          from?.map((s) => (
            <Quote
              key={JSON.stringify(s)}
              source={s}
              className={styles.unfoldQuote}
            />
          ))}
      </dd>
      {from && from.length > 0 && (
        <Button
          variant="link"
          className={styles.toggle}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Hide' : 'Says who?'}
        </Button>
      )}
    </div>
  );
}
