import { useMemo, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { Card, Empty, Tabs } from '../components/ui';
import { Icon } from '../components/Icon';
import { BarChart, LineChart } from '../components/charts';
import { dailyRollup, dayScore, rangeFor, series, summarize, type Range } from '../domain/analytics';
import { shortDate, today } from '../domain/dates';
import { totalsFor } from '../domain/nutrition';
import { useRecords, useSettings } from '../db/store';
import type { FocusSession, FoodLog, Goal, Habit, ReadingSession, Water } from '../domain/types';

type Preset = '7' | '30' | '90' | 'year' | 'custom';

export function AnalyticsPage() {
  const records = useRecords();
  const settings = useSettings();
  const [preset, setPreset] = useState<Preset>('30');
  const [customFrom, setCustomFrom] = useState(() => today().slice(0, 8) + '01');
  const [customTo, setCustomTo] = useState(today());

  const range: Range = useMemo(
    () =>
      rangeFor(preset, preset === 'custom' ? { from: customFrom, to: customTo } : undefined),
    [preset, customFrom, customTo],
  );

  const summary = useMemo(() => summarize(records, settings, range), [records, settings, range]);
  const roll = useMemo(() => dailyRollup(records, settings, range), [records, settings, range]);

  const habits = records.filter((r): r is Habit => r.t === 'habit' && !r.archived);
  const foods = records.filter((r): r is FoodLog => r.t === 'food_log');

  const scorePoints = series(range, (d) => dayScore(records, settings, d).score);
  const habitPoints = series(range, (d) => {
    const due = habits.filter((h) => {
      // scheduled + not skipped
      if (h.archived || d < h.start_date) return false;
      const w = new Date(d + 'T12:00').getDay();
      const s = h.schedule;
      if (s.kind === 'daily') return true;
      if (s.kind === 'weekdays') return w >= 1 && w <= 5;
      if (s.kind === 'weekends') return w === 0 || w === 6;
      if (s.kind === 'custom') return s.days.includes(w);
      return true;
    }).filter((h) => h.log?.[d] !== 'skip');
    if (!due.length) return null;
    const done = due.filter((h) => {
      const v = h.log?.[d];
      if (v === 'done') return true;
      if (typeof v === 'number') return h.qty_target != null ? v >= h.qty_target : v > 0;
      return false;
    }).length;
    return Math.round((done / due.length) * 100);
  });
  const focusPoints = series(range, (d) => {
    const mins = records.filter((r): r is FocusSession => r.t === 'focus_session' && r.date === d && r.kind === 'Focus').reduce((n, r) => n + r.minutes, 0);
    return mins ? Math.round((mins / 60) * 10) / 10 : null;
  });
  const waterPoints = series(range, (d) => {
    const ml = records.filter((r): r is Water => r.t === 'water' && r.date === d).reduce((n, r) => n + r.amount, 0);
    return ml ? ml : null;
  });
  const sleepPoints = series(range, (d) => {
    const s = records.find((r) => r.t === 'sleep' && r.date === d) as { bedtime: string; wake_time: string } | undefined;
    if (!s) return null;
    const t = (x: string) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5));
    return Math.round((((t(s.wake_time) - t(s.bedtime) + 1440) % 1440) / 60) * 10) / 10;
  });
  const kcalPoints = series(range, (d) => {
    const dayFoods = foods.filter((f) => f.date === d);
    if (!dayFoods.length) return null;
    return totalsFor(dayFoods).kcal;
  });
  const proteinPoints = series(range, (d) => {
    const dayFoods = foods.filter((f) => f.date === d);
    if (!dayFoods.length) return null;
    return totalsFor(dayFoods).protein_g;
  });
  const workoutPoints = series(range, (d) => (records.some((r) => r.t === 'workout' && r.date === d) ? 1 : null));
  const pagesPoints = series(range, (d) => {
    const pages = records.filter((r): r is ReadingSession => r.t === 'reading_session' && r.date === d).reduce((n, r) => n + r.pages, 0);
    return pages ? pages : null;
  });
  const goalPoints = series(range, (d) => {
    const active = records.filter((r): r is Goal => r.t === 'goal' && r.status === 'Active');
    if (!active.length) return null;
    // snapshot of average progress on that date using history when available
    const vals = active.map((g) => {
      const hist = (g.history ?? []).filter((h) => h.date <= d);
      if (!hist.length) return 0;
      const lastH = hist[hist.length - 1];
      const from = g.history?.[0]?.value ?? 0;
      const target = g.target_value;
      if (target === from) return 0;
      return Math.max(0, Math.min(100, Math.round(((lastH.value - from) / (target - from)) * 100)));
    });
    return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
  });

  const empty = range.from > today();

  return (
    <>
      <PageHeader title="Analytics" />
      <div className="row" style={{ marginBottom: 12 }}>
        <Tabs<Preset>
          value={preset}
          onChange={setPreset}
          options={[
            { value: '7', label: '7 days' },
            { value: '30', label: '30 days' },
            { value: '90', label: '90 days' },
            { value: 'year', label: 'Year' },
            { value: 'custom', label: 'Custom' },
          ]}
        />
      </div>
      {preset === 'custom' ? (
        <div className="row" style={{ marginBottom: 12 }}>
          <label className="row tight">
            <small>From</small>
            <input type="date" value={customFrom} max={customTo} onChange={(e) => setCustomFrom(e.target.value)} aria-label="Range start" />
          </label>
          <label className="row tight">
            <small>To</small>
            <input type="date" value={customTo} min={customFrom} max={today()} onChange={(e) => setCustomTo(e.target.value)} aria-label="Range end" />
          </label>
        </div>
      ) : null}
      <p className="muted" style={{ marginTop: -6 }}>
        {range.label} — {range.from} → {range.to}
      </p>

      {empty ? (
        <Card>
          <Empty icon="chart" title="Range is in the future" hint="Pick an end date of today or earlier." />
        </Card>
      ) : (
        <>
          <div className="grid">
            <Card title="Daily score" icon="chart">
              <div className="big">{summary.scores.avg == null ? '—' : `${Math.round(summary.scores.avg)}%`}</div>
              <small>average over {summary.scores.days} days with data</small>
            </Card>
            <Card title="Task completion" icon="check">
              <div className="big">{summary.tasks.rate == null ? '—' : `${summary.tasks.rate}%`}</div>
              <small>
                {summary.tasks.completed} completed of {summary.tasks.planned} planned · {summary.tasks.overdueNow} overdue now
              </small>
            </Card>
            <Card title="Habit consistency" icon="repeat">
              <div className="big">{summary.habits.rate == null ? '—' : `${summary.habits.rate}%`}</div>
              <small>
                {summary.habits.done}/{summary.habits.due} due days · best streak {summary.habits.bestStreak}
              </small>
            </Card>
            <Card title="Focus" icon="clock">
              <div className="big">{Math.round((summary.focus.minutes / 60) * 10) / 10} h</div>
              <small>{summary.focus.sessions} sessions · {summary.focus.perDay ?? 0} h/day avg</small>
            </Card>
          </div>
          <div className="grid">
            <Card title="Workouts" icon="dumbbell">
              <div className="big">{summary.workouts.days} days</div>
              <small>{summary.workouts.sessions} sessions · volume {summary.workouts.volume.toLocaleString()}</small>
            </Card>
            <Card title="Nutrition avg" icon="food">
              <div className="big">{summary.nutrition.avgKcal == null ? '—' : Math.round(summary.nutrition.avgKcal)}</div>
              <small>
                kcal/day over {summary.nutrition.loggedDays} logged days · P {summary.nutrition.avgProtein ?? '—'} C{' '}
                {summary.nutrition.avgCarbs ?? '—'} F {summary.nutrition.avgFat ?? '—'}
              </small>
            </Card>
            <Card title="Water" icon="drop">
              <div className="big">{summary.water.avgMl == null ? '—' : `${summary.water.avgMl} ml`}</div>
              <small>{summary.water.daysLogged} days logged</small>
            </Card>
            <Card title="Sleep" icon="moon">
              <div className="big">{summary.sleep.avgHours == null ? '—' : `${Math.round(summary.sleep.avgHours * 10) / 10} h`}</div>
              <small>{summary.sleep.nights} nights</small>
            </Card>
          </div>
          <div className="grid">
            <Card title="Reading" icon="book">
              <div className="big">{summary.reading.pages} pages</div>
              <small>{Math.round((summary.reading.minutes / 60) * 10) / 10} h over {summary.reading.days} days</small>
            </Card>
            <Card title="Goals" icon="target">
              <div className="big">{summary.goals.avgProgress == null ? '—' : `${summary.goals.avgProgress}%`}</div>
              <small>{summary.goals.active} active · {summary.goals.completedInRange} completed total</small>
            </Card>
          </div>

          <Card title="Daily score trend" icon="chart">
            <BarChart points={scorePoints} title="Score" unit="%" />
          </Card>
          <div className="grid two">
            <Card title="Habit completion %" icon="repeat">
              <BarChart points={habitPoints} title="Habit completion" unit="%" color="#7dd3a8" />
            </Card>
            <Card title="Task completion (per day)" icon="check">
              <LineChart
                series={[
                  { name: 'Done', color: '#7dd3a8', points: roll.map((r) => ({ date: r.date, value: r.tasksTotal ? r.tasksDone : null })) },
                  { name: 'Planned', color: '#7db8f2', points: roll.map((r) => ({ date: r.date, value: r.tasksTotal ? r.tasksTotal : null })) },
                ]}
                title="Tasks"
                format={(v) => String(Math.round(v))}
              />
            </Card>
          </div>
          <div className="grid two">
            <Card title="Focus hours per day" icon="clock">
              <BarChart points={focusPoints} title="Focus hours" unit=" h" color="#8fb8f0" />
            </Card>
            <Card title="Water per day" icon="drop">
              <BarChart points={waterPoints} title="Water" unit=" ml" color="#5fc7e8" />
            </Card>
          </div>
          <div className="grid two">
            <Card title="Sleep hours" icon="moon">
              <BarChart points={sleepPoints} title="Sleep" unit=" h" color="#9aa7f0" />
            </Card>
            <Card title="Workout days" icon="dumbbell">
              <BarChart points={workoutPoints} title="Workouts" color="#7dd3a8" format={(v) => (v ? 'trained' : 'rest')} />
            </Card>
          </div>
          <div className="grid two">
            <Card title="Calories per day" icon="food">
              <BarChart points={kcalPoints} title="Calories" unit=" kcal" color="#e6b45c" />
            </Card>
            <Card title="Protein per day" icon="food">
              <BarChart points={proteinPoints} title="Protein" unit=" g" color="#f27979" />
            </Card>
          </div>
          <div className="grid two">
            <Card title="Reading pages per day" icon="book">
              <BarChart points={pagesPoints} title="Pages" color="#c79df0" />
            </Card>
            <Card title="Goal progress over time" icon="target">
              <BarChart points={goalPoints} title="Avg goal progress" unit="%" color="#7dd3a8" />
            </Card>
          </div>

          <Card title="Cross-module daily summary" icon="list">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="num">Score</th>
                  <th className="num">Tasks</th>
                  <th className="num">Kcal</th>
                  <th className="num">Water ml</th>
                  <th className="num">Focus min</th>
                  <th className="num">Workout</th>
                  <th className="num">Sleep h</th>
                </tr>
              </thead>
              <tbody>
                {[...roll].reverse().slice(0, 31).map((r) => (
                  <tr key={r.date}>
                    <td>{shortDate(r.date)}</td>
                    <td className="num">{r.score ?? '—'}</td>
                    <td className="num">
                      {r.tasksTotal ? `${r.tasksDone}/${r.tasksTotal}` : '—'}
                    </td>
                    <td className="num">{r.kcal == null ? '—' : Math.round(r.kcal)}</td>
                    <td className="num">{r.water || '—'}</td>
                    <td className="num">{r.focusMin || '—'}</td>
                    <td className="num">{r.workout || '—'}</td>
                    <td className="num">{r.sleepH == null ? '—' : Math.round(r.sleepH * 10) / 10}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {roll.every((r) => r.tasksTotal === 0 && r.kcal == null && !r.water && !r.focusMin) ? (
              <Empty icon="chart" title="No data in this range" hint="Log tasks, habits, food, water or focus sessions and charts will appear here." />
            ) : null}
          </Card>

          <p className="muted">
            <small>
              <Icon name="flask" size={12} /> All figures are computed from your stored records for {range.from} → {range.to}. Empty
              periods show “—”, never placeholder numbers. Averages exclude days with no record rather than counting them as zero.
            </small>
          </p>
        </>
      )}
    </>
  );
}
