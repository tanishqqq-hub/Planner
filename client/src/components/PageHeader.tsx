import type { ReactNode } from 'react';
import { add, dateLabel, today } from '../domain/dates';
import { useDate } from '../app/dateCtx';
import { Icon } from './Icon';

/** Standard page header: title + optional date navigation (prev/date/next/Today) + actions. */
export function PageHeader({
  title,
  showDate = false,
  actions,
  search,
}: {
  title: ReactNode;
  showDate?: boolean;
  actions?: ReactNode;
  search?: ReactNode;
}) {
  const { date, setDate, goToday } = useDate();
  const isToday = date === today();
  return (
    <header className="page-head">
      <h1>{title}</h1>
      {search}
      {showDate ? (
        <>
          <button type="button" className="btn icon" onClick={() => setDate(add(date, -1))} aria-label="Previous day" title="Previous day">
            <Icon name="left" />
          </button>
          <input
            type="date"
            value={date}
            aria-label="Selected date"
            onChange={(e) => e.target.value && setDate(e.target.value)}
          />
          <button type="button" className="btn icon" onClick={() => setDate(add(date, 1))} aria-label="Next day" title="Next day">
            <Icon name="right" />
          </button>
          <button type="button" className={`btn ${isToday ? 'on' : ''}`} onClick={goToday} disabled={isToday}>
            Today
          </button>
        </>
      ) : null}
      {actions}
    </header>
  );
}

export function DateSubtitle({ text }: { text?: string }) {
  const { date } = useDate();
  return <p className="muted" style={{ marginTop: -8, marginBottom: 14 }}>{text ?? dateLabel(date)}</p>;
}
