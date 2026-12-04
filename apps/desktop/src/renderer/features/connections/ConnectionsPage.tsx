import { useEffect, useRef, useState } from 'react';
import { MODELS } from '../../../core/models.ts';
import { letterGoes, modelRow } from '../../../present/copy.ts';
import { clockAt } from '../../../present/format.ts';
import { watchedOf } from '../../../present/state.ts';
import { statusOf } from '../../../present/status.ts';
import { useBoard, useDeskActions, useView } from '../../state/desk.tsx';
import { BackLink } from '../../ui/BackLink.tsx';
import { Button } from '../../ui/Button.tsx';
import { BankIcon, ChipIcon, MailIcon, PencilIcon } from '../../ui/Icons.tsx';
import { PageLayout } from '../../ui/PageLayout.tsx';
import { StatusDot } from '../../ui/StatusDot.tsx';
import styles from './ConnectionsPage.module.css';

const WHY = {
  unreadable: 'could not be read',
  doubtful: 'an amount or date could not be trusted',
  no_date: 'a bill with no date',
  other_sender: 'not from where this company usually writes',
  which_account: 'could belong to more than one account',
};

export function ConnectionsPage({ onBack }: { onBack: () => void }) {
  const board = useBoard();
  const view = useView();
  const { checkNow, sign } = useDeskActions();
  const { now } = board;
  const watched = watchedOf(board);
  const finished = board.commitments.length - watched;
  const { text } = statusOf(view, watched, now);
  const signer = view?.signer ?? null;
  const [name, setName] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const naming = name !== null;

  useEffect(() => {
    if (naming) field.current?.focus();
  }, [naming]);

  const save = () => {
    if (name?.trim()) sign(name.trim());
    setName(null);
  };
  const checked = (t: number | null) =>
    t === null ? 'not checked yet' : `checked ${clockAt(t, now)}`;
  const answerBadge = (on: boolean) => (
    <span className={styles.answer} data-on={on}>
      <StatusDot tone={on ? 'save' : 'alert'} />
      {on ? 'Answering' : 'Not answering'}
    </span>
  );

  const mail = view?.mail;
  const bank = view?.bank;
  const reached =
    !view || view.connected || view.mail.failing || view.bank.failing;

  return (
    <PageLayout>
      <BackLink onBack={onBack} spaced />
      <h1>Connections</h1>
      <p className={styles.summaryLine}>
        {text}. {watched} {watched === 1 ? 'commitment' : 'commitments'} watched
        {finished > 0 ? `, ${finished} finished` : ''}.
      </p>
      <ul className={styles.sources}>
        <li className={styles.sourceRow}>
          <i className={styles.tile}>
            <MailIcon />
          </i>
          <div className={styles.meta}>
            <strong>Mail</strong>
            <small>
              {[
                mail?.address,
                `${mail?.messages ?? 0} messages read`,
                checked(mail?.lastChecked ?? null),
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </div>
          {answerBadge(reached && !(mail?.failing ?? false))}
          <Button onClick={checkNow}>Check now</Button>
        </li>
        <li className={styles.sourceRow}>
          <i className={styles.tile}>
            <BankIcon />
          </i>
          <div className={styles.meta}>
            <strong>Bank</strong>
            <small>
              {[
                `${bank?.payments ?? 0} payments read`,
                checked(bank?.lastChecked ?? null),
              ].join(' · ')}
            </small>
          </div>
          {answerBadge(reached && !(bank?.failing ?? false))}
          <Button onClick={checkNow}>Check now</Button>
        </li>
        <li className={styles.sourceRow}>
          <i className={styles.tile}>
            <ChipIcon />
          </i>
          <div className={styles.meta}>
            <strong>Model</strong>
            <small>{modelRow(MODELS.small)}</small>
          </div>
          {answerBadge(view?.modelReachable ?? true)}
        </li>
        <li className={styles.sourceRow}>
          <i className={styles.tile}>
            <PencilIcon />
          </i>
          <div className={styles.meta}>
            <strong>Your name</strong>
            {name === null ? (
              <small>
                {signer ? letterGoes.signs(signer) : letterGoes.unsigned}
              </small>
            ) : (
              <form
                className={styles.signerForm}
                onSubmit={(e) => {
                  e.preventDefault();
                  save();
                }}
              >
                <input
                  className={styles.signerInput}
                  aria-label={letterGoes.name}
                  value={name}
                  ref={field}
                  onChange={(e) => setName(e.target.value)}
                />
              </form>
            )}
          </div>
          {name === null ? (
            <Button onClick={() => setName(signer ?? '')}>
              {letterGoes.change}
            </Button>
          ) : (
            <Button onClick={save}>{letterGoes.save}</Button>
          )}
        </li>
      </ul>
      {board.needsLook.length > 0 && (
        <>
          <h2 className={styles.needsLookHeading}>Needs a look</h2>
          <ul>
            {board.needsLook.map((n) => (
              <li className={styles.needsLookRow} key={n.itemId + n.why}>
                <strong>{n.title}</strong>
                <span>{WHY[n.why]}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </PageLayout>
  );
}
