import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '../components/PageHeader';
import { Bar, Card, Empty, Ring, useConfirm, useToast } from '../components/ui';
import { Icon } from '../components/Icon';
import { RecordForm, type FormValues } from '../components/RecordForm';
import { useDate } from '../app/dateCtx';
import { add, clockTime, cmp, dateLabel, dayLabel, today, weekStart, type Ymd } from '../domain/dates';
import { buildAgenda, byPriority, completionStats, isDone, isOverdue, tasksForDate, upcomingTasks } from '../domain/tasks';
import { habitsForDate, isDoneOn, logValue, nextLogValue, streak } from '../domain/habits';
import { goalProgress, goalStatus } from '../domain/goals';
import { pctOf, totalsFor } from '../domain/nutrition';
import { dayScore } from '../domain/analytics';
import { saveRecord, uid, useRecords, useSettings } from '../db/store';
import type { Activity, Book, FoodLog, Habit, Journal, ReadingSession, Task, Water, Workout } from '../domain/types';

export function TodayPage() {
  const { date, goToday } = useDate();
  const records = useRecords();
  const settings = useSettings();
  const { toast } = useToast();
  const { confirmEl } = useConfirm();
  const nav = useNavigate();
  const [clock, setClock] = useState(clockTime());
  const [adding, setAdding] = useState<'task' | 'activity' | 'journal' | 'workout' | 'reading' | null>(null);
  const [readingPreset, setReadingPreset] = useState<string | null>(null);
  const [waterCustom, setWaterCustom] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setClock(clockTime()), 1000);
    return () => clearInterval(t);
  }, []);

  const tasks = useMemo(() => records.filter((r): r is Task => r.t === 'task'), [records]);
  const activities = useMemo(() => records.filter((r): r is Activity => r.t === 'activity'), [records]);
  const habits = useMemo(() => records.filter((r): r is Habit => r.t === 'habit'), [records]);
  const waters = useMemo(() => records.filter((r): r is Water => r.t === 'water' && r.date === date), [records, date]);
  const foods = useMemo(() => records.filter((r): r is FoodLog => r.t === 'food_log' && r.date === date), [records, date]);
  const workouts = useMemo(() => records.filter((r): r is Workout => r.t === 'workout' && r.date === date), [records, date]);
  const allWorkouts = useMemo(() => records.filter((r): r is Workout => r.t === 'workout'), [records]);
  const allReading = useMemo(() => records.filter((r): r is ReadingSession => r.t === 'reading_session'), [records]);
  const books = useMemo(() => records.filter((r): r is Book => r.t === 'book'), [records]);
  const readingToday = useMemo(() => allReading.filter((s) => s.date === date).reduce((n, s) => n + s.pages, 0), [allReading, date]);
  const focusMin = useMemo(
    () => records.filter((r): r is import('../domain/types').FocusSession => r.t === 'focus_session' && r.date === date && r.kind === 'Focus').reduce((n, r) => n + r.minutes, 0),
    [records, date],
  );

  const isToday = date === today();
  const score = dayScore(records, settings, date);
  const tStats = completionStats(tasks, date);
  const agenda = buildAgenda(tasks, activities, date);
  const dueHabits = habitsForDate(habits, date);
  const habitsDone = dueHabits.filter((h) => isDoneOn(h, date)).length;
  const waterMl = waters.reduce((n, w) => n + w.amount, 0);
  const nutrition = totalsFor(foods);
  const goals = records.filter((r): r is import('../domain/types').Goal => r.t === 'goal');
  const activeGoals = goals.filter((g) => g.status === 'Active');
  const upcoming = upcomingTasks(tasks, date, 14);
  const priorities = tasksForDate(tasks, date)
    .filter((t) => ['MIT', 'Top3', 'High'].includes(t.priority) && !isDone(t, date))
    .sort(byPriority)
    .slice(0, 5);

  const waterTargetMl = settings.water_unit === 'l' ? settings.water_target * 1000 : settings.water_target;

  const feed = useMemo(() => {
    const items = [...records]
      .filter((r) => r.updated_at && ((r as any).date === date || r.t === 'goal' || r.t === 'book'))
      .sort((a, b) => (b.updated_at ?? 0) - (a.updated_at ?? 0))
      .slice(0, 12);
    return items;
  }, [records, date]);

  const toggleHabit = async (h: Habit) => {
    const next = nextLogValue(logValue(h, date));
    const log = { ...(h.log ?? {}) };
    if (next === '') delete log[date];
    else log[date] = next;
    await saveRecord({ ...h, log } as Habit);
  };

  const addWater = async (amount: number) => {
    if (!Number.isFinite(amount) || amount <= 0) return toast('Enter a positive amount.', 'err');
    // guard against accidental double-clicks: skip if identical entry < 800ms ago
    const recent = waters.filter((w) => w.amount === amount && Date.now() - w.updated_at < 800);
    if (recent.length) return;
    await saveRecord({ id: uid(), t: 'water', date, amount, created_at: 0, updated_at: 0 } as Water);
  };

  const toggleTask = async (t: Task) => {
    const doneMap = { ...(t.done ?? {}) };
    if (doneMap[date]) delete doneMap[date];
    else doneMap[date] = true;
    await saveRecord({ ...t, done: doneMap, status: doneMap[date] ? 'Done' : 'Planned' } as Task);
  };

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  const quickWater = (
    <div className="row tight">
      <button type="button" className="btn" onClick={() => void addWater(250)}>
        <Icon name="drop" /> +250
      </button>
      <button type="button" className="btn" onClick={() => void addWater(settings.bottle_size)}>
        <Icon name="drop" /> +{settings.bottle_size}
      </button>
      <button type="button" className="btn" onClick={() => setWaterCustom(true)}>
        Custom
      </button>
    </div>
  );

  const hidden = new Set(settings.hidden_widgets);
  const order = settings.widgets.filter((w) => !hidden.has(w));

  const widget = (key: string, node: React.ReactNode) => (order.includes(key) ? <div key={key}>{node}</div> : null);

  const progressWidget = (
    <Card title="Daily progress" icon="chart">
      <div className="row" style={{ gap: 18, alignItems: 'center' }}>
        <Ring pct={score.score ?? 0} label={score.score == null ? '—' : `${score.score}%`} sub="score" />
        <div style={{ flex: 1, minWidth: 180 }}>
          {score.parts.map((p) => (
            <div key={p.key}>
              <div className="kv">
                <span>{p.label}</span>
                <small>{p.pct == null ? '—' : `${Math.round(p.pct)}%`}</small>
              </div>
              <Bar pct={p.pct ?? 0} />
            </div>
          ))}
          <small>Score uses only what you actually logged — blank parts are excluded, not scored zero.</small>
        </div>
      </div>
    </Card>
  );

  const agendaWidget = (
    <Card
      title={`Agenda — ${dateLabel(date)}`}
      icon="clock"
      actions={
        <button type="button" className="btn sm" onClick={() => nav('/tasks')}>
          All tasks
        </button>
      }
    >
      {agenda.length === 0 ? (
        <Empty
          icon="list"
          title={isToday ? 'Your day is clear' : 'Nothing planned'}
          hint={isToday ? 'Add your first task or activity to get going.' : 'No records for this date.'}
          action={
            <button type="button" className="btn primary sm" onClick={() => setAdding('task')}>
              <Icon name="plus" /> Add task
            </button>
          }
        />
      ) : (
        <div className="timeline">
          {agenda.slice(0, 10).map((it) => (
            <div key={it.id} className={`tl-item ${it.done ? 'ac' : ''}`}>
              <div className="tl-time">{it.time ?? 'all day'} · {it.kind}</div>
              <div className="title" style={it.done ? { textDecoration: 'line-through', color: 'var(--dim)' } : undefined}>
                {it.kind === 'task' ? (
                  <button type="button" style={{ background: 'none', border: 0, color: 'inherit', padding: 0, cursor: 'pointer', font: 'inherit', textAlign: 'left' }} onClick={() => void toggleTask(it.record as Task)}>
                    {it.done ? '✓ ' : '○ '}
                    {it.title}
                  </button>
                ) : (
                  it.title
                )}
              </div>
              {it.priority && it.priority !== 'Normal' ? <span className="pill">{it.priority}</span> : null}
            </div>
          ))}
          {agenda.length > 10 ? <small className="muted">+{agenda.length - 10} more</small> : null}
        </div>
      )}
    </Card>
  );

  const prioritiesWidget = (
    <Card title="Top priorities" icon="target">
      {priorities.length === 0 ? (
        <small>No high-priority tasks due today.</small>
      ) : (
        priorities.map((t) => (
          <div key={t.id} className="item">
            <button type="button" className="btn icon" onClick={() => void toggleTask(t)} aria-label={`Complete ${t.title}`}>
              <Icon name="circle" />
            </button>
            <span className="grow title">{t.title}</span>
            <span className="pill">{t.priority}</span>
          </div>
        ))
      )}
    </Card>
  );

  const habitsWidget = (
    <Card
      title={`Habits ${habitsDone}/${dueHabits.length}`}
      icon="repeat"
      actions={
        <button type="button" className="btn sm" onClick={() => nav('/habits')}>
          Manage
        </button>
      }
    >
      {dueHabits.length === 0 ? (
        <Empty icon="repeat" title="No habits due" hint="Create habits to build consistency." action={
          <button type="button" className="btn primary sm" onClick={() => nav('/habits')}>New habit</button>
        } />
      ) : (
        dueHabits.slice(0, 8).map((h) => {
          const done = isDoneOn(h, date);
          const st = streak(h, today());
          return (
            <div key={h.id} className="item">
              <button type="button" className={`btn icon ${done ? 'on' : ''}`} onClick={() => void toggleHabit(h)} aria-label={`Toggle ${h.title}`}>
                <Icon name={done ? 'check' : logValue(h, date) === 'skip' ? 'x' : 'circle'} />
              </button>
              <span className={`grow title ${done ? 'done' : ''}`} style={done ? { color: 'var(--ac)' } : undefined}>
                {h.title}
              </span>
              <span className="pill" title="current streak">
                {st.current} {st.unit}
              </span>
            </div>
          );
        })
      )}
      {dueHabits.length > 8 ? <button type="button" className="btn sm" onClick={() => nav('/habits')}>See all {dueHabits.length}</button> : null}
    </Card>
  );

  const trackableBooks = useMemo(
    () =>
      books
        .filter((b) => b.status !== 'Completed' && b.status !== 'Abandoned')
        .sort((a, b) => (a.status === 'Reading' ? 0 : 1) - (b.status === 'Reading' ? 0 : 1)),
    [books],
  );
  const bookPages = (bookId: string) => allReading.filter((s) => s.book_id === bookId).reduce((n, s) => n + s.pages, 0);

  const readingWidget = (
    <Card
      title={`Reading · ${readingToday} pages today`}
      icon="book"
      actions={
        <>
          <button type="button" className="btn sm primary" onClick={() => { setReadingPreset(null); setAdding('reading'); }}>
            <Icon name="plus" /> Log
          </button>
          <button type="button" className="btn sm" onClick={() => nav('/reading')}>
            Library
          </button>
        </>
      }
    >
      {trackableBooks.length === 0 ? (
        <Empty
          icon="book"
          title="No books in progress"
          hint="Add a book, then log pages as you read."
          action={
            <button type="button" className="btn primary sm" onClick={() => nav('/reading')}>
              Open reading
            </button>
          }
        />
      ) : (
        trackableBooks.map((b) => {
          const pages = (b.pages_before_logging ?? 0) + bookPages(b.id);
          const pct = b.total_pages > 0 ? Math.min(100, Math.round((pages / b.total_pages) * 100)) : 0;
          const last = allReading
            .filter((s) => s.book_id === b.id)
            .sort((a, b2) => b2.date.localeCompare(a.date))
            .slice(0, 3);
          return (
            <div key={b.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
              <div className="kv">
                <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <strong>{b.title}</strong>
                  <span className={`pill ${b.status === 'Reading' ? 'info' : ''}`}>{b.status}</span>
                </span>
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => {
                    setReadingPreset(b.id);
                    setAdding('reading');
                  }}
                >
                  <Icon name="plus" /> Progress
                </button>
              </div>
              <div className="kv">
                <span>
                  {pages} / {b.total_pages} pages
                </span>
                <small>
                  {pct}%{b.author ? ` · ${b.author}` : ''}
                </small>
              </div>
              <Bar pct={pct} />
              <small className="muted" style={{ display: 'block', marginTop: 4 }}>
                {last.length ? `Last sessions: ${last.map((s) => `${s.date}: +${s.pages}p`).join(' · ')}` : 'No sessions logged yet.'}
              </small>
            </div>
          );
        })
      )}
    </Card>
  );

  const weekOf = weekStart(date);
  const weekTarget = settings.workout_week_target ?? 3;
  const weekWorkouts = allWorkouts.filter((w) => cmp(w.date, weekOf) >= 0 && cmp(w.date, date) <= 0);
  const weekMinutes = weekWorkouts.reduce((n, w) => n + (w.duration_min ?? 0), 0);
  const weekBars = [3, 2, 1, 0].map((back) => {
    const ws = add(weekOf, -7 * back);
    const we = add(ws, 6);
    const n = allWorkouts.filter((w) => cmp(w.date, ws) >= 0 && cmp(w.date, we) <= 0).length;
    return { ws, n };
  });
  const maxWeek = Math.max(1, ...weekBars.map((w) => w.n));
  const recentWorkouts = [...allWorkouts]
    .sort((a, b) => cmp(b.date, a.date) || b.updated_at - a.updated_at)
    .slice(0, 4);

  const workoutsWidget = (
    <Card
      title={`Workouts · ${weekWorkouts.length} this week`}
      icon="dumbbell"
      actions={
        <button type="button" className="btn sm" onClick={() => setAdding('workout')}>
          Log
        </button>
      }
    >
      <div className="kv">
        <span>This week</span>
        <small>
          {weekWorkouts.length} / {weekTarget} sessions
        </small>
      </div>
      <Bar pct={pctOf(weekWorkouts.length, weekTarget)} tall />
      <div className="row" style={{ gap: 14, margin: '8px 0' }}>
        <span className="pill">{weekMinutes} min this week</span>
        <span className="pill">{workouts.length} today</span>
        <span className="pill">
          {weekTarget > 0 ? Math.max(0, weekTarget - weekWorkouts.length) : 0} to go
        </span>
      </div>
      <div className="row" style={{ alignItems: 'flex-end', gap: 6, height: 56, marginBottom: 6 }}>
        {weekBars.map((w) => (
          <div key={w.ws} style={{ flex: 1, textAlign: 'center' }} title={`Week of ${dateLabel(w.ws)}`}>
            <div
              style={{
                height: Math.max(4, Math.round((w.n / maxWeek) * 44)),
                background: w.n ? 'var(--ac)' : 'var(--line)',
                borderRadius: 3,
              }}
            />
            <small className="muted">{w.n}</small>
          </div>
        ))}
      </div>
      <small className="muted">Sessions per week — last 4 weeks</small>
      {recentWorkouts.length === 0 ? (
        <small style={{ display: 'block', marginTop: 8 }}>No workouts logged yet.</small>
      ) : (
        <div style={{ marginTop: 8 }}>
          {recentWorkouts.map((w) => (
            <div key={w.id} className="kv" style={{ padding: '3px 0', borderBottom: '1px solid var(--line)' }}>
              <span>
                {w.title} <span className="pill">{w.type}</span>
              </span>
              <small>
                {w.date} {w.duration_min ? `· ${w.duration_min} min` : ''}
              </small>
            </div>
          ))}
        </div>
      )}
      <button type="button" className="btn sm" onClick={() => nav('/fitness')} style={{ marginTop: 6 }}>
        Fitness
      </button>
    </Card>
  );

  const goalsWidget = (
    <Card
      title="Active goals"
      icon="flag"
      actions={
        <button type="button" className="btn sm" onClick={() => nav('/goals')}>
          All
        </button>
      }
    >
      {activeGoals.length === 0 ? (
        <small>No active goals. Set one to track progress over time.</small>
      ) : (
        activeGoals.slice(0, 4).map((g) => {
          const pct = goalProgress(g);
          const st = goalStatus(g, today());
          return (
            <div key={g.id} style={{ marginBottom: 8 }}>
              <div className="kv">
                <span>{g.title}</span>
                <small>
                  {pct}% · {st.label}
                </small>
              </div>
              <Bar pct={pct} danger={st.label === 'Overdue'} warn={st.label === 'At risk'} />
            </div>
          );
        })
      )}
    </Card>
  );

  const upcomingWidget = (
    <Card title="Upcoming & deadlines" icon="cal">
      {upcoming.length === 0 ? (
        <small>Nothing due in the next 14 days.</small>
      ) : (
        upcoming.slice(0, 8).map((t) => {
          const late = isOverdue(t, today());
          return (
            <div key={t.id} className="kv" style={{ padding: '4px 0', borderBottom: '1px solid var(--line)' }}>
              <span>
                {t.title} {late ? <span className="pill hi">overdue</span> : null}
              </span>
              <small>{t.deadline ?? t.date}</small>
            </div>
          );
        })
      )}
    </Card>
  );

  const waterWidget = (
    <Card title={`Water ${waterMl} / ${waterTargetMl} ml`} icon="drop">
      <Bar pct={pctOf(waterMl, waterTargetMl)} tall />
      <div className="kv">
        <small>{Math.max(0, waterTargetMl - waterMl)} ml remaining</small>
        <small>{waters.length} entries</small>
      </div>
      {quickWater}
      <button type="button" className="btn sm" onClick={() => nav('/water')} style={{ marginTop: 6 }}>
        History
      </button>
    </Card>
  );

  const nutritionWidget = (
    <Card
      title="Nutrition"
      icon="food"
      actions={
        <button type="button" className="btn sm primary" onClick={() => nav('/nutrition')}>
          Log food
        </button>
      }
    >
      {nutrition.count === 0 ? (
        <Empty icon="food" title="No food logged" hint="Search real foods and log portions in grams." action={
          <button type="button" className="btn primary sm" onClick={() => nav('/nutrition')}>Open diary</button>
        } />
      ) : (
        <>
          <div className="kv">
            <span>Energy</span>
            <small>
              {nutrition.kcal == null ? '—' : Math.round(nutrition.kcal)} / {settings.nutrition.kcal} kcal
            </small>
          </div>
          <Bar pct={pctOf(nutrition.kcal, settings.nutrition.kcal)} tall />
          <div className="row tight">
            <span className="pill">P {nutrition.protein_g ?? '—'}g</span>
            <span className="pill">C {nutrition.carbs_g ?? '—'}g</span>
            <span className="pill">F {nutrition.fat_g ?? '—'}g</span>
          </div>
          <small>
            {nutrition.count} entries · macros vs {settings.nutrition.protein_g}/{settings.nutrition.carbs_g}/{settings.nutrition.fat_g} g
          </small>
        </>
      )}
    </Card>
  );

  const summaryWidget = (
    <Card title="At a glance" icon="chart">
      <div className="kv"><span>Tasks</span><small>{tStats.done}/{tStats.total} done</small></div>
      <div className="kv"><span>Habits</span><small>{habitsDone}/{dueHabits.length} complete</small></div>
      <div className="kv"><span>Focus</span><small>{Math.round(focusMin / 6) / 10} h</small></div>
      <div className="kv"><span>Workout</span><small>{workouts.length ? workouts.map((w) => w.title).join(', ') : 'not logged'}</small></div>
      <div className="kv"><span>Water</span><small>{waterMl} ml</small></div>
      <div className="kv"><span>Nutrition</span><small>{nutrition.kcal == null ? '—' : Math.round(nutrition.kcal) + ' kcal'}</small></div>
    </Card>
  );

  const feedWidget = (
    <Card title="Recent activity" icon="clock">
      {feed.length === 0 ? (
        <small>Your edits and logs will show up here with timestamps.</small>
      ) : (
        <div className="timeline">
          {feed.map((r) => (
            <div key={r.id} className="tl-item">
              <div className="tl-time">
                {new Date(r.updated_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })} · {labelFor(r.t)}
              </div>
              <div>{titleFor(r)}</div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );

  return (
    <>
      <PageHeader
        title={`${greeting}${settings.name ? `, ${settings.name}` : ''}`}
        showDate
        actions={
          <span className="pill info" aria-live="off">
            <Icon name="clock" size={12} /> {clock}
          </span>
        }
      />
      <p className="muted" style={{ marginTop: -8, marginBottom: 12 }}>
        {dateLabel(date)} {isToday ? '· today' : `· ${dayLabel(date, today())}`}
      </p>

      <div className="row quick" style={{ marginBottom: 14 }}>
        <button type="button" className="btn primary" onClick={() => setAdding('task')}>
          <Icon name="plus" /> Task
        </button>
        <button type="button" className="btn" onClick={() => setAdding('activity')}>
          <Icon name="plus" /> Activity
        </button>
        <button type="button" className="btn" onClick={() => nav('/nutrition')}>
          <Icon name="food" /> Food
        </button>
        <button type="button" className="btn" onClick={() => nav('/water')}>
          <Icon name="drop" /> Water
        </button>
        <button type="button" className="btn" onClick={() => setAdding('workout')}>
          <Icon name="dumbbell" /> Workout
        </button>
        <button type="button" className="btn" onClick={() => setAdding('reading')}>
          <Icon name="book" /> Reading
        </button>
        <button type="button" className="btn" onClick={() => setAdding('journal')}>
          <Icon name="pen" /> Journal
        </button>
        <button type="button" className="btn" onClick={() => nav('/focus')}>
          <Icon name="play" /> Focus
        </button>
        {!isToday ? (
          <button type="button" className="btn" onClick={goToday}>
            Back to today
          </button>
        ) : null}
      </div>

      <div className="dash">
        <div className="dash-col">
          {widget('progress', progressWidget)}
          {widget('agenda', agendaWidget)}
          {widget('priorities', prioritiesWidget)}
          {widget('habits', habitsWidget)}
          {widget('reading', readingWidget)}
        </div>
        <div className="dash-col">
          {widget('summary', summaryWidget)}
          {widget('workouts', workoutsWidget)}
          {widget('water', waterWidget)}
          {widget('nutrition', nutritionWidget)}
          {widget('goals', goalsWidget)}
          {widget('upcoming', upcomingWidget)}
          {widget('feed', feedWidget)}
        </div>
      </div>

      {adding ? (
        <QuickAddDialog
          kind={adding}
          date={date}
          presetBookId={adding === 'reading' ? (readingPreset ?? undefined) : undefined}
          onClose={() => {
            setAdding(null);
            setReadingPreset(null);
          }}
          onSaved={(msg) => {
            toast(msg, 'ok');
            setAdding(null);
          }}
        />
      ) : null}

      {waterCustom ? (
        <RecordForm
          open
          title="Add water"
          fields={[
            { name: 'amount', label: `Amount (${settings.water_unit})`, type: 'number', required: true, min: 1, step: 10 },
          ]}
          initial={{ amount: '' }}
          onClose={() => setWaterCustom(false)}
          onSubmit={async (v) => {
            const n = Number(v.amount);
            if (!Number.isFinite(n) || n <= 0) return toast('Enter a positive amount.', 'err');
            const ml = settings.water_unit === 'l' ? n * 1000 : n;
            await addWater(ml);
            setWaterCustom(false);
            toast('Water logged', 'ok');
          }}
        />
      ) : null}
      {confirmEl}
    </>
  );
}

function labelFor(t: string): string {
  const map: Record<string, string> = {
    task: 'task',
    activity: 'activity',
    habit: 'habit',
    goal: 'goal',
    food_log: 'food',
    water: 'water',
    sleep: 'sleep',
    workout: 'workout',
    focus_session: 'focus',
    reading_session: 'reading',
    journal: 'journal',
    book: 'book',
    body: 'body',
  };
  return map[t] ?? t;
}

function titleFor(r: { t: string; title?: string; date?: string; amount?: number; entry?: string }): string {
  if (r.title) return r.title;
  if (r.t === 'water') return `+${r.amount} ml water`;
  if (r.t === 'journal') return (r.entry ?? '').slice(0, 60) || 'Journal entry';
  if (r.date) return `${labelFor(r.t)} · ${r.date}`;
  return labelFor(r.t);
}

function QuickAddDialog({
  kind,
  date,
  presetBookId,
  onClose,
  onSaved,
}: {
  kind: 'task' | 'activity' | 'journal' | 'workout' | 'reading';
  date: Ymd;
  presetBookId?: string;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const records = useRecords();
  const books = useMemo(
    () => records.filter((r): r is Book => r.t === 'book' && r.status !== 'Completed' && r.status !== 'Abandoned'),
    [records],
  );

  const submit = async (v: FormValues) => {
    const title = (v.title ?? '').trim();
    if (kind === 'reading') {
      const bookId = (v.book_id ?? '').trim();
      const pages = Number(v.pages);
      const minutes = v.minutes ? Number(v.minutes) : undefined;
      if (!bookId) throw new Error('Choose a book — add one in Reading first if your library is empty.');
      if (!Number.isFinite(pages) || pages <= 0) throw new Error('Pages read must be a positive number.');
      if (minutes !== undefined && (!Number.isFinite(minutes) || minutes < 0)) throw new Error('Minutes cannot be negative.');
      await saveRecord({
        id: uid(),
        t: 'reading_session',
        date,
        book_id: bookId,
        pages,
        minutes,
        created_at: 0,
        updated_at: 0,
      } as ReadingSession);
      onSaved('Reading logged');
      return;
    }
    if (kind === 'journal') {
      const entry = (v.entry ?? '').trim();
      if (!entry) throw new Error('Journal entry cannot be blank.');
      const existing = (await import('../db/store')).getState().records.find(
        (r) => r.t === 'journal' && r.date === date,
      ) as Journal | undefined;
      await saveRecord({
        ...(existing ?? { id: uid(), t: 'journal' as const, created_at: 0, updated_at: 0 }),
        date,
        entry,
      } as Journal);
      onSaved(existing ? 'Journal updated' : 'Journal saved');
      return;
    }
    if (!title) throw new Error('Title cannot be blank.');
    if (kind === 'task') {
      await saveRecord({
        id: uid(),
        t: 'task',
        title,
        date,
        start_time: v.start_time || undefined,
        priority: (v.priority as Task['priority']) ?? 'Normal',
        status: 'Planned',
        repeat: 'None',
        created_at: 0,
        updated_at: 0,
      } as Task);
      onSaved('Task added');
    } else if (kind === 'activity') {
      await saveRecord({
        id: uid(),
        t: 'activity',
        title,
        date,
        start_time: v.start_time || undefined,
        category: v.category || undefined,
        created_at: 0,
        updated_at: 0,
      } as Activity);
      onSaved('Activity added');
    } else {
      await saveRecord({
        id: uid(),
        t: 'workout',
        title,
        date,
        type: (v.type as Workout['type']) ?? 'Other',
        duration_min: v.duration_min ? Number(v.duration_min) : undefined,
        exercises: [],
        notes: v.notes || undefined,
        created_at: 0,
        updated_at: 0,
      } as Workout);
      onSaved('Workout logged');
    }
  };

  const fields =
    kind === 'journal'
      ? [{ name: 'entry', label: 'Entry', type: 'textarea' as const, required: true, full: true, placeholder: 'What’s on your mind?' }]
      : kind === 'reading'
        ? [
            {
              name: 'book_id',
              label: 'Book',
              type: 'select' as const,
              required: true,
              options: books.map((b) => ({ value: b.id, label: b.title })),
              hint: books.length ? undefined : 'No books yet — add one in the Reading page first.',
            },
            { name: 'pages', label: 'Pages read', type: 'number' as const, required: true, min: 1 },
            { name: 'minutes', label: 'Minutes', type: 'number' as const, min: 0 },
          ]
      : kind === 'workout'
        ? [
            { name: 'title', label: 'Workout name', required: true, full: true, placeholder: 'e.g. Push day' },
            { name: 'type', label: 'Type', type: 'select' as const, options: ['Push', 'Pull', 'Legs', 'Full body', 'Cardio', 'Mobility', 'Other'].map((x) => ({ value: x, label: x })) },
            { name: 'duration_min', label: 'Duration (min)', type: 'number' as const, min: 0 },
            { name: 'notes', label: 'Notes', type: 'textarea' as const, full: true },
          ]
        : [
            { name: 'title', label: 'Title', required: true, full: true },
            { name: 'start_time', label: 'Time', type: 'time' as const },
            ...(kind === 'task'
              ? [{ name: 'priority', label: 'Priority', type: 'select' as const, options: ['Top3', 'MIT', 'High', 'Normal', 'Low'].map((x) => ({ value: x, label: x })) }]
              : [{ name: 'category', label: 'Category' }]),
          ];

  return (
    <RecordForm
      open
      title={`Quick add — ${kind}`}
      fields={fields}
      initial={kind === 'reading' ? { date, book_id: presetBookId ?? '' } : { date }}
      onClose={onClose}
      onSubmit={submit}
    />
  );
}
