import { useMemo, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { Card, Empty, Tabs, useConfirm, useToast } from '../components/ui';
import { Icon } from '../components/Icon';
import { RecordForm, type FieldSpec } from '../components/RecordForm';
import { BarChart, LineChart } from '../components/charts';
import { useDate } from '../app/dateCtx';
import { last, type Ymd } from '../domain/dates';
import { removeRecord, saveRecord, uid, useRecords, useSettings } from '../db/store';
import type { Body, Workout, WorkoutExercise, WorkoutTemplate } from '../domain/types';

type Tab = 'workouts' | 'body' | 'templates';
type Editor = { kind: 'workout' | 'body' | 'template'; id?: string } | null;

const emptyExercise = (): WorkoutExercise => ({ name: '', sets: [{ reps: undefined, weight: undefined }] });

export function FitnessPage() {
  const { date, setDate } = useDate();
  const records = useRecords();
  const settings = useSettings();
  const { toast } = useToast();
  const { confirm, confirmEl } = useConfirm();
  const [tab, setTab] = useState<Tab>('workouts');
  const [editor, setEditor] = useState<Editor>(null);

  const workouts = useMemo(() => records.filter((r): r is Workout => r.t === 'workout'), [records]);
  const bodies = useMemo(() => records.filter((r): r is Body => r.t === 'body'), [records]);
  const templates = useMemo(() => records.filter((r): r is WorkoutTemplate => r.t === 'workout_template'), [records]);

  const sorted = [...workouts].sort((a, b) => b.date.localeCompare(a.date));
  const week = last(7);
  const weekWorkouts = workouts.filter((w) => week.includes(w.date));
  const volume = (list: Workout[]) =>
    list.reduce((n, w) => n + w.exercises.reduce((m, e) => m + e.sets.reduce((s, st) => s + (st.reps ?? 0) * (st.weight ?? 0), 0), 0), 0);

  // personal records only when enough data: ≥3 sessions of the same lift
  const prs = useMemo(() => {
    const byLift = new Map<string, { best: number; count: number; recent: number[]; unit: string }>();
    for (const w of sorted) {
      for (const e of w.exercises) {
        const key = e.name.trim().toLowerCase();
        if (!key) continue;
        const bestSet = Math.max(...e.sets.map((s) => s.weight ?? 0), 0);
        if (bestSet <= 0) continue;
        const cur = byLift.get(e.name.trim()) ?? { best: 0, count: 0, recent: [], unit: settings.weight_unit ?? 'kg' };
        cur.count++;
        cur.best = Math.max(cur.best, bestSet);
        cur.recent.push(bestSet);
        byLift.set(e.name.trim(), cur);
      }
    }
    return [...byLift.entries()].filter(([, v]) => v.count >= 3).sort((a, b) => b[1].count - a[1].count);
  }, [sorted, settings.weight_unit]);

  const freqPoints = last(30).map((d) => ({ date: d, value: workouts.some((w) => w.date === d) ? 1 : null }));
  const weightPoints = last(90)
    .map((d) => {
      const b = bodies.find((x) => x.date === d);
      return { date: d, value: b?.weight ?? null };
    })
    .filter((p, i) => p.value != null || i % 7 === 0);

  const submit = async (kind: 'workout' | 'body' | 'template', id: string | undefined, v: Record<string, string>) => {
    if (kind === 'workout') {
      if (!v.title?.trim()) return toast('Workout name is required.', 'err');
      const prev = id ? workouts.find((w) => w.id === id) : null;
      await saveRecord({
        id: id ?? uid(),
        t: 'workout',
        title: v.title.trim(),
        date: v.date,
        type: (v.type as Workout['type']) || 'Other',
        duration_min: v.duration_min ? Number(v.duration_min) : undefined,
        exercises: prev?.exercises ?? [],
        notes: v.notes?.trim() || undefined,
        created_at: 0,
        updated_at: 0,
      } as Workout);
    } else if (kind === 'body') {
      const nums = ['weight', 'chest', 'waist', 'arms', 'shoulders', 'thighs'];
      const existing = id ? bodies.find((b) => b.id === id) : bodies.find((b) => b.date === v.date);
      const rec: Body = {
        id: existing?.id ?? uid(),
        t: 'body',
        date: v.date,
        notes: v.notes?.trim() || undefined,
        created_at: 0,
        updated_at: 0,
      };
      for (const n of nums) {
        const val = v[n]?.trim();
        (rec as any)[n] = val ? Number(val) : undefined;
      }
      await saveRecord(rec);
    } else {
      if (!v.title?.trim()) return toast('Template name is required.', 'err');
      const names = (v.exercises ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
      if (!names.length) return toast('Add at least one exercise.', 'err');
      await saveRecord({
        id: id ?? uid(),
        t: 'workout_template',
        title: v.title.trim(),
        type: (v.type as WorkoutTemplate['type']) || 'Other',
        exercises: names.map((name) => ({ name, suggested_sets: 3 })),
        created_at: 0,
        updated_at: 0,
      } as WorkoutTemplate);
    }
    toast('Saved', 'ok');
    setEditor(null);
  };

  const useTemplate = async (tpl: WorkoutTemplate) => {
    await saveRecord({
      id: uid(),
      t: 'workout',
      title: tpl.title,
      date,
      type: tpl.type,
      exercises: tpl.exercises.map((e) => ({ name: e.name, sets: Array.from({ length: e.suggested_sets || 3 }, () => ({ reps: undefined, weight: undefined })) })),
      created_at: 0,
      updated_at: 0,
    } as Workout);
    toast(`“${tpl.title}” added to ${date} — fill in sets below`, 'ok');
    setTab('workouts');
  };

  const remove = async (id: string, what: string) => {
    if (await confirm(`Delete ${what}? Derived totals and analytics update automatically.`, 'Delete')) {
      await removeRecord(id);
      toast('Deleted', 'ok');
    }
  };

  return (
    <>
      <PageHeader
        title="Fitness"
        showDate
        actions={
          <>
            <button type="button" className="btn primary" onClick={() => setEditor({ kind: 'workout' })}>
              <Icon name="plus" /> Workout
            </button>
            <button type="button" className="btn" onClick={() => setEditor({ kind: 'body' })}>
              <Icon name="scale" /> Body log
            </button>
          </>
        }
      />
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'workouts', label: `Workouts (${workouts.length})` },
          { value: 'body', label: `Body (${bodies.length})` },
          { value: 'templates', label: `Templates (${templates.length})` },
        ]}
      />

      {tab === 'workouts' ? (
        <>
          <div className="grid">
            <Card title="Training days (7d)" icon="dumbbell">
              <div className="big">{new Set(weekWorkouts.map((w) => w.date)).size}</div>
              <small>{weekWorkouts.length} sessions</small>
            </Card>
            <Card title="Volume (7d)" icon="chart">
              <div className="big">{volume(weekWorkouts).toLocaleString()}</div>
              <small>reps × weight ({settings.weight_unit})</small>
            </Card>
            <Card title="Sessions (30d)" icon="flag">
              <div className="big">{workouts.filter((w) => last(30).includes(w.date)).length}</div>
              <small>on {new Set(workouts.filter((w) => last(30).includes(w.date)).map((w) => w.date)).size} distinct days</small>
            </Card>
          </div>

          <Card title="Workout frequency — last 30 days" icon="chart">
            <BarChart points={freqPoints} title="Workout days" color="#7dd3a8" format={(v) => (v ? 'trained' : 'rest')} />
          </Card>

          {prs.length ? (
            <Card title="Personal records (lifts with ≥3 logged sessions)" icon="flag">
              {prs.map(([name, v]) => (
                <div key={name} className="item">
                  <span className="grow title">{name}</span>
                  <span className="pill ok">
                    best {v.best} {settings.weight_unit}
                  </span>
                  <small>last {v.recent.slice(-4).join(', ')}</small>
                </div>
              ))}
            </Card>
          ) : (
            <Card title="Personal records" icon="flag">
              <Empty icon="flag" title="Not enough data" hint="A lift needs at least 3 logged sessions before records and trends are shown — no fabricated numbers." />
            </Card>
          )}

          <Card title="Workout history" icon="list">
            {sorted.length === 0 ? (
              <Empty icon="dumbbell" title="No workouts logged" hint="Log a session or start from a template." action={
                <button type="button" className="btn primary sm" onClick={() => setEditor({ kind: 'workout' })}>Log workout</button>
              } />
            ) : (
              sorted.slice(0, 30).map((w) => (
                <details key={w.id} style={{ borderBottom: '1px solid var(--line)', padding: '6px 0' }}>
                  <summary style={{ cursor: 'pointer', display: 'flex', gap: 10, alignItems: 'center' }}>
                    <b>{w.title}</b>
                    <span className="pill info">{w.type}</span>
                    <button type="button" className="btn sm ghost" onClick={(e) => { e.preventDefault(); setDate(w.date as Ymd); }}>
                      {w.date}
                    </button>
                    <span className="spacer" />
                    <small>{w.duration_min ? `${w.duration_min} min · ` : ''}{w.exercises.length} exercises · vol {w.exercises.reduce((n, e) => n + e.sets.reduce((m, s) => m + (s.reps ?? 0) * (s.weight ?? 0), 0), 0)}</small>
                  </summary>
                  <div style={{ padding: '8px 0 4px' }}>
                    {w.exercises.length === 0 ? <small className="muted">No exercises yet — edit to add them.</small> : null}
                    {w.exercises.map((e, i) => (
                      <div key={i} className="kv">
                        <span>{e.name}</span>
                        <small>
                          {e.sets.map((s) => [s.weight != null ? `${s.weight}${settings.weight_unit}` : '—', s.reps != null ? `${s.reps} reps` : '—'].join(' × ')).join('  |  ')}
                        </small>
                      </div>
                    ))}
                    {w.notes ? <p className="muted">{w.notes}</p> : null}
                    <div className="row tight">
                      <button type="button" className="btn sm" onClick={() => setEditor({ kind: 'workout', id: w.id })}>
                        <Icon name="edit" /> Edit exercises
                      </button>
                      <button type="button" className="btn sm danger-btn" onClick={() => void remove(w.id, `workout “${w.title}”`)}>
                        <Icon name="trash" /> Delete
                      </button>
                    </div>
                  </div>
                </details>
              ))
            )}
          </Card>
        </>
      ) : null}

      {tab === 'body' ? (
        <>
          <div className="grid">
            <Card title={`Latest weight`} icon="scale">
              <div className="big">
                {bodies.length ? `${[...bodies].sort((a, b) => b.date.localeCompare(a.date))[0].weight ?? '—'} ${settings.weight_unit}` : 'No data'}
              </div>
              <small>{bodies.length ? [...bodies].sort((a, b) => b.date.localeCompare(a.date))[0].date : 'Log a body measurement'}</small>
            </Card>
            <Card title="Measurements" icon="chart">
              <small>
                {bodies.length
                  ? `chest ${latest(bodies, 'chest')} · waist ${latest(bodies, 'waist')} · arms ${latest(bodies, 'arms')} (${settings.weight_unit})`
                  : 'Track chest, waist, arms, shoulders and thighs over time.'}
              </small>
            </Card>
          </div>
          <Card title="Body weight — last 90 days" icon="chart">
            <LineChart
              series={[{ name: `Weight (${settings.weight_unit})`, color: '#8fb8f0', points: weightPoints }]}
              title="Body weight"
              format={(v) => `${v} ${settings.weight_unit}`}
            />
          </Card>
          <Card title="Body log history" icon="list">
            {bodies.length === 0 ? (
              <Empty icon="scale" title="No measurements" hint="Log weight and measurements to see trends." action={
                <button type="button" className="btn primary sm" onClick={() => setEditor({ kind: 'body' })}>Add log</button>
              } />
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="num">Weight</th>
                    <th className="num">Chest</th>
                    <th className="num">Waist</th>
                    <th className="num">Arms</th>
                    <th className="num">Shoulders</th>
                    <th className="num">Thighs</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {[...bodies].sort((a, b) => b.date.localeCompare(a.date)).map((b) => (
                    <tr key={b.id}>
                      <td>{b.date}</td>
                      <td className="num">{b.weight ?? '—'}</td>
                      <td className="num">{b.chest ?? '—'}</td>
                      <td className="num">{b.waist ?? '—'}</td>
                      <td className="num">{b.arms ?? '—'}</td>
                      <td className="num">{b.shoulders ?? '—'}</td>
                      <td className="num">{b.thighs ?? '—'}</td>
                      <td className="num">
                        <button type="button" className="btn sm" onClick={() => setEditor({ kind: 'body', id: b.id })} aria-label="Edit">
                          <Icon name="edit" />
                        </button>
                        <button type="button" className="btn sm danger-btn" onClick={() => void remove(b.id, 'body log')} aria-label="Delete">
                          <Icon name="trash" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </>
      ) : null}

      {tab === 'templates' ? (
        <Card
          title="Reusable templates"
          icon="copy"
          actions={
            <button type="button" className="btn sm primary" onClick={() => setEditor({ kind: 'template' })}>
              <Icon name="plus" /> New
            </button>
          }
        >
          {templates.length === 0 ? (
            <Empty icon="copy" title="No templates" hint="Save a routine once, then start any workout from it." action={
              <button type="button" className="btn primary sm" onClick={() => setEditor({ kind: 'template' })}>Create template</button>
            } />
          ) : (
            templates.map((t) => (
              <div key={t.id} className="item">
                <span className="grow">
                  <div className="title">{t.title}</div>
                  <div className="sub">{t.type} · {t.exercises.map((e) => e.name).join(', ')}</div>
                </span>
                <button type="button" className="btn sm primary" onClick={() => void useTemplate(t)}>
                  <Icon name="play" /> Start on {date}
                </button>
                <button type="button" className="btn sm" onClick={() => setEditor({ kind: 'template', id: t.id })}>
                  <Icon name="edit" />
                </button>
                <button type="button" className="btn sm danger-btn" onClick={() => void remove(t.id, 'template')} aria-label="Delete template">
                  <Icon name="trash" />
                </button>
              </div>
            ))
          )}
        </Card>
      ) : null}

      {editor ? (
        <WorkoutEditor
          kind={editor.kind}
          id={editor.id}
          date={date}
          initialExercises={editor.kind === 'workout' && editor.id ? workouts.find((w) => w.id === editor.id)?.exercises ?? [] : []}
          onClose={() => setEditor(null)}
          onSave={submit}
          weightUnit={settings.weight_unit}
        />
      ) : null}
      {confirmEl}
    </>
  );
}

function latest(list: Body[], key: 'chest' | 'waist' | 'arms' | 'shoulders' | 'thighs'): string {
  const sorted = [...list].sort((a, b) => b.date.localeCompare(a.date));
  for (const b of sorted) if (b[key] != null) return String(b[key]);
  return '—';
}

/** Workout dialog includes a structured exercise/set editor (beyond the generic form). */
function WorkoutEditor({
  kind,
  id,
  date,
  initialExercises,
  onClose,
  onSave,
  weightUnit,
}: {
  kind: 'workout' | 'body' | 'template';
  id?: string;
  date: Ymd;
  initialExercises: WorkoutExercise[];
  onClose: () => void;
  onSave: (kind: 'workout' | 'body' | 'template', id: string | undefined, v: Record<string, string>) => Promise<void>;
  weightUnit: string;
}) {
  const { toast } = useToast();
  const [exercises, setExercises] = useState<WorkoutExercise[]>(initialExercises.length ? initialExercises.map((e) => ({ ...e, sets: e.sets.length ? e.sets : [{}] })) : [emptyExercise()]);
  const [values] = useState<Record<string, string>>(() => (
    kind === 'workout'
      ? id
        ? {}
        : { title: '', date, type: 'Other' }
      : kind === 'body'
        ? { date }
        : { title: '', type: 'Other', exercises: '' }) as Record<string, string>,
  );

  // fill edit values lazily via effect-free approach: parent passes only id; fetch here
  const records = useRecords();
  const fields: FieldSpec[] =
    kind === 'workout'
      ? [
          { name: 'title', label: 'Workout name', required: true, full: true },
          { name: 'date', label: 'Date', type: 'date', required: true },
          { name: 'type', label: 'Split / type', type: 'select', options: ['Push', 'Pull', 'Legs', 'Full body', 'Cardio', 'Mobility', 'Other'].map((x) => ({ value: x, label: x })) },
          { name: 'duration_min', label: 'Duration (min)', type: 'number', min: 0 },
          { name: 'notes', label: 'Notes', type: 'textarea', full: true },
        ]
      : kind === 'body'
        ? [
            { name: 'date', label: 'Date', type: 'date', required: true },
            { name: 'weight', label: `Body weight (${weightUnit})`, type: 'number', step: '0.1', min: 0 },
            { name: 'chest', label: 'Chest', type: 'number', step: '0.1', min: 0 },
            { name: 'waist', label: 'Waist', type: 'number', step: '0.1', min: 0 },
            { name: 'arms', label: 'Arms', type: 'number', step: '0.1', min: 0 },
            { name: 'shoulders', label: 'Shoulders', type: 'number', step: '0.1', min: 0 },
            { name: 'thighs', label: 'Thighs', type: 'number', step: '0.1', min: 0 },
            { name: 'notes', label: 'Notes', type: 'textarea', full: true },
          ]
        : [
            { name: 'title', label: 'Template name', required: true, full: true },
            { name: 'type', label: 'Type', type: 'select', options: ['Push', 'Pull', 'Legs', 'Full body', 'Cardio', 'Mobility', 'Other'].map((x) => ({ value: x, label: x })) },
            { name: 'exercises', label: 'Exercises (one per line)', type: 'textarea', required: true, full: true },
          ];

  const merged: Record<string, string> = { ...values };
  if (id) {
    if (kind === 'workout') {
      const w = records.find((r) => r.id === id) as Workout | undefined;
      if (w) Object.assign(merged, { title: w.title, date: w.date, type: w.type, duration_min: w.duration_min ? String(w.duration_min) : '', notes: w.notes ?? '' });
    } else if (kind === 'body') {
      const b = records.find((r) => r.id === id) as Body | undefined;
      if (b)
        Object.assign(merged, {
          date: b.date,
          weight: b.weight != null ? String(b.weight) : '',
          chest: b.chest != null ? String(b.chest) : '',
          waist: b.waist != null ? String(b.waist) : '',
          arms: b.arms != null ? String(b.arms) : '',
          shoulders: b.shoulders != null ? String(b.shoulders) : '',
          thighs: b.thighs != null ? String(b.thighs) : '',
          notes: b.notes ?? '',
        });
    } else {
      const t = records.find((r) => r.id === id) as WorkoutTemplate | undefined;
      if (t) Object.assign(merged, { title: t.title, type: t.type, exercises: t.exercises.map((e) => e.name).join('\n') });
    }
  }

  const setEx = (i: number, patch: Partial<WorkoutExercise>) => setExercises((a) => a.map((e, j) => (j === i ? { ...e, ...patch } : e)));
  const setSet = (i: number, j: number, patch: { reps?: number; weight?: number; distance_km?: number }) =>
    setExercises((a) => a.map((e, k) => (k === i ? { ...e, sets: e.sets.map((s, m) => (m === j ? { ...s, ...patch } : s)) } : e)));

  // For workouts we save metadata via generic submit, then patch exercises.
  const submitWithExercises = async (v: Record<string, string>) => {
    if (kind !== 'workout') {
      await onSave(kind, id, v);
      onClose();
      return;
    }
    if (!v.title?.trim()) return toast('Workout name is required.', 'err');
    const cleaned = exercises
      .filter((e) => e.name.trim())
      .map((e) => ({
        name: e.name.trim(),
        sets: e.sets.map((s) => ({
          reps: s.reps,
          weight: s.weight,
          distance_km: s.distance_km,
        })),
      }));
    const prev = id ? (records.find((r) => r.id === id) as Workout | undefined) : undefined;
    await saveRecord({
      id: prev?.id ?? uid(),
      t: 'workout',
      title: v.title.trim(),
      date: v.date,
      type: (v.type as Workout['type']) || 'Other',
      duration_min: v.duration_min ? Number(v.duration_min) : undefined,
      exercises: cleaned,
      notes: v.notes?.trim() || undefined,
      created_at: 0,
      updated_at: 0,
    } as Workout);
    toast('Workout saved', 'ok');
    onClose();
  };

  return (
    <>
      <RecordForm
        open
        title={`${id ? 'Edit' : 'Add'} ${kind}`}
        fields={fields}
        initial={merged}
        onClose={onClose}
        onSubmit={submitWithExercises}
      />
      {kind === 'workout' ? (
        <div className="card" style={{ marginTop: -6 }}>
          <h3>
            <Icon name="dumbbell" className="h3-ic" /> Exercises
          </h3>
          {exercises.map((e, i) => (
            <div key={i} className="item" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div className="row">
                <input
                  value={e.name}
                  placeholder="Exercise name"
                  aria-label={`Exercise ${i + 1} name`}
                  onChange={(ev) => setEx(i, { name: ev.target.value })}
                  style={{ flex: 1, minWidth: 160 }}
                />
                <button type="button" className="btn sm" onClick={() => setEx(i, { sets: [...e.sets, {}] })}>
                  <Icon name="plus" /> Set
                </button>
                <button type="button" className="btn sm danger-btn" onClick={() => setExercises((a) => a.filter((_, j) => j !== i))} aria-label="Remove exercise">
                  <Icon name="trash" />
                </button>
              </div>
              <div className="row tight">
                {e.sets.map((s, j) => (
                  <span key={j} className="row tight" style={{ border: '1px solid var(--line)', borderRadius: 8, padding: '4px 6px' }}>
                    <small>#{j + 1}</small>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      value={s.weight ?? ''}
                      placeholder={`wt (${weightUnit})`}
                      aria-label={`Set ${j + 1} weight`}
                      style={{ width: 92 }}
                      onChange={(ev) => setSet(i, j, { weight: ev.target.value === '' ? undefined : Number(ev.target.value) })}
                    />
                    <input
                      type="number"
                      step="any"
                      min={0}
                      value={s.reps ?? ''}
                      placeholder="reps"
                      aria-label={`Set ${j + 1} reps`}
                      style={{ width: 76 }}
                      onChange={(ev) => setSet(i, j, { reps: ev.target.value === '' ? undefined : Number(ev.target.value) })}
                    />
                    <button
                      type="button"
                      className="btn sm ghost"
                      aria-label={`Remove set ${j + 1}`}
                      onClick={() => setEx(i, { sets: e.sets.filter((_, m) => m !== j) })}
                    >
                      <Icon name="x" />
                    </button>
                  </span>
                ))}
                {e.sets.length === 0 ? <small className="muted">No sets yet</small> : null}
              </div>
            </div>
          ))}
          <button type="button" className="btn" onClick={() => setExercises((a) => [...a, emptyExercise()])}>
            <Icon name="plus" /> Add exercise
          </button>
          <p className="muted">
            <small>Save via the dialog’s Save button — sets and reps are included.</small>
          </p>
        </div>
      ) : null}
    </>
  );
}
