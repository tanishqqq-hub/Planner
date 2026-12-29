import { useMemo, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { Bar, Card, Empty, useConfirm, useToast } from '../components/ui';
import { Icon } from '../components/Icon';
import { RecordForm, type FieldSpec, type FormValues } from '../components/RecordForm';
import { useDate } from '../app/dateCtx';
import { shortDate, today } from '../domain/dates';
import { derivedFromHabit, goalProgress, goalStatus, milestonePct, withHistory } from '../domain/goals';
import { removeRecord, saveRecord, uid, useRecords } from '../db/store';
import type { Goal, Habit, Milestone } from '../domain/types';

export function GoalsPage() {
  const { date } = useDate();
  const records = useRecords();
  const { toast } = useToast();
  const { confirm, confirmEl } = useConfirm();
  const [editing, setEditing] = useState<{ id?: string } | null>(null);
  const [progressFor, setProgressFor] = useState<string | null>(null);

  const goals = useMemo(() => records.filter((r): r is Goal => r.t === 'goal'), [records]);
  const habits = useMemo(() => records.filter((r): r is Habit => r.t === 'habit'), [records]);

  const fields: FieldSpec[] = [
    { name: 'title', label: 'Title', required: true, full: true, placeholder: 'e.g. Run 100 km this month' },
    { name: 'category', label: 'Category', placeholder: 'e.g. Fitness' },
    { name: 'unit', label: 'Unit', placeholder: 'e.g. km, books, hours', required: true },
    { name: 'start_date', label: 'Start date', type: 'date', required: true },
    { name: 'target_date', label: 'Target date', type: 'date' },
    { name: 'start_value', label: 'Starting value', type: 'number', step: 'any' },
    { name: 'target_value', label: 'Target value', type: 'number', required: true, step: 'any' },
    { name: 'status', label: 'Status', type: 'select', options: ['Active', 'Paused', 'Done'].map((s) => ({ value: s, label: s })) },
    { name: 'link_habit', label: 'Derive progress from habit (optional)', type: 'select', options: habits.map((h) => ({ value: h.id, label: h.title })) },
    { name: 'description', label: 'Description', type: 'textarea', full: true },
    { name: 'milestones', label: 'Milestones (one per line — "Title | YYYY-MM-DD")', type: 'textarea', full: true },
  ];

  const initial = (id?: string): FormValues => {
    const g = id ? goals.find((x) => x.id === id) : null;
    if (!g) return { start_date: date, unit: '', target_value: '', status: 'Active', start_value: '0' };
    return {
      title: g.title,
      category: g.category ?? '',
      unit: g.unit,
      start_date: g.start_date,
      target_date: g.target_date ?? '',
      start_value: String(g.history?.[0]?.value ?? 0),
      target_value: String(g.target_value),
      status: g.status,
      link_habit: g.link_habit ?? '',
      description: g.description ?? '',
      milestones: (g.milestones ?? []).map((m) => `${m.title}${m.target_date ? ` | ${m.target_date}` : ''}`).join('\n'),
    };
  };

  const parseMilestones = (raw: string): Milestone[] =>
    raw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [title, datePart] = line.split('|').map((s) => s.trim());
        return {
          id: uid(),
          title: title ?? line,
          target_date: datePart && /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? datePart : undefined,
        };
      });

  const submit = async (id: string | undefined, v: FormValues) => {
    const title = v.title.trim();
    if (!title) return toast('Goal title cannot be blank.', 'err');
    const target = Number(v.target_value);
    if (!Number.isFinite(target)) return toast('Target value must be a number.', 'err');
    const prev = id ? goals.find((g) => g.id === id) : null;
    const current = Number(v.start_value ?? 0) || (id ? prev?.current_value ?? 0 : 0);
    const linked = v.link_habit || undefined;
    let rec: Goal = {
      id: id ?? uid(),
      t: 'goal',
      title,
      description: v.description?.trim() || undefined,
      category: v.category?.trim() || undefined,
      start_date: v.start_date,
      target_date: v.target_date || undefined,
      target_value: target,
      current_value: current,
      unit: v.unit.trim(),
      status: (v.status as Goal['status']) || 'Active',
      milestones: mergeMilestones(prev?.milestones ?? [], parseMilestones(v.milestones ?? '')),
      history: prev?.history ?? [{ date: v.start_date, value: current }],
      link_habit: linked,
      notes: prev?.notes,
      created_at: 0,
      updated_at: 0,
    };
    rec = withHistory(rec, today());
    await saveRecord(rec);
    toast(id ? 'Goal updated' : 'Goal created', 'ok');
    setEditing(null);
  };

  const remove = async (g: Goal) => {
    if (await confirm(`Delete goal “${g.title}” and its progress history?`, 'Delete')) {
      await removeRecord(g.id);
      toast('Goal deleted', 'ok');
    }
  };

  const bump = async (g: Goal, delta: number) => {
    const next = Math.max(0, Number(g.current_value) + delta);
    const updated = withHistory({ ...g, current_value: next }, today());
    if (next >= g.target_value && g.target_value > 0 && g.status === 'Active') {
      // only auto-complete when the explicit rule is met (value reached target)
      updated.status = 'Done';
      toast('Target reached — goal marked complete', 'ok');
    } else {
      toast(`Progress → ${next} ${g.unit}`, 'ok');
    }
    await saveRecord(updated);
  };

  const setMilestone = async (g: Goal, m: Milestone) => {
    const milestones = g.milestones.map((x) =>
      x.id === m.id ? { ...x, done_at: x.done_at ? undefined : today() } : x,
    );
    await saveRecord({ ...g, milestones } as Goal);
  };

  return (
    <>
      <PageHeader
        title="Goals"
        actions={
          <button type="button" className="btn primary" onClick={() => setEditing({})}>
            <Icon name="plus" /> New goal
          </button>
        }
      />
      {goals.length === 0 ? (
        <Card>
          <Empty
            icon="target"
            title="No goals yet"
            hint="Define a target value, date and milestones — progress is tracked from real updates only."
            action={
              <button type="button" className="btn primary sm" onClick={() => setEditing({})}>
                <Icon name="plus" /> Create goal
              </button>
            }
          />
        </Card>
      ) : (
        [...goals]
          .sort((a, b) => (a.status === 'Active' ? 0 : 1) - (b.status === 'Active' ? 0 : 1) || a.title.localeCompare(b.title))
          .map((g) => {
            const pct = goalProgress(g);
            const st = goalStatus(g, today());
            const ms = milestonePct(g);
            const derived = derivedFromHabit(g, habits.find((h) => h.id === g.link_habit), today());
            return (
              <Card
                key={g.id}
                title={
                  <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    {g.title}
                    <span className={`pill ${st.label === 'Overdue' ? 'hi' : st.label === 'Complete' ? 'ok' : st.label === 'At risk' ? 'warn' : 'info'}`}>
                      {st.label}
                    </span>
                    {g.category ? <span className="pill">{g.category}</span> : null}
                  </span>
                }
                actions={
                  <>
                    <span className="pill ok">{pct}%</span>
                    <button type="button" className="btn sm" onClick={() => setEditing({ id: g.id })}>
                      <Icon name="edit" /> Edit
                    </button>
                    <button type="button" className="btn sm danger-btn" onClick={() => void remove(g)} aria-label={`Delete ${g.title}`}>
                      <Icon name="trash" />
                    </button>
                  </>
                }
              >
                <div className="kv">
                  <span>
                    {g.current_value} / {g.target_value} {g.unit}
                  </span>
                  <small>
                    {st.remaining} {g.unit} left
                    {g.target_date ? ` · by ${shortDate(g.target_date)} (${st.daysLeft}d)` : ''}
                  </small>
                </div>
                <Bar pct={pct} tall danger={st.label === 'Overdue'} warn={st.label === 'At risk'} />
                {g.description ? <p className="muted">{g.description}</p> : null}
                {g.link_habit ? (
                  <p className="muted">
                    Progress rule: linked habit consistency = <b>{derived ?? '—'}%</b> {derived != null && derived > pct ? '(manual value is lower; shown as recorded)' : ''}
                  </p>
                ) : null}
                <div className="row tight" style={{ marginTop: 4 }}>
                  <button type="button" className="btn sm" onClick={() => void bump(g, -Math.max(1, Math.round(g.target_value * 0.05)))}>
                    − step
                  </button>
                  <button type="button" className="btn sm primary" onClick={() => void bump(g, Math.max(1, Math.round(g.target_value * 0.05)))}>
                    + step
                  </button>
                  <button type="button" className="btn sm" onClick={() => setProgressFor(progressFor === g.id ? null : g.id)}>
                    Set exact value
                  </button>
                  <span className="spacer" />
                  <span className="pill">{g.milestones.length ? `milestones ${ms}%` : 'no milestones'}</span>
                </div>
                {progressFor === g.id ? (
                  <div className="row" style={{ marginTop: 8 }}>
                    <input
                      type="number"
                      step="any"
                      defaultValue={g.current_value}
                      aria-label="Exact progress value"
                      style={{ width: 140 }}
                      key={g.id + g.current_value}
                    />
                    <button
                      type="button"
                      className="btn sm primary"
                      onClick={async (e) => {
                        const input = (e.currentTarget.parentElement as HTMLElement).querySelector('input') as HTMLInputElement;
                        const n = Number(input.value);
                        if (!Number.isFinite(n) || n < 0) return toast('Enter a non-negative number.', 'err');
                        await saveRecord(withHistory({ ...g, current_value: n }, today()));
                        setProgressFor(null);
                        toast('Progress updated', 'ok');
                      }}
                    >
                      Save
                    </button>
                    <small>Manual updates always win over derived rules.</small>
                  </div>
                ) : null}
                {g.milestones.length ? (
                  <div style={{ marginTop: 8 }}>
                    <small>Milestones</small>
                    {g.milestones.map((m) => (
                      <div key={m.id} className="item">
                        <button
                          type="button"
                          className={`btn icon ${m.done_at ? 'on' : ''}`}
                          onClick={() => void setMilestone(g, m)}
                          aria-label={m.done_at ? `Reopen milestone ${m.title}` : `Complete milestone ${m.title}`}
                        >
                          <Icon name={m.done_at ? 'check' : 'circle'} />
                        </button>
                        <span className={`grow title ${m.done_at ? '' : ''}`} style={m.done_at ? { textDecoration: 'line-through', color: 'var(--dim)' } : undefined}>
                          {m.title}
                        </span>
                        {m.target_date ? <small>{shortDate(m.target_date)}</small> : null}
                        {m.done_at ? <span className="pill ok">done {shortDate(m.done_at)}</span> : null}
                      </div>
                    ))}
                  </div>
                ) : null}
                {g.history?.length > 1 ? (
                  <details style={{ marginTop: 6 }}>
                    <summary className="muted">Progress history ({g.history.length} points)</summary>
                    <div className="row tight">
                      {[...g.history]
                        .sort((a, b) => a.date.localeCompare(b.date))
                        .slice(-12)
                        .map((h) => (
                          <span key={h.date} className="pill">
                            {shortDate(h.date)}: {h.value}
                          </span>
                        ))}
                    </div>
                  </details>
                ) : null}
              </Card>
            );
          })
      )}

      {editing ? (
        <RecordForm
          open
          title={editing.id ? 'Edit goal' : 'New goal'}
          fields={fields}
          initial={initial(editing.id)}
          onClose={() => setEditing(null)}
          onSubmit={(v) => submit(editing.id, v)}
        />
      ) : null}
      {confirmEl}
    </>
  );
}

/** Keep milestone completions across edits when the title still exists. */
function mergeMilestones(prev: Milestone[], next: Milestone[]): Milestone[] {
  return next.map((n) => {
    const match = prev.find((p) => p.title === n.title);
    return match ? { ...n, id: match.id, done_at: match.done_at } : n;
  });
}
