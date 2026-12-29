import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '../components/PageHeader';
import { Card, Empty, Tabs } from '../components/ui';
import { Icon } from '../components/Icon';
import { useDate } from '../app/dateCtx';
import {
  add,
  dateLabel,
  monthKey,
  monthMatrix,
  rangeInclusive,
  shortDate,
  today,
  weekStart,
  type Ymd,
} from '../domain/dates';
import { isDone, isOverdue, tasksForDate, buildAgenda } from '../domain/tasks';
import { habitsForDate, isDoneOn, logValue } from '../domain/habits';
import { useRecords, useSettings } from '../db/store';
import type { Activity, FoodLog, FocusSession, Habit, Task, Workout } from '../domain/types';

type View = 'month' | 'week' | 'day' | 'agenda';

const FILTERS = [
  { key: 'tasks', label: 'Tasks' },
  { key: 'activities', label: 'Activities' },
  { key: 'habits', label: 'Habits' },
  { key: 'workouts', label: 'Workouts' },
  { key: 'focus', label: 'Focus' },
  { key: 'nutrition', label: 'Food' },
] as const;
type FilterKey = (typeof FILTERS)[number]['key'];

export function CalendarPage() {
  const { date, setDate, goToday } = useDate();
  const records = useRecords();
  const settings = useSettings();
  const nav = useNavigate();
  const [view, setView] = useState<View>('month');
  const [hidden, setHidden] = useState<Set<FilterKey>>(new Set());

  const tasks = useMemo(() => records.filter((r): r is Task => r.t === 'task'), [records]);
  const activities = useMemo(() => records.filter((r): r is Activity => r.t === 'activity'), [records]);
  const habits = useMemo(() => records.filter((r): r is Habit => r.t === 'habit'), [records]);
  const workouts = useMemo(() => records.filter((r): r is Workout => r.t === 'workout'), [records]);
  const focus = useMemo(() => records.filter((r): r is FocusSession => r.t === 'focus_session'), [records]);
  const foods = useMemo(() => records.filter((r): r is FoodLog => r.t === 'food_log'), [records]);

  const on = (k: FilterKey) => !hidden.has(k);

  const chipsFor = (d: Ymd) => {
    const chips: { text: string; cls: string }[] = [];
    if (on('tasks')) {
      for (const t of tasksForDate(tasks, d)) {
        const done = isDone(t, d) || t.status === 'Done';
        chips.push({ text: (t.start_time ? `${t.start_time} ` : '') + t.title, cls: done ? 'done' : isOverdue(t, today()) ? 'late' : 'plan' });
      }
    }
    if (on('activities')) {
      for (const a of activities.filter((x) => x.date === d)) chips.push({ text: a.title, cls: 'plan' });
    }
    if (on('habits')) {
      const hs = habitsForDate(habits, d);
      const done = hs.filter((h) => isDoneOn(h, d)).length;
      if (hs.length) chips.push({ text: `habits ${done}/${hs.length}`, cls: done === hs.length ? 'done' : '' });
    }
    if (on('workouts')) {
      for (const w of workouts.filter((x) => x.date === d)) chips.push({ text: `🏋 ${w.title}`, cls: 'done' });
    }
    if (on('focus')) {
      const mins = focus.filter((x) => x.date === d && x.kind === 'Focus').reduce((n, x) => n + x.minutes, 0);
      if (mins) chips.push({ text: `focus ${Math.round(mins / 6) / 10}h`, cls: 'plan' });
    }
    if (on('nutrition')) {
      const kcal = foods.filter((x) => x.date === d).reduce((n, x) => n + (x.nutrients.kcal ?? 0), 0);
      if (kcal) chips.push({ text: `${Math.round(kcal)} kcal`, cls: '' });
    }
    return chips.slice(0, 3);
  };

  const month = monthMatrix(date, settings.week_starts);
  const monthLabel = dayOf(date).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  const weekDays = rangeInclusive(weekStart(date, settings.week_starts), add(weekStart(date, settings.week_starts), 6));

  const openDay = (d: Ymd) => {
    setDate(d);
    setView('day');
  };

  const renderMonth = () => (
    <div className="cal" role="grid" aria-label="Month calendar">
      {weekDays.map((d) => (
        <div key={`h${d}`} className="dow" role="columnheader">
          {dayOf(d).toLocaleDateString(undefined, { weekday: 'short' })}
        </div>
      ))}
      {month.weeks.flat().map((d) => {
        const inMonth = monthKey(d) === monthKey(date);
        const chips = chipsFor(d);
        return (
          <button
            key={d}
            type="button"
            role="gridcell"
            className={`cell ${inMonth ? '' : 'out'} ${d === today() ? 'today' : ''} ${d === date ? 'sel' : ''}`}
            onClick={() => openDay(d)}
            aria-label={dateLabel(d)}
          >
            <span className="d">{Number(d.slice(8))}</span>
            <span className="chips">
              {chips.map((c, i) => (
                <span key={i} className={`chip ${c.cls}`}>
                  {c.text}
                </span>
              ))}
            </span>
          </button>
        );
      })}
    </div>
  );

  const renderWeek = () => (
    <div className="cal" role="grid" aria-label="Week calendar" style={{ gridTemplateColumns: 'repeat(7, minmax(0,1fr))' }}>
      {weekDays.map((d) => {
        const chips = chipsFor(d);
        const agenda = buildAgenda(tasks, activities, d);
        return (
          <div key={d} className={`cell ${d === today() ? 'today' : ''} ${d === date ? 'sel' : ''}`} style={{ minHeight: 150, cursor: 'pointer' }} onClick={() => setDate(d)} role="gridcell" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setDate(d)}>
            <button type="button" className="d" style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', color: 'inherit', cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); openDay(d); }}>
              {dayOf(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}
            </button>
            <span className="chips">
              {agenda.slice(0, 5).map((it) => (
                <span key={it.id} className={`chip ${it.done ? 'done' : 'plan'}`}>
                  {it.time ? `${it.time} ` : ''}
                  {it.title}
                </span>
              ))}
              {chips.filter((c) => !c.text.includes('habits')).slice(0, 2).map((c, i) => (
                <span key={`x${i}`} className={`chip ${c.cls}`}>
                  {c.text}
                </span>
              ))}
              {agenda.length > 5 ? <small>+{agenda.length - 5} more</small> : null}
            </span>
          </div>
        );
      })}
    </div>
  );

  const renderDay = () => {
    const agenda = buildAgenda(tasks, activities, date);
    const dayHabits = habitsForDate(habits, date);
    const dayFoods = foods.filter((f) => f.date === date);
    const dayFocus = focus.filter((f) => f.date === date && f.kind === 'Focus');
    const dayWorkouts = workouts.filter((w) => w.date === date);
    return (
      <div className="grid two">
        <Card title={`Agenda — ${dateLabel(date)}`} icon="clock">
          {agenda.length === 0 ? (
            <Empty icon="list" title="Nothing scheduled" hint="Add tasks or activities from the Tasks page." />
          ) : (
            <div className="timeline">
              {agenda.map((it) => (
                <div key={it.id} className={`tl-item ${it.done ? 'ac' : ''}`}>
                  <div className="tl-time">{it.time ?? 'all day'} · {it.kind}</div>
                  <div className="title" style={it.done ? { textDecoration: 'line-through', color: 'var(--dim)' } : undefined}>
                    {it.title}
                  </div>
                </div>
              ))}
            </div>
          )}
          <button type="button" className="btn sm" onClick={() => nav('/tasks')}>
            Open tasks <Icon name="right" />
          </button>
        </Card>
        <div>
          <Card title={`Habits (${dayHabits.filter((h) => isDoneOn(h, date)).length}/${dayHabits.length})`} icon="repeat">
            {dayHabits.length === 0 ? (
              <small>No habits scheduled.</small>
            ) : (
              dayHabits.map((h) => (
                <div key={h.id} className="item">
                  <span className={`grow title ${isDoneOn(h, date) ? '' : ''}`} style={isDoneOn(h, date) ? { color: 'var(--ac)' } : undefined}>
                    {isDoneOn(h, date) ? '✓ ' : ''}
                    {h.title}
                  </span>
                  <span className="pill">{logValue(h, date) === 'skip' ? 'skipped' : isDoneOn(h, date) ? 'done' : 'pending'}</span>
                </div>
              ))
            )}
          </Card>
          <Card title="Logs" icon="db">
            {dayFocus.length ? (
              <div className="kv">
                <span>Focus</span>
                <small>{dayFocus.reduce((n, f) => n + f.minutes, 0)} min</small>
              </div>
            ) : null}
            {dayWorkouts.length ? (
              <div className="kv">
                <span>Workout</span>
                <small>{dayWorkouts.map((w) => w.title).join(', ')}</small>
              </div>
            ) : null}
            {dayFoods.length ? (
              <div className="kv">
                <span>Food</span>
                <small>{dayFoods.length} entries · {Math.round(dayFoods.reduce((n, f) => n + (f.nutrients.kcal ?? 0), 0))} kcal</small>
              </div>
            ) : null}
            {!dayFocus.length && !dayWorkouts.length && !dayFoods.length ? <small>Nothing logged for this date.</small> : null}
          </Card>
        </div>
      </div>
    );
  };

  const renderAgenda = () => {
    const days = rangeInclusive(date, add(date, 30)).filter((d) => {
      const chips = chipsFor(d);
      const agenda = buildAgenda(tasks, activities, d);
      return chips.length || agenda.length;
    });
    if (!days.length) return <Empty icon="cal" title="Nothing scheduled in the next 30 days" hint="Tasks, habits and logs will appear here automatically." />;
    return (
      <div>
        {days.map((d) => (
          <Card key={d} title={dateLabel(d)} icon="cal">
            {buildAgenda(tasks, activities, d).map((it) => (
              <div key={it.id} className="item">
                <span className="tl-time" style={{ width: 70 }}>{it.time ?? 'all day'}</span>
                <span className={`grow title ${it.done ? '' : ''}`} style={it.done ? { textDecoration: 'line-through', color: 'var(--dim)' } : undefined}>
                  {it.title}
                </span>
                <span className="pill">{it.kind}</span>
              </div>
            ))}
            {chipsFor(d)
              .filter((c) => c.text.startsWith('habits') || c.text.includes('kcal') || c.text.includes('focus'))
              .map((c, i) => (
                <div key={i} className="kv">
                  <span className="muted">{c.cls === 'done' ? '✓ ' : ''}{c.text}</span>
                </div>
              ))}
            <button type="button" className="btn sm" onClick={() => openDay(d)} style={{ marginTop: 6 }}>
              Open day
            </button>
          </Card>
        ))}
      </div>
    );
  };

  return (
    <>
      <PageHeader
        title={view === 'month' ? monthLabel : view === 'week' ? `Week of ${shortDate(weekDays[0])}` : view === 'day' ? dateLabel(date) : 'Agenda'}
        actions={
          <>
            <button type="button" className="btn icon" onClick={() => setDate(view === 'month' ? add(date, -30) : view === 'week' ? add(date, -7) : add(date, -1))} aria-label="Previous">
              <Icon name="left" />
            </button>
            <button type="button" className="btn" onClick={goToday}>
              Today
            </button>
            <button type="button" className="btn icon" onClick={() => setDate(view === 'month' ? add(date, 30) : view === 'week' ? add(date, 7) : add(date, 1))} aria-label="Next">
              <Icon name="right" />
            </button>
            <input type="month" value={date.slice(0, 7)} aria-label="Jump to month" onChange={(e) => e.target.value && setDate(`${e.target.value}-01`)} />
          </>
        }
      />
      <Tabs<View>
        value={view}
        onChange={setView}
        options={[
          { value: 'month', label: 'Month' },
          { value: 'week', label: 'Week' },
          { value: 'day', label: 'Day' },
          { value: 'agenda', label: 'Agenda' },
        ]}
      />
      <div className="row tight" style={{ marginBottom: 12 }}>
        <span className="muted">Show:</span>
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            className={`btn sm ${on(f.key) ? 'on' : ''}`}
            aria-pressed={on(f.key)}
            onClick={() =>
              setHidden((s) => {
                const n = new Set(s);
                if (n.has(f.key)) n.delete(f.key);
                else n.add(f.key);
                return n;
              })
            }
          >
            {f.label}
          </button>
        ))}
      </div>
      <div className="card">
        {view === 'month' ? renderMonth() : view === 'week' ? renderWeek() : view === 'day' ? renderDay() : renderAgenda()}
      </div>
      <p className="muted">
        <small>
          Legend: <span className="pill ok">done</span> <span className="pill info">planned</span>{' '}
          <span className="pill hi">overdue</span> — click any date to open its daily view. Records stay on the date they were logged.
        </small>
      </p>
    </>
  );
}

function dayOf(s: Ymd): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}
