import { useMemo, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { Bar, Card, Empty, useConfirm, useToast } from '../components/ui';
import { Icon } from '../components/Icon';
import { RecordForm } from '../components/RecordForm';
import { useDate } from '../app/dateCtx';
import { last } from '../domain/dates';
import { removeRecord, saveRecord, saveSettings, uid, useRecords, useSettings } from '../db/store';
import type { Water } from '../domain/types';

export function WaterPage() {
  const { date, setDate } = useDate();
  const records = useRecords();
  const settings = useSettings();
  const { toast } = useToast();
  const { confirm, confirmEl } = useConfirm();
  const [custom, setCustom] = useState(false);
  const [editingSettings, setEditingSettings] = useState(false);

  const waters = useMemo(() => records.filter((r): r is Water => r.t === 'water'), [records]);
  const dayTotal = waters.filter((w) => w.date === date).reduce((n, w) => n + w.amount, 0);
  const targetMl = settings.water_unit === 'l' ? settings.water_target * 1000 : settings.water_target;
  const remaining = Math.max(0, targetMl - dayTotal);
  const week = last(7);
  const weekAvg = Math.round(week.reduce((n, d) => n + waters.filter((w) => w.date === d).reduce((s, w) => s + w.amount, 0), 0) / 7);

  const add = async (ml: number) => {
    if (!Number.isFinite(ml) || ml <= 0) return toast('Enter a positive amount.', 'err');
    const dup = waters.some((w) => w.amount === ml && w.date === date && Date.now() - w.updated_at < 800);
    if (dup) return;
    await saveRecord({ id: uid(), t: 'water', date, amount: Math.round(ml), created_at: 0, updated_at: 0 } as Water);
    toast(`+${Math.round(ml)} ml`, 'ok');
  };

  const quick = [150, 250, 500, settings.bottle_size];

  return (
    <>
      <PageHeader
        title="Water"
        showDate
        actions={
          <button type="button" className="btn" onClick={() => setEditingSettings(true)}>
            <Icon name="gear" /> Target
          </button>
        }
      />
      <div className="grid">
        <Card title="Today" icon="drop">
          <div className="big">
            {dayTotal} <small>/ {targetMl} ml</small>
          </div>
          <Bar pct={targetMl ? Math.min(100, (dayTotal / targetMl) * 100) : 0} tall />
          <div className="kv">
            <small>{remaining} ml remaining</small>
            <small>{waters.filter((w) => w.date === date).length} entries</small>
          </div>
        </Card>
        <Card title="7-day average" icon="chart">
          <div className="big">{weekAvg} <small>ml/day</small></div>
          <small>Logged days: {week.filter((d) => waters.some((w) => w.date === d)).length} of 7</small>
        </Card>
        <Card title="Quick add" icon="plus">
          <div className="row tight">
            {quick.map((a) => (
              <button key={a} type="button" className="btn" onClick={() => void add(a)}>
                +{a} ml
              </button>
            ))}
            <button type="button" className="btn" onClick={() => setCustom(true)}>
              Custom
            </button>
          </div>
          <small>Double-clicks are ignored within a second to prevent duplicate entries.</small>
        </Card>
      </div>

      <Card title="Daily history (last 14 days)" icon="cal">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th className="num">Total</th>
              <th className="num">Target</th>
              <th>Progress</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {last(14)
              .slice()
              .reverse()
              .map((d) => {
                const list = waters.filter((w) => w.date === d);
                const total = list.reduce((n, w) => n + w.amount, 0);
                return (
                  <tr key={d}>
                    <td>
                      <button type="button" className="btn sm ghost" onClick={() => setDate(d)}>
                        {d}
                      </button>
                    </td>
                    <td className="num">{total || '—'} ml</td>
                    <td className="num">{targetMl} ml</td>
                    <td style={{ minWidth: 120 }}>
                      <Bar pct={targetMl ? Math.min(100, (total / targetMl) * 100) : 0} />
                    </td>
                    <td>
                      {list.map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          className="btn sm danger-btn"
                          title={`Delete +${w.amount} ml`}
                          onClick={async () => {
                            if (await confirm(`Delete the ${w.amount} ml entry from ${d}?`, 'Delete')) {
                              await removeRecord(w.id);
                              toast('Entry deleted', 'ok');
                            }
                          }}
                        >
                          <Icon name="trash" />
                        </button>
                      ))}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
        {waters.length === 0 ? <Empty icon="drop" title="No water logged yet" hint="Use quick add to record your first glass." /> : null}
      </Card>

      {custom ? (
        <RecordForm
          open
          title="Custom water amount"
          fields={[{ name: 'amount', label: `Amount (${settings.water_unit})`, type: 'number', required: true, min: 1, step: 10 }]}
          initial={{ amount: '' }}
          onClose={() => setCustom(false)}
          onSubmit={async (v) => {
            const n = Number(v.amount);
            if (!Number.isFinite(n) || n <= 0) return toast('Enter a positive amount.', 'err');
            await add(settings.water_unit === 'l' ? n * 1000 : n);
            setCustom(false);
          }}
        />
      ) : null}

      {editingSettings ? (
        <RecordForm
          open
          title="Water target"
          fields={[
            { name: 'water_target', label: 'Daily target', type: 'number', required: true, min: 1 },
            { name: 'water_unit', label: 'Unit', type: 'select', options: [{ value: 'ml', label: 'ml' }, { value: 'l', label: 'litre' }] },
            { name: 'bottle_size', label: 'Bottle / glass size', type: 'number', min: 1 },
          ]}
          initial={{ water_target: String(settings.water_target), water_unit: settings.water_unit, bottle_size: String(settings.bottle_size) }}
          onClose={() => setEditingSettings(false)}
          onSubmit={async (v) => {
            const t = Number(v.water_target);
            const b = Number(v.bottle_size);
            if (!Number.isFinite(t) || t <= 0) return toast('Target must be positive.', 'err');
            await saveSettings({ water_target: t, water_unit: v.water_unit as 'ml' | 'l', bottle_size: Number.isFinite(b) && b > 0 ? b : settings.bottle_size });
            setEditingSettings(false);
            toast('Target saved', 'ok');
          }}
        />
      ) : null}
      {confirmEl}
    </>
  );
}
