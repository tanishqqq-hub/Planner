import { useMemo, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { Bar, Card, Empty, Tabs, useConfirm, useToast } from '../components/ui';
import { Icon } from '../components/Icon';
import { RecordForm, type FieldSpec } from '../components/RecordForm';
import { BarChart } from '../components/charts';
import { useDate } from '../app/dateCtx';
import { last, sleepHours, type Ymd } from '../domain/dates';
import { removeRecord, saveRecord, uid, useRecords, useSettings } from '../db/store';
import type { Sleep } from '../domain/types';

type Tab = 'log' | 'history';

export function SleepPage() {
  const { date, setDate } = useDate();
  const records = useRecords();
  const settings = useSettings();
  const { toast } = useToast();
  const { confirm, confirmEl } = useConfirm();
  const [tab, setTab] = useState<Tab>('log');
  const [editing, setEditing] = useState<{ id?: string } | null>(null);

  const sleeps = useMemo(() => records.filter((r): r is Sleep => r.t === 'sleep'), [records]);
  const onePerDay = useMemo(() => {
    const map = new Map<Ymd, Sleep>();
    for (const s of [...sleeps].sort((a, b) => b.updated_at - a.updated_at)) {
      if (!map.has(s.date)) map.set(s.date, s);
    }
    return map;
  }, [sleeps]);

  const current = onePerDay.get(date);
  const hours = current ? sleepHours(current.bedtime, current.wake_time) : null;
  const week = last(7);
  const weekHours = week.map((d) => {
    const s = onePerDay.get(d);
    return s ? sleepHours(s.bedtime, s.wake_time) : null;
  });
  const weekAvg = weekHours.some((h) => h != null)
    ? Math.round((weekHours.reduce<number>((n, h) => n + (h ?? 0), 0) / weekHours.filter((h) => h != null).length) * 10) / 10
    : null;
  const onTarget30 = last(30).filter((d) => {
    const s = onePerDay.get(d);
    return s && sleepHours(s.bedtime, s.wake_time) >= settings.sleep_target;
  }).length;

  const fields: FieldSpec[] = [
    { name: 'date', label: 'Date', type: 'date', required: true, hint: 'The night you woke up on' },
    { name: 'bedtime', label: 'Bedtime', type: 'time', required: true },
    { name: 'wake_time', label: 'Wake time', type: 'time', required: true },
    { name: 'quality', label: 'Quality (1–10)', type: 'number', min: 1, max: 10 },
    { name: 'notes', label: 'Notes', type: 'textarea', full: true },
  ];

  const submit = async (id: string | undefined, v: Record<string, string>) => {
    if (!v.bedtime || !v.wake_time) return toast('Bedtime and wake time are required.', 'err');
    const h = sleepHours(v.bedtime, v.wake_time);
    if (h <= 0 || h > 24) return toast('Check the times — duration must be positive.', 'err');
    const rec: Sleep = {
      id: id ?? uid(),
      t: 'sleep',
      date: v.date,
      bedtime: v.bedtime,
      wake_time: v.wake_time,
      quality: v.quality ? Math.min(10, Math.max(1, Number(v.quality))) : undefined,
      notes: v.notes?.trim() || undefined,
      created_at: 0,
      updated_at: 0,
    };
    // one record per date: replace existing for that date when adding
    if (!id) {
      const existing = onePerDay.get(v.date);
      if (existing) rec.id = existing.id;
    }
    await saveRecord(rec);
    toast(`Saved — ${Math.round(h * 10) / 10} h (crosses midnight correctly)`, 'ok');
    setEditing(null);
  };

  const points = last(30).map((d) => {
    const s = onePerDay.get(d);
    return { date: d, value: s ? sleepHours(s.bedtime, s.wake_time) : null };
  });

  return (
    <>
      <PageHeader
        title="Sleep"
        showDate
        actions={
          <button type="button" className="btn primary" onClick={() => setEditing({})}>
            <Icon name="plus" /> Log sleep
          </button>
        }
      />
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'log', label: 'Summary' },
          { value: 'history', label: `History (${sleeps.length})` },
        ]}
      />
      {tab === 'log' ? (
        <>
          <div className="grid">
            <Card title={`Sleep on ${date}`} icon="moon">
              <div className="big">{hours == null ? 'No data' : `${Math.round(hours * 10) / 10} h`}</div>
              {current ? (
                <>
                  <div className="kv">
                    <small>
                      {current.bedtime} → {current.wake_time}
                    </small>
                    <small>quality {current.quality ?? '—'}/10</small>
                  </div>
                  <Bar pct={settings.sleep_target ? Math.min(100, (hours! / settings.sleep_target) * 100) : 0} tall />
                  <div className="row tight">
                    <button type="button" className="btn sm" onClick={() => setEditing({ id: current.id })}>
                      <Icon name="edit" /> Edit
                    </button>
                    <button
                      type="button"
                      className="btn sm danger-btn"
                      onClick={async () => {
                        if (await confirm('Delete this sleep record?', 'Delete')) {
                          await removeRecord(current.id);
                          toast('Deleted', 'ok');
                        }
                      }}
                    >
                      <Icon name="trash" />
                    </button>
                  </div>
                </>
              ) : (
                <Empty icon="moon" title="No sleep logged" hint="Bedtime and wake time — overnight spans are handled." action={
                  <button type="button" className="btn primary sm" onClick={() => setEditing({})}>Log last night</button>
                } />
              )}
            </Card>
            <Card title="7-day average" icon="chart">
              <div className="big">{weekAvg == null ? 'No data' : `${weekAvg} h`}</div>
              <small>Target {settings.sleep_target} h · nights logged {weekHours.filter((h) => h != null).length}/7</small>
            </Card>
            <Card title="On target (30 nights)" icon="target">
              <div className="big">
                {onTarget30} <small>/ {last(30).filter((d) => onePerDay.has(d)).length} logged</small>
              </div>
              <small>Nights reaching {settings.sleep_target} h. Unlogged nights are not counted.</small>
            </Card>
          </div>
          <Card title="Sleep hours — last 30 days" icon="chart">
            <BarChart points={points} title="Sleep hours" unit=" h" color="#8fb8f0" />
          </Card>
        </>
      ) : (
        <Card title="All sleep records" icon="list">
          {sleeps.length === 0 ? (
            <Empty icon="moon" title="No records" hint="Log a night to start building trends." />
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Bedtime</th>
                  <th>Wake</th>
                  <th className="num">Duration</th>
                  <th className="num">Quality</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {[...sleeps]
                  .sort((a, b) => b.date.localeCompare(a.date))
                  .map((s) => (
                    <tr key={s.id}>
                      <td>
                        <button type="button" className="btn sm ghost" onClick={() => setDate(s.date)}>
                          {s.date}
                        </button>
                      </td>
                      <td>{s.bedtime}</td>
                      <td>{s.wake_time}</td>
                      <td className="num">{Math.round(sleepHours(s.bedtime, s.wake_time) * 10) / 10} h</td>
                      <td className="num">{s.quality ?? '—'}</td>
                      <td className="row tight" style={{ justifyContent: 'flex-end' }}>
                        <button type="button" className="btn sm" onClick={() => setEditing({ id: s.id })} aria-label="Edit">
                          <Icon name="edit" />
                        </button>
                        <button
                          type="button"
                          className="btn sm danger-btn"
                          aria-label="Delete"
                          onClick={async () => {
                            if (await confirm(`Delete sleep record from ${s.date}?`, 'Delete')) {
                              await removeRecord(s.id);
                              toast('Deleted', 'ok');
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

      {editing ? (
        <RecordForm
          open
          title={editing.id ? 'Edit sleep' : 'Log sleep'}
          fields={fields}
          initial={
            editing.id
              ? (() => {
                  const s = sleeps.find((x) => x.id === editing.id)!;
                  return { date: s.date, bedtime: s.bedtime, wake_time: s.wake_time, quality: s.quality ? String(s.quality) : '', notes: s.notes ?? '' };
                })()
              : { date, bedtime: '23:00', wake_time: '07:00' }
          }
          onClose={() => setEditing(null)}
          onSubmit={(v) => submit(editing.id, v)}
        />
      ) : null}
      {confirmEl}
    </>
  );
}
