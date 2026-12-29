import { useMemo, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { Card, Empty, Tabs, useConfirm, useToast } from '../components/ui';
import { Icon } from '../components/Icon';
import { RecordForm, type FieldSpec, type FormValues } from '../components/RecordForm';
import { useDate } from '../app/dateCtx';
import { dateLabel, today } from '../domain/dates';
import { buildAgenda, byPriority, byTime, isDone, isOverdue, overdueTasks, tasksForDate, upcomingTasks } from '../domain/tasks';
import { removeRecord, saveRecord, uid, useRecords } from '../db/store';
import type { Activity, Priority, Task, TaskStatus } from '../domain/types';

type Tab = 'today' | 'upcoming' | 'overdue' | 'completed' | 'all';

const PRIORITIES: Priority[] = ['Top3', 'MIT', 'High', 'Normal', 'Low'];
const STATUSES: TaskStatus[] = ['Planned', 'In progress', 'Done', 'Deferred'];

export function TasksPage() {
  const { date } = useDate();
  const records = useRecords();
  const { toast } = useToast();
  const { confirm, confirmEl } = useConfirm();
  const [tab, setTab] = useState<Tab>('today');
  const [editing, setEditing] = useState<{ type: 'task' | 'activity'; id?: string } | null>(null);
  const [detail, setDetail] = useState<Task | Activity | null>(null);

  const tasks = useMemo(() => records.filter((r): r is Task => r.t === 'task'), [records]);
  const activities = useMemo(() => records.filter((r): r is Activity => r.t === 'activity'), [records]);

  const lists = useMemo(() => {
    const todayList = tasksForDate(tasks, date).sort((a, b) => byPriority(a, b) || byTime(a, b));
    const done = tasks
      .filter((t) => isDone(t, date) || (t.status === 'Done' && t.date <= date))
      .sort((a, b) => b.date.localeCompare(a.date));
    return {
      today: todayList,
      upcoming: upcomingTasks(tasks, date).sort((a, b) => (a.deadline ?? a.date).localeCompare(b.deadline ?? b.date)),
      overdue: overdueTasks(tasks, date).sort((a, b) => a.date.localeCompare(b.date)),
      completed: done,
      all: [...tasks].sort((a, b) => b.date.localeCompare(a.date)),
    };
  }, [tasks, date]);

  const dayActivities = activities.filter((a) => a.date === date).sort(byTime);
  const agenda = buildAgenda(tasks, activities, date);

  const toggleTask = async (t: Task) => {
    const doneMap = { ...(t.done ?? {}) };
    if (doneMap[date]) delete doneMap[date];
    else doneMap[date] = true;
    await saveRecord({ ...t, done: doneMap, status: doneMap[date] ? 'Done' : 'Planned' } as Task);
    toast(doneMap[date] ? 'Task completed' : 'Task reopened', 'ok');
  };

  const remove = async (rec: Task | Activity) => {
    if (await confirm(`Delete “${rec.title}” permanently? This also updates analytics.`, 'Delete')) {
      await removeRecord(rec.id);
      toast('Deleted', 'ok');
      setDetail(null);
    }
  };

  const openEdit = (type: 'task' | 'activity', id?: string) => setEditing({ type, id });

  const fieldsFor = (type: 'task' | 'activity'): FieldSpec[] =>
    type === 'task'
      ? [
          { name: 'title', label: 'Title', required: true, full: true, placeholder: 'What needs doing?' },
          { name: 'date', label: 'Date', type: 'date', required: true },
          { name: 'deadline', label: 'Deadline (optional)', type: 'date' },
          { name: 'start_time', label: 'Start time', type: 'time' },
          { name: 'end_time', label: 'End time', type: 'time' },
          { name: 'priority', label: 'Priority', type: 'select', options: PRIORITIES.map((p) => ({ value: p, label: p })) },
          { name: 'status', label: 'Status', type: 'select', options: STATUSES.map((s) => ({ value: s, label: s })) },
          { name: 'category', label: 'Category', placeholder: 'e.g. Work' },
          { name: 'repeat', label: 'Repeat', type: 'select', options: ['None', 'Daily', 'Weekdays', 'Weekly'].map((r) => ({ value: r, label: r })) },
          { name: 'estimate_min', label: 'Estimate (min)', type: 'number', min: 0, step: 5 },
          { name: 'actual_min', label: 'Actual (min)', type: 'number', min: 0, step: 5 },
          { name: 'notes', label: 'Notes', type: 'textarea', full: true },
        ]
      : [
          { name: 'title', label: 'Title', required: true, full: true, placeholder: 'Logged or planned event' },
          { name: 'date', label: 'Date', type: 'date', required: true },
          { name: 'start_time', label: 'Start time', type: 'time' },
          { name: 'end_time', label: 'End time', type: 'time' },
          { name: 'category', label: 'Category', placeholder: 'e.g. Meeting' },
          { name: 'notes', label: 'Notes', type: 'textarea', full: true },
        ];

  const initialFor = (type: 'task' | 'activity', id?: string): FormValues => {
    const rec = id ? records.find((r) => r.id === id) : null;
    const base = type === 'task'
      ? { priority: 'Normal', status: 'Planned', repeat: 'None' }
      : {};
    return {
      ...(base as Record<string, string>),
      date,
      ...(rec ? flatten(rec as any) : {}),
    };
  };

  const submit = async (type: 'task' | 'activity', id: string | undefined, v: FormValues) => {
    if (!v.title.trim()) return toast('Title cannot be blank.', 'err');
    if (type === 'task') {
      const rec: Task = {
        id: id ?? uid(),
        t: 'task',
        title: v.title.trim(),
        date: v.date,
        deadline: v.deadline || undefined,
        start_time: v.start_time || undefined,
        end_time: v.end_time || undefined,
        priority: (v.priority as Priority) || 'Normal',
        status: (v.status as TaskStatus) || 'Planned',
        category: v.category?.trim() || undefined,
        repeat: (v.repeat as Task['repeat']) || 'None',
        estimate_min: v.estimate_min ? Number(v.estimate_min) : undefined,
        actual_min: v.actual_min ? Number(v.actual_min) : undefined,
        notes: v.notes?.trim() || undefined,
        done: id ? ((records.find((r) => r.id === id) as Task)?.done ?? {}) : {},
        created_at: 0,
        updated_at: 0,
      };
      await saveRecord(rec);
    } else {
      const rec: Activity = {
        id: id ?? uid(),
        t: 'activity',
        title: v.title.trim(),
        date: v.date,
        start_time: v.start_time || undefined,
        end_time: v.end_time || undefined,
        category: v.category?.trim() || undefined,
        notes: v.notes?.trim() || undefined,
        created_at: 0,
        updated_at: 0,
      };
      await saveRecord(rec);
    }
    toast('Saved', 'ok');
    setEditing(null);
  };

  const counts = {
    today: lists.today.length,
    upcoming: lists.upcoming.length,
    overdue: lists.overdue.length,
    completed: lists.completed.length,
    all: lists.all.length,
  };

  const renderList = (items: (Task | Activity)[], emptyTitle: string, emptyHint: string, showDate = false) =>
    items.length === 0 ? (
      <Empty icon="list" title={emptyTitle} hint={emptyHint} />
    ) : (
      <div>
        {items.map((rec) => {
          const t = rec.t === 'task' ? (rec as Task) : null;
          const a = rec.t === 'activity' ? (rec as Activity) : null;
          const doneToday = t ? isDone(t, date) : false;
          const late = t ? isOverdue(t, today()) : false;
          return (
            <div key={rec.id} className={`item ${doneToday ? 'done' : ''}`}>
              {t ? (
                <button
                  type="button"
                  className={`btn icon ${doneToday ? 'on' : ''}`}
                  onClick={() => void toggleTask(t)}
                  aria-label={doneToday ? `Mark “${t.title}” not done` : `Mark “${t.title}” done`}
                  title={doneToday ? 'Mark not done' : 'Mark done'}
                >
                  <Icon name={doneToday ? 'check' : 'circle'} />
                </button>
              ) : (
                <span className="pill info">activity</span>
              )}
              <button type="button" className="grow" style={{ background: 'none', border: 0, textAlign: 'left', padding: 0, cursor: 'pointer' }} onClick={() => setDetail(rec)}>
                <div className="title">{rec.title}</div>
                <div className="sub">
                  {showDate ? `${dateLabel(rec.date)} · ` : ''}
                  {t?.start_time ? `${t.start_time}${t.end_time ? `–${t.end_time}` : ''} · ` : ''}
                  {a?.start_time ? `${a.start_time}${a.end_time ? `–${a.end_time}` : ''} · ` : ''}
                  {t?.priority && t.priority !== 'Normal' ? `${t.priority} · ` : ''}
                  {rec.category ?? ''}
                  {t?.repeat && t.repeat !== 'None' ? ` · repeats ${t.repeat.toLowerCase()}` : ''}
                  {late && !doneToday ? <span className="pill hi" style={{ marginLeft: 6 }}>overdue</span> : null}
                </div>
              </button>
              <button type="button" className="btn icon ghost" onClick={() => openEdit(rec.t === 'task' ? 'task' : 'activity', rec.id)} aria-label={`Edit ${rec.title}`} title="Edit">
                <Icon name="edit" />
              </button>
              <button type="button" className="btn icon ghost danger" onClick={() => void remove(rec)} aria-label={`Delete ${rec.title}`} title="Delete">
                <Icon name="trash" />
              </button>
            </div>
          );
        })}
      </div>
    );

  const editRec = editing ? (editing.id ? records.find((r) => r.id === editing.id) : null) : null;

  return (
    <>
      <PageHeader
        title="Tasks & activities"
        showDate
        actions={
          <>
            <button type="button" className="btn primary" onClick={() => openEdit('task')}>
              <Icon name="plus" /> Task
            </button>
            <button type="button" className="btn" onClick={() => openEdit('activity')}>
              <Icon name="plus" /> Activity
            </button>
          </>
        }
      />
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'today', label: `Today (${counts.today})` },
          { value: 'upcoming', label: `Upcoming (${counts.upcoming})` },
          { value: 'overdue', label: `Overdue (${counts.overdue})` },
          { value: 'completed', label: `Completed (${counts.completed})` },
          { value: 'all', label: `All (${counts.all})` },
        ]}
      />
      {tab === 'today' ? (
        <div className="dash">
          <div className="dash-col">
            <Card title={`Agenda — ${dateLabel(date)}`} icon="clock">
              {agenda.length === 0 ? (
                <Empty icon="list" title="Nothing planned" hint="Add a task or activity to build today’s agenda." action={
                  <button type="button" className="btn primary sm" onClick={() => openEdit('task')}><Icon name="plus" /> Add task</button>
                } />
              ) : (
                <div className="timeline">
                  {agenda.map((it) => (
                    <div key={it.id} className={`tl-item ${it.kind === 'task' && it.done ? 'ac' : ''}`}>
                      <div className="tl-time">{it.time ?? 'all day'} · {it.kind}</div>
                      <div className={it.kind === 'task' && it.done ? 'title' : 'title'} style={it.kind === 'task' && it.done ? { textDecoration: 'line-through', color: 'var(--dim)' } : undefined}>
                        {it.title}
                      </div>
                      {it.priority && it.priority !== 'Normal' ? <span className="pill">{it.priority}</span> : null}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
          <div className="dash-col">
            <Card title={`Activities (${dayActivities.length})`} icon="flag">
              {renderList(dayActivities, 'No activities', 'Log events as they happen.', false)}
            </Card>
          </div>
        </div>
      ) : null}
      <Card title={tab === 'today' ? 'Tasks for this day' : tab[0].toUpperCase() + tab.slice(1)} icon="list">
        {renderList(
          lists[tab],
          tab === 'overdue' ? 'Nothing overdue' : tab === 'completed' ? 'No completed tasks yet' : 'No tasks here',
          tab === 'overdue' ? 'You’re all caught up.' : 'Create one with the Task button above.',
          tab !== 'today',
        )}
      </Card>

      {editing ? (
        <RecordForm
          open
          title={`${editRec ? 'Edit' : 'Add'} ${editing.type}`}
          fields={fieldsFor(editing.type)}
          initial={initialFor(editing.type, editing.id)}
          onClose={() => setEditing(null)}
          onSubmit={(v) => submit(editing.type, editing.id, v)}
        />
      ) : null}

      {detail ? (
        <RecordForm
          open
          title={detail.title}
          fields={fieldsFor(detail.t === 'task' ? 'task' : 'activity')}
          initial={initialFor(detail.t === 'task' ? 'task' : 'activity', detail.id)}
          onClose={() => setDetail(null)}
          onSubmit={(v) => submit(detail.t === 'task' ? 'task' : 'activity', detail.id, v)}
          dangerAction={
            <button type="button" className="btn danger-btn" onClick={() => void remove(detail)}>
              <Icon name="trash" /> Delete
            </button>
          }
        />
      ) : null}
      {confirmEl}
    </>
  );
}

function flatten(rec: Record<string, any>): FormValues {
  const out: FormValues = {};
  for (const [k, v] of Object.entries(rec)) {
    if (v == null || typeof v === 'object') continue;
    out[k] = String(v);
  }
  return out;
}
