import { useMemo, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { Card, Empty, Tabs, useConfirm, useToast } from '../components/ui';
import { Icon } from '../components/Icon';
import { Heatmap } from '../components/charts';
import { RecordForm, type FieldSpec, type FormValues } from '../components/RecordForm';
import { useDate } from '../app/dateCtx';
import { add, last, today } from '../domain/dates';
import { consistency, habitsForDate, isDoneOn, logValue, nextLogValue, scheduledOn, streak } from '../domain/habits';
import { removeRecord, saveRecord, uid, useRecords } from '../db/store';
import type { Habit, HabitSchedule } from '../domain/types';

type Tab = 'due' | 'all' | 'archived';

export function HabitsPage() {
  const { date, setDate } = useDate();
  const records = useRecords();
  const { toast } = useToast();
  const { confirm, confirmEl } = useConfirm();
  const [tab, setTab] = useState<Tab>('due');
  const [editing, setEditing] = useState<{ id?: string } | null>(null);
  const [filter, setFilter] = useState('');
  const [showHeat, setShowHeat] = useState<string | null>(null);

  const habits = useMemo(() => records.filter((r): r is Habit => r.t === 'habit'), [records]);
  const visible = habits.filter((h) => (tab === 'archived' ? h.archived : !h.archived));
  const filtered = filter ? visible.filter((h) => h.category === filter) : visible;
  const dueToday = habitsForDate(habits, date);
  const categories = [...new Set(habits.map((h) => h.category).filter(Boolean))] as string[];

  const toggle = async (h: Habit) => {
    const cur = logValue(h, date);
    const next = nextLogValue(cur);
    const log = { ...(h.log ?? {}) };
    if (next === '') delete log[date];
    else log[date] = next;
    await saveRecord({ ...h, log } as Habit);
  };

  const setQty = async (h: Habit, raw: string) => {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return;
    const log = { ...(h.log ?? {}) };
    if (n === 0) delete log[date];
    else log[date] = n;
    await saveRecord({ ...h, log } as Habit);
  };

  const remove = async (h: Habit) => {
    if (await confirm(`Delete habit “${h.title}” and all its history? This cannot be undone.`, 'Delete')) {
      await removeRecord(h.id);
      toast('Habit deleted', 'ok');
    }
  };

  const archive = async (h: Habit) => {
    await saveRecord({ ...h, archived: !h.archived } as Habit);
    toast(h.archived ? 'Habit restored' : 'Habit archived — history kept', 'ok');
  };

  const fields: FieldSpec[] = [
    { name: 'title', label: 'Name', required: true, full: true, placeholder: 'e.g. Read 20 pages' },
    { name: 'schedule_kind', label: 'Schedule', type: 'select', required: true, options: [
      { value: 'daily', label: 'Every day' },
      { value: 'weekdays', label: 'Weekdays' },
      { value: 'weekends', label: 'Weekends' },
      { value: 'custom', label: 'Selected weekdays' },
      { value: 'weekly', label: 'Times per week' },
    ] },
    { name: 'days', label: 'Weekdays', type: 'days' },
    { name: 'times', label: 'Times per week', type: 'number', min: 1, max: 7 },
    { name: 'start_date', label: 'Start date', type: 'date', required: true },
    { name: 'category', label: 'Category', placeholder: 'e.g. Health' },
    { name: 'qty_target', label: 'Daily quantity target (optional)', type: 'number', min: 0, hint: 'Leave empty for simple done/skip habits' },
    { name: 'qty_unit', label: 'Quantity unit', placeholder: 'e.g. pages, minutes' },
    { name: 'notes', label: 'Notes', type: 'textarea', full: true },
  ];

  const initial = (id?: string): FormValues => {
    const h = id ? habits.find((x) => x.id === id) : null;
    if (!h) return { schedule_kind: 'daily', start_date: date, days: '1,2,3,4,5', times: '3' };
    const s = h.schedule;
    return {
      title: h.title,
      schedule_kind: s.kind,
      days: s.kind === 'custom' ? s.days.join(',') : '1,2,3,4,5',
      times: s.kind === 'weekly' ? String(s.times) : '3',
      start_date: h.start_date,
      category: h.category ?? '',
      qty_target: h.qty_target != null ? String(h.qty_target) : '',
      qty_unit: h.qty_unit ?? '',
      notes: h.notes ?? '',
    };
  };

  const submit = async (id: string | undefined, v: FormValues) => {
    const title = v.title.trim();
    if (!title) return toast('Habit name cannot be blank.', 'err');
    const kind = v.schedule_kind as HabitSchedule['kind'];
    let schedule: HabitSchedule;
    if (kind === 'custom') {
      const days = (v.days ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
      if (!days.length) return toast('Choose at least one weekday.', 'err');
      schedule = { kind: 'custom', days: days.sort() };
    } else if (kind === 'weekly') {
      const times = Number(v.times);
      if (!Number.isFinite(times) || times < 1 || times > 7) return toast('Times per week must be 1–7.', 'err');
      schedule = { kind: 'weekly', times };
    } else {
      schedule = { kind } as HabitSchedule;
    }
    const prev = id ? habits.find((h) => h.id === id) : null;
    const rec: Habit = {
      id: id ?? uid(),
      t: 'habit',
      title,
      start_date: v.start_date,
      schedule,
      category: v.category?.trim() || undefined,
      qty_target: v.qty_target ? Number(v.qty_target) : undefined,
      qty_unit: v.qty_unit?.trim() || undefined,
      notes: v.notes?.trim() || undefined,
      archived: prev?.archived ?? false,
      // schedule changes never rewrite history
      log: prev?.log ?? {},
      created_at: 0,
      updated_at: 0,
    };
    await saveRecord(rec);
    toast(id ? 'Habit updated — history preserved' : 'Habit created', 'ok');
    setEditing(null);
  };

  const list = tab === 'due' ? dueToday.filter((h) => filtered.includes(h)) : filtered;

  return (
    <>
      <PageHeader
        title="Habits"
        showDate
        actions={
          <button type="button" className="btn primary" onClick={() => setEditing({})}>
            <Icon name="plus" /> New habit
          </button>
        }
      />
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'due', label: `Due ${date === today() ? 'today' : 'this day'} (${dueToday.length})` },
          { value: 'all', label: `All active (${habits.filter((h) => !h.archived).length})` },
          { value: 'archived', label: `Archived (${habits.filter((h) => h.archived).length})` },
        ]}
      />
      {categories.length ? (
        <div className="row tight" style={{ marginBottom: 12 }}>
          <span className="muted">Filter:</span>
          <button type="button" className={`btn sm ${!filter ? 'on' : ''}`} onClick={() => setFilter('')}>
            All
          </button>
          {categories.map((c) => (
            <button key={c} type="button" className={`btn sm ${filter === c ? 'on' : ''}`} onClick={() => setFilter(c)}>
              {c}
            </button>
          ))}
        </div>
      ) : null}

      {list.length === 0 ? (
        <Card>
          <Empty
            icon="repeat"
            title={tab === 'archived' ? 'No archived habits' : 'No habits here'}
            hint={tab === 'due' ? 'Nothing is scheduled for this date.' : 'Create a habit to start building consistency.'}
            action={
              tab !== 'archived' ? (
                <button type="button" className="btn primary sm" onClick={() => setEditing({})}>
                  <Icon name="plus" /> Create habit
                </button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        list.map((h) => {
          const st = streak(h, today());
          const con = consistency(h, 30, today());
          const v = logValue(h, date);
          const done = isDoneOn(h, date);
          const sched = scheduledOn(h, date);
          const qtyMode = h.qty_target != null;
          return (
            <Card
              key={h.id}
              title={
                <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                  <span
                    aria-hidden="true"
                    style={{
                      width: 8, height: 8, borderRadius: '50%',
                      background: done ? 'var(--ac)' : sched ? 'var(--line)' : 'transparent',
                      border: sched ? 'none' : '1px solid var(--line)',
                    }}
                  />
                  {h.title}
                  {h.archived ? <span className="pill">archived</span> : null}
                  {qtyMode ? <span className="pill info">qty</span> : null}
                </span>
              }
              actions={
                <>
                  <span className="pill ok" title="Current streak">
                    <Icon name="fire" size={12} /> {st.current} {st.unit}
                  </span>
                  <span className="pill" title="Best streak">best {st.best}</span>
                  <span className="pill" title="30-day consistency">{con.pct ?? '—'}%</span>
                </>
              }
            >
              <div className="row">
                {sched ? (
                  qtyMode ? (
                    <span className="row tight">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        defaultValue={typeof v === 'number' ? v : ''}
                        placeholder={`${h.qty_target} ${h.qty_unit ?? ''}`}
                        aria-label={`Quantity for ${h.title}`}
                        style={{ width: 120 }}
                        onBlur={(e) => void setQty(h, e.target.value)}
                        key={date + String(v)}
                      />
                      <small>
                        of {h.qty_target} {h.qty_unit ?? ''} · target reached {done ? '✓' : '—'}
                      </small>
                    </span>
                  ) : (
                    <button type="button" className={`btn ${done ? 'on' : ''}`} onClick={() => void toggle(h)}>
                      <Icon name={done ? 'check' : v === 'skip' ? 'x' : 'circle'} />
                      {done ? 'Done' : v === 'skip' ? 'Skipped' : 'Mark done'}
                    </button>
                  )
                ) : (
                  <small>Not scheduled on this date</small>
                )}
                {!qtyMode && sched ? (
                  <button type="button" className="btn sm" onClick={() => void toggle(h)} title="Cycle: done → skip → clear">
                    {v === 'skip' ? 'Unskip' : 'Skip'}
                  </button>
                ) : null}
                <span className="spacer" />
                <button type="button" className="btn sm" onClick={() => setShowHeat(showHeat === h.id ? null : h.id)} aria-expanded={showHeat === h.id}>
                  <Icon name="chart" /> History
                </button>
                <button type="button" className="btn sm" onClick={() => setEditing({ id: h.id })}>
                  <Icon name="edit" /> Edit
                </button>
                <button type="button" className="btn sm" onClick={() => void archive(h)}>
                  <Icon name="archive" /> {h.archived ? 'Restore' : 'Archive'}
                </button>
                <button type="button" className="btn sm danger-btn" onClick={() => void remove(h)} aria-label={`Delete ${h.title}`}>
                  <Icon name="trash" />
                </button>
              </div>
              {h.notes ? <p className="muted">{h.notes}</p> : null}
              {con.missed.length ? (
                <p className="muted">
                  Missed {con.missed.length} of last {con.due} due days — most recent: {con.missed.slice(-3).join(', ')}
                </p>
              ) : null}
              {showHeat === h.id ? (
                <div style={{ marginTop: 8 }}>
                  <small>Last 12 weeks (click a day to jump to it)</small>
                  <Heatmap
                    days={last(84)}
                    isOn={(d) => isDoneOn(h, d)}
                    isSkip={(d) => logValue(h, d) === 'skip'}
                    onPick={(d) => setDate(d)}
                  />
                  <div className="row tight">
                    <small>
                      <i style={{ display: 'inline-block', width: 9, height: 9, background: 'var(--ac-dim)', borderRadius: 2, marginRight: 4 }} />
                      done
                      <i style={{ display: 'inline-block', width: 9, height: 9, background: '#678', borderRadius: 2, margin: '0 4px 0 12px' }} />
                      skipped
                      <i style={{ display: 'inline-block', width: 9, height: 9, background: 'var(--line)', borderRadius: 2, margin: '0 4px 0 12px' }} />
                      missed / not due
                    </small>
                    <button type="button" className="btn sm" onClick={() => setDate(add(date, -7))}>
                      ← prev week
                    </button>
                    <button type="button" className="btn sm" onClick={() => setDate(add(date, 7))}>
                      next week →
                    </button>
                  </div>
                </div>
              ) : null}
            </Card>
          );
        })
      )}

      {editing ? (
        <RecordForm
          open
          title={editing.id ? 'Edit habit' : 'New habit'}
          fields={fields}
          initial={initial(editing.id)}
          onClose={() => setEditing(null)}
          onSubmit={(v) => submit(editing.id, v)}
          dangerAction={
            editing.id ? (
              <button
                type="button"
                className="btn danger-btn"
                onClick={() => {
                  const h = habits.find((x) => x.id === editing.id);
                  if (h) void remove(h).then(() => setEditing(null));
                }}
              >
                <Icon name="trash" /> Delete
              </button>
            ) : undefined
          }
        />
      ) : null}
      {confirmEl}
    </>
  );
}
