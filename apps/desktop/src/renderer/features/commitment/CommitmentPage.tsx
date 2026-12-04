import { useCallback, useState } from 'react';
import type { Action } from '../../../core/commitments/actions.ts';
import type { Commitment } from '../../../core/commitments/build.ts';
import { topOf } from '../../../present/facts.ts';
import {
  inMonthYear,
  kind,
  money,
  onDay,
  today,
} from '../../../present/format.ts';
import { paymentsOf } from '../../../present/rows.ts';
import { part } from '../../hooks/motion.ts';
import { useBoard } from '../../state/desk.tsx';
import { BackLink } from '../../ui/BackLink.tsx';
import { Headline } from '../../ui/Headline.tsx';
import { EditableLogo } from '../../ui/Logo.tsx';
import { PageLayout } from '../../ui/PageLayout.tsx';
import { QuietState } from '../../ui/QuietState.tsx';
import { QuoteList, sourcesOf } from '../../ui/Quote.tsx';
import { StatusBar } from '../../ui/StatusBar.tsx';
import { ActionBar } from '../inspector/ActionBar.tsx';
import { ActivityLog } from './ActivityLog.tsx';
import { CaseTimeline } from './CaseTimeline.tsx';
import styles from './CommitmentPage.module.css';
import { KnownFacts } from './KnownFacts.tsx';

export function CommitmentPage({
  c,
  onBack,
  showing,
}: {
  c: Commitment;
  onBack: () => void;
  showing: string | null;
}) {
  const board = useBoard();
  const [panelOpen, setPanelOpen] = useState(false);
  const handleOpenChange = useCallback((kind: Action['kind'] | null) => {
    setPanelOpen(kind !== null);
  }, []);

  const r = c.record;
  const actBy = r.lastDay ? onDay(today(r.lastDay.safeUntil - 1)) : null;
  const paid = paymentsOf(board, c).map((p) => p.payment);
  const reference = c.reference ? ` · ${c.reference.value}` : '';

  return (
    <PageLayout className={styles.commitment}>
      <BackLink onBack={onBack} />
      <header className={styles.title}>
        <EditableLogo c={c} size="page" style={part(c.id, 'mark')} />
        <div className={styles.titleMeta}>
          <h1 style={part(c.id, 'name')}>{c.company}</h1>
          <span className={styles.subtitle}>
            {kind(c)}
            {reference}
          </span>
        </div>
        <StatusBar />
      </header>
      <section className={styles.outcome} aria-label="Now">
        <div className={styles.saidNow}>
          <Headline c={c} top={topOf(c, board)} />
          {!c.asked && <QuoteList c={c} sources={sourcesOf(c)} />}
        </div>
        {c.actions.length > 0 ? (
          <ActionBar
            c={c}
            className={panelOpen ? styles.fullSpan : undefined}
            onOpenChange={handleOpenChange}
          />
        ) : (
          r.state !== 'closed' && (
            <p className={styles.none}>Nothing for you to do.</p>
          )
        )}
        <QuietState c={c} className={styles.fullSpan} />
      </section>
      <dl className={styles.summary}>
        {r.next?.amount && (
          <SummaryItem
            label="Next charge"
            value={`${money(r.next.amount)} · ${onDay(r.next.date)}`}
          />
        )}
        {c.about.yearAgo && (
          <SummaryItem label="Last year" value={money(c.about.yearAgo.was)} />
        )}
        {paid.length > 0 && (
          <SummaryItem
            label="Paid so far"
            value={`${money({ cents: -paid.reduce((n, p) => n + p.aud, 0), currency: 'AUD' })} since ${inMonthYear(today(paid[0]!.at))}`}
          />
        )}
        {r.lastDay?.now === 'open' && actBy && (
          <SummaryItem label="Act by" value={actBy} />
        )}
      </dl>
      <CaseTimeline c={c} showing={showing} />
      <KnownFacts c={c} actBy={actBy} />
      <ActivityLog c={c} showing={showing} />
    </PageLayout>
  );
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd data-selectable="true">{value}</dd>
    </div>
  );
}
