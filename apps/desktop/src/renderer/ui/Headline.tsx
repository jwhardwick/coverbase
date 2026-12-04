import type { Commitment } from '../../core/commitments/build.ts';
import type { Top } from '../../present/facts.ts';
import { part } from '../hooks/motion.ts';
import styles from './Headline.module.css';

export function Headline({ c, top }: { c: Commitment; top: Top }) {
  return (
    <div
      className={styles.topFact}
      data-good={top.good ?? false}
      data-selectable="true"
    >
      <p
        className={styles.headline}
        data-headline="true"
        data-late={top.late}
        style={part(c.id, 'headline')}
      >
        {top.big}
      </p>
      {top.line && <p className={styles.lineUnder}>{top.line}</p>}
      {top.also.map((t) => (
        <p key={t} className={styles.also}>
          {top.good ? t : `Also: ${t}`}
        </p>
      ))}
    </div>
  );
}
