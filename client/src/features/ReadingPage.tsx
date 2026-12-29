import { useMemo, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { Bar, Card, Empty, Tabs, useConfirm, useToast } from '../components/ui';
import { Icon } from '../components/Icon';
import { RecordForm, type FieldSpec } from '../components/RecordForm';
import { BarChart } from '../components/charts';
import { useDate } from '../app/dateCtx';
import { add, last, today, type Ymd } from '../domain/dates';
import { removeRecord, saveRecord, uid, useRecords } from '../db/store';
import type { Book, ReadingSession } from '../domain/types';

type Tab = 'books' | 'sessions';

export function ReadingPage() {
  const { date, setDate } = useDate();
  const records = useRecords();
  const { toast } = useToast();
  const { confirm, confirmEl } = useConfirm();
  const [tab, setTab] = useState<Tab>('books');
  const [editingBook, setEditingBook] = useState<{ id?: string } | null>(null);
  const [logging, setLogging] = useState<{ bookId?: string } | null>(null);

  const books = useMemo(() => records.filter((r): r is Book => r.t === 'book'), [records]);
  const sessions = useMemo(() => records.filter((r): r is ReadingSession => r.t === 'reading_session'), [records]);

  const pagesFor = (bookId: string) =>
    sessions.filter((s) => s.book_id === bookId).reduce((n, s) => n + s.pages, 0);

  const bookPct = (b: Book) => {
    if (b.status === 'Completed') return 100;
    const total = (b.pages_before_logging ?? 0) + pagesFor(b.id);
    return b.total_pages > 0 ? Math.min(100, Math.round((total / b.total_pages) * 100)) : 0;
  };

  const finishedYear = books.filter((b) => b.status === 'Completed' && b.completed_on?.startsWith(today().slice(0, 4))).length;
  const totalPages = sessions.reduce((n, s) => n + s.pages, 0);
  const totalMinutes = sessions.reduce((n, s) => n + (s.minutes ?? 0), 0);

  // reading streak: consecutive days back from today with a session
  // (an unlogged today does not break the streak yet)
  let streakDays = 0;
  let cursor = today();
  if (!sessions.some((s) => s.date === cursor)) cursor = add(cursor, -1);
  for (let i = 0; i < 365; i++) {
    if (sessions.some((s) => s.date === cursor)) {
      streakDays++;
      cursor = add(cursor, -1);
    } else break;
  }

  const bookFields: FieldSpec[] = [
    { name: 'title', label: 'Title', required: true, full: true },
    { name: 'author', label: 'Author' },
    { name: 'status', label: 'Status', type: 'select', required: true, options: ['Want to read', 'Reading', 'Completed', 'Abandoned'].map((s) => ({ value: s, label: s })) },
    { name: 'total_pages', label: 'Total pages', type: 'number', required: true, min: 0 },
    { name: 'pages_before_logging', label: 'Pages read before tracking', type: 'number', min: 0, hint: 'Avoids double-counting earlier progress' },
    { name: 'start_date', label: 'Start date', type: 'date' },
    { name: 'completed_on', label: 'Finished on', type: 'date' },
    { name: 'rating', label: 'Rating (1–5)', type: 'number', min: 1, max: 5 },
    { name: 'notes', label: 'Notes', type: 'textarea', full: true },
  ];

  const submitBook = async (id: string | undefined, v: Record<string, string>) => {
    const title = v.title.trim();
    if (!title) return toast('Title is required.', 'err');
    const total = Number(v.total_pages);
    if (!Number.isFinite(total) || total < 0) return toast('Total pages must be a number.', 'err');
    const prev = id ? books.find((b) => b.id === id) : null;
    const status = v.status as Book['status'];
    await saveRecord({
      id: id ?? uid(),
      t: 'book',
      title,
      author: v.author?.trim() || undefined,
      status,
      total_pages: total,
      pages_before_logging: Number(v.pages_before_logging) || 0,
      start_date: v.start_date || undefined,
      completed_on: status === 'Completed' ? v.completed_on || today() : v.completed_on || undefined,
      rating: v.rating ? Number(v.rating) : undefined,
      notes: v.notes?.trim() || undefined,
      created_at: 0,
      updated_at: 0,
      // preserve nothing else — books have no per-date log of their own
    } as Book);
    void prev;
    toast(id ? 'Book updated' : 'Book added', 'ok');
    setEditingBook(null);
  };

  const logFields: FieldSpec[] = [
    { name: 'book_id', label: 'Book', type: 'select', required: true, options: books.map((b) => ({ value: b.id, label: b.title })) },
    { name: 'date', label: 'Date', type: 'date', required: true },
    { name: 'pages', label: 'Pages read', type: 'number', required: true, min: 1 },
    { name: 'minutes', label: 'Minutes', type: 'number', min: 0 },
  ];

  const submitSession = async (v: Record<string, string>) => {
    const pages = Number(v.pages);
    if (!Number.isFinite(pages) || pages <= 0) return toast('Pages must be a positive number.', 'err');
    // guard: same book + date + pages logged twice within a second
    const dup = sessions.some((s) => s.book_id === v.book_id && s.date === v.date && s.pages === pages && Date.now() - s.updated_at < 1500);
    if (dup) return toast('That progress update was already recorded.', 'err');
    await saveRecord({
      id: uid(),
      t: 'reading_session',
      date: v.date,
      book_id: v.book_id,
      pages,
      minutes: v.minutes ? Number(v.minutes) : undefined,
      created_at: 0,
      updated_at: 0,
    } as ReadingSession);
    toast('Reading logged', 'ok');
    setLogging(null);
  };

  const points = last(30).map((d) => {
    const day = sessions.filter((s) => s.date === d);
    return { date: d, value: day.length ? day.reduce((n, s) => n + s.pages, 0) : null };
  });

  return (
    <>
      <PageHeader
        title="Reading"
        actions={
          <>
            <button type="button" className="btn" onClick={() => setEditingBook({})}>
              <Icon name="plus" /> Book
            </button>
            <button type="button" className="btn primary" onClick={() => setLogging({})} disabled={!books.length}>
              <Icon name="plus" /> Log progress
            </button>
          </>
        }
      />
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'books', label: `Books (${books.length})` },
          { value: 'sessions', label: `Sessions (${sessions.length})` },
        ]}
      />
      <div className="grid">
        <Card title={`Finished in ${today().slice(0, 4)}`} icon="flag">
          <div className="big">{finishedYear}</div>
        </Card>
        <Card title="Pages logged" icon="book">
          <div className="big">{totalPages}</div>
          <small>{Math.round((totalMinutes / 60) * 10) / 10} hours across {sessions.length} sessions</small>
        </Card>
        <Card title="Reading streak" icon="fire">
          <div className="big">{streakDays} days</div>
          <small>Consecutive days with a logged session</small>
        </Card>
      </div>

      <Card title="Pages per day — last 30 days" icon="chart">
        <BarChart points={points} title="Pages read" />
      </Card>

      {tab === 'books' ? (
        books.length === 0 ? (
          <Card>
            <Empty icon="book" title="No books yet" hint="Add a book, then log page progress as you read." action={
              <button type="button" className="btn primary sm" onClick={() => setEditingBook({})}>Add book</button>
            } />
          </Card>
        ) : (
          books.map((b) => {
            const pct = bookPct(b);
            const pages = (b.pages_before_logging ?? 0) + pagesFor(b.id);
            return (
              <Card
                key={b.id}
                title={
                  <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    {b.title}
                    <span className={`pill ${b.status === 'Completed' ? 'ok' : b.status === 'Reading' ? 'info' : ''}`}>{b.status}</span>
                    {b.rating ? <span className="pill warn">★ {b.rating}</span> : null}
                  </span>
                }
                actions={
                  <>
                    <button type="button" className="btn sm" onClick={() => setLogging({ bookId: b.id })}>
                      <Icon name="plus" /> Progress
                    </button>
                    <button type="button" className="btn sm" onClick={() => setEditingBook({ id: b.id })}>
                      <Icon name="edit" />
                    </button>
                    <button
                      type="button"
                      className="btn sm danger-btn"
                      aria-label={`Delete ${b.title}`}
                      onClick={async () => {
                        if (await confirm(`Delete “${b.title}” and its reading sessions?`, 'Delete')) {
                          await removeRecord(b.id);
                          for (const s of sessions.filter((x) => x.book_id === b.id)) await removeRecord(s.id);
                          toast('Book deleted', 'ok');
                        }
                      }}
                    >
                      <Icon name="trash" />
                    </button>
                  </>
                }
              >
                <div className="kv">
                  <span>
                    {pages} / {b.total_pages} pages
                  </span>
                  <small>{pct}%{b.author ? ` · ${b.author}` : ''}</small>
                </div>
                <Bar pct={pct} />
                {b.notes ? <p className="muted">{b.notes}</p> : null}
                {sessions.filter((s) => s.book_id === b.id).length ? (
                  <small>
                    Last sessions:{' '}
                    {sessions
                      .filter((s) => s.book_id === b.id)
                      .sort((a, b2) => b2.date.localeCompare(a.date))
                      .slice(0, 3)
                      .map((s) => `${s.date}: +${s.pages}p`)
                      .join(' · ')}
                  </small>
                ) : (
                  <small>No sessions logged yet.</small>
                )}
              </Card>
            );
          })
        )
      ) : (
        <Card title="Reading sessions" icon="list">
          {sessions.length === 0 ? (
            <Empty icon="book" title="No sessions" hint="Log pages as you read to build progress." />
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Book</th>
                  <th className="num">Pages</th>
                  <th className="num">Minutes</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {[...sessions]
                  .sort((a, b) => b.date.localeCompare(a.date))
                  .map((s) => (
                    <tr key={s.id}>
                      <td>
                        <button type="button" className="btn sm ghost" onClick={() => setDate(s.date as Ymd)}>
                          {s.date}
                        </button>
                      </td>
                      <td>{books.find((b) => b.id === s.book_id)?.title ?? 'Unknown book'}</td>
                      <td className="num">{s.pages}</td>
                      <td className="num">{s.minutes ?? '—'}</td>
                      <td className="num">
                        <button
                          type="button"
                          className="btn sm danger-btn"
                          aria-label="Delete session"
                          onClick={async () => {
                            if (await confirm('Delete this reading session? Book progress will decrease.', 'Delete')) {
                              await removeRecord(s.id);
                              toast('Session deleted', 'ok');
                            }
                          }}
                        >
                          <Icon name="trash" />
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      {editingBook ? (
        <RecordForm
          open
          title={editingBook.id ? 'Edit book' : 'Add book'}
          fields={bookFields}
          initial={
            editingBook.id
              ? (() => {
                  const b = books.find((x) => x.id === editingBook.id)!;
                  return {
                    title: b.title,
                    author: b.author ?? '',
                    status: b.status,
                    total_pages: String(b.total_pages),
                    pages_before_logging: String(b.pages_before_logging ?? 0),
                    start_date: b.start_date ?? '',
                    completed_on: b.completed_on ?? '',
                    rating: b.rating ? String(b.rating) : '',
                    notes: b.notes ?? '',
                  };
                })()
              : { status: 'Want to read', total_pages: '', pages_before_logging: '0', start_date: date }
          }
          onClose={() => setEditingBook(null)}
          onSubmit={(v) => submitBook(editingBook.id, v)}
        />
      ) : null}

      {logging ? (
        <RecordForm
          open
          title="Log reading progress"
          fields={logFields}
          initial={{ book_id: logging.bookId ?? books[0]?.id ?? '', date, pages: '', minutes: '' }}
          onClose={() => setLogging(null)}
          onSubmit={submitSession}
        />
      ) : null}
      {confirmEl}
    </>
  );
}
