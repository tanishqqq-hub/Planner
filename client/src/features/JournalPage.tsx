import { useEffect, useMemo, useRef, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { Card, Empty, useConfirm, useToast } from '../components/ui';
import { Icon } from '../components/Icon';
import { useDate } from '../app/dateCtx';
import { dayLabel, today, type Ymd } from '../domain/dates';
import { removeRecord, saveRecord, uid, useRecords } from '../db/store';
import type { Journal } from '../domain/types';

export function JournalPage() {
  const { date, setDate } = useDate();
  const records = useRecords();
  const { toast } = useToast();
  const { confirm, confirmEl } = useConfirm();
  const [query, setQuery] = useState('');
  const [text, setText] = useState('');
  const [savedState, setSavedState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSaved = useRef('');

  const entries = useMemo(
    () => records.filter((r): r is Journal => r.t === 'journal').sort((a, b) => b.date.localeCompare(a.date)),
    [records],
  );
  const current = entries.find((e) => e.date === date);

  useEffect(() => {
    setText(current?.entry ?? '');
    lastSaved.current = current?.entry ?? '';
    setSavedState(current ? 'saved' : 'idle');
  }, [date, current?.id]);

  const persist = async (value: string, d: Ymd) => {
    if (!value.trim()) {
      // don't store blank entries; delete an existing empty one
      if (current && !current.entry.trim()) await removeRecord(current.id);
      setSavedState('idle');
      return;
    }
    setSavedState('saving');
    try {
      await saveRecord({
        ...(current ?? { id: uid(), t: 'journal' as const, created_at: 0, updated_at: 0 }),
        date: d,
        entry: value,
      } as Journal);
      lastSaved.current = value;
      setSavedState('saved');
    } catch {
      setSavedState('error');
    }
  };

  const onChange = (value: string) => {
    setText(value);
    setSavedState('idle');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void persist(value, date), 900);
  };

  const saveNow = () => {
    if (timer.current) clearTimeout(timer.current);
    void persist(text, date);
  };

  const remove = async (e: Journal) => {
    if (await confirm(`Delete journal entry from ${e.date}?`, 'Delete')) {
      await removeRecord(e.id);
      toast('Entry deleted', 'ok');
      if (e.date === date) setText('');
    }
  };

  const filtered = query
    ? entries.filter((e) => e.entry.toLowerCase().includes(query.toLowerCase()) || e.date.includes(query))
    : entries;

  return (
    <>
      <PageHeader
        title="Journal"
        showDate
        search={
          <input
            className="search"
            type="search"
            placeholder="Search entries…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search journal entries"
          />
        }
      />
      <div className="dash">
        <div className="dash-col">
          <Card
            title={`Entry — ${dayLabel(date)}`}
            icon="pen"
            actions={
              <span className={`pill ${savedState === 'saved' ? 'ok' : savedState === 'error' ? 'hi' : ''}`} aria-live="polite">
                {savedState === 'saving' ? 'Saving…' : savedState === 'saved' ? 'Saved' : savedState === 'error' ? 'Save failed' : current ? 'Saved' : 'Not started'}
              </span>
            }
          >
            <label className="field" style={{ display: 'flex' }}>
              <span className="sr-only" style={{ position: 'absolute', left: -9999 }}>
                Journal entry for {date}
              </span>
              <textarea
                value={text}
                onChange={(e) => onChange(e.target.value)}
                placeholder="Write freely — autosaves as you type for this date only."
                rows={14}
                aria-label={`Journal entry for ${date}`}
              />
            </label>
            <div className="row">
              <button type="button" className="btn primary" onClick={saveNow} disabled={savedState === 'saving'}>
                <Icon name="check" /> Save now
              </button>
              <small>{text.trim().length} characters · history is preserved when you change dates</small>
            </div>
          </Card>
        </div>
        <div className="dash-col">
          <Card
            title={`Entries (${entries.length})`}
            icon="book"
            actions={
              <button type="button" className="btn sm" onClick={() => setDate(today())}>
                Today
              </button>
            }
          >
            {entries.length === 0 ? (
              <Empty icon="pen" title="No entries yet" hint="Your first entry will appear in this list." />
            ) : filtered.length === 0 ? (
              <Empty icon="search" title="No matches" hint={`Nothing contains “${query}”.`} />
            ) : (
              filtered.slice(0, 40).map((e) => (
                <div key={e.id} className={`item ${e.date === date ? '' : ''}`}>
                  <button
                    type="button"
                    className="grow"
                    style={{ background: 'none', border: 0, textAlign: 'left', cursor: 'pointer', padding: 0, color: 'inherit' }}
                    onClick={() => setDate(e.date)}
                  >
                    <div className="title" style={e.date === date ? { color: 'var(--ac)' } : undefined}>
                      {dayLabel(e.date)}
                    </div>
                    <div className="sub">{e.entry.slice(0, 90)}{e.entry.length > 90 ? '…' : ''}</div>
                  </button>
                  <button type="button" className="btn sm danger-btn" onClick={() => void remove(e)} aria-label={`Delete entry ${e.date}`}>
                    <Icon name="trash" />
                  </button>
                </div>
              ))
            )}
          </Card>
        </div>
      </div>
      {confirmEl}
    </>
  );
}
