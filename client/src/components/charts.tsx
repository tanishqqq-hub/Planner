import { useState } from 'react';
import { shortDate, type Ymd } from '../domain/dates';
import { Empty } from './ui';

export interface Point {
  date: Ymd;
  value: number | null;
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const exp = Math.floor(Math.log10(v));
  const base = 10 ** exp;
  const n = v / base;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * base;
}

/** Bar chart with y-axis labels, x-axis dates, hover tooltips and empty state. */
export function BarChart({
  points,
  title,
  unit = '',
  color = 'var(--ac-dim)',
  height = 130,
  format = (v: number) => `${Math.round(v * 10) / 10}${unit}`,
}: {
  points: Point[];
  title: string;
  unit?: string;
  color?: string;
  height?: number;
  format?: (v: number) => string;
}) {
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const vals = points.map((p) => p.value);
  const present = vals.filter((v): v is number => v != null);
  if (!present.length) {
    return <Empty icon="chart" title="No data yet" hint={`Nothing logged for ${title.toLowerCase()} in this period.`} />;
  }
  const max = niceMax(Math.max(...present));
  const w = 1000;
  const gap = points.length > 60 ? 1 : points.length > 30 ? 2 : 4;
  const bw = Math.max(1.5, w / points.length - gap);
  const first = points.find((p) => p.value != null)?.date;
  const lastP = [...points].reverse().find((p) => p.value != null)?.date;
  const avg = present.reduce((a, b) => a + b, 0) / present.length;
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" role="img" aria-label={`${title} chart`}>
        {[0.25, 0.5, 0.75, 1].map((g) => (
          <line key={g} x1="0" x2={w} y1={height - g * (height - 8)} y2={height - g * (height - 8)} stroke="var(--line)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        {points.map((p, i) => {
          if (p.value == null) return null;
          const h = (p.value / max) * (height - 10);
          const x = (i * w) / points.length + gap / 2;
          return (
            <rect
              key={p.date}
              className="bar-g"
              x={x}
              y={height - h}
              width={bw}
              height={Math.max(h, 1)}
              rx={Math.min(3, bw / 2)}
              fill={color}
              onMouseEnter={(e) => setHover({ i, x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY })}
              onMouseLeave={() => setHover(null)}
            >
              <title>{`${p.date}: ${format(p.value)}`}</title>
            </rect>
          );
        })}
        {hover && points[hover.i] ? (
          <g pointerEvents="none">
            <rect
              x={Math.min(Math.max(hover.x - 60, 0), w - 130)}
              y={4}
              width={130}
              height={22}
              rx={5}
              fill="#23262bf2"
              stroke="var(--line)"
              vectorEffect="non-scaling-stroke"
            />
            <text
              x={Math.min(Math.max(hover.x - 60, 0), w - 130) + 8}
              y={19}
              fill="#e7e9ec"
              fontSize="12"
              style={{ fontFamily: 'inherit' }}
            >
              {`${shortDate(points[hover.i].date)} · ${format(points[hover.i].value ?? 0)}`}
            </text>
          </g>
        ) : null}
      </svg>
      <div className="axis">
        <span>{first ? shortDate(first) : ''}</span>
        <span>
          avg {format(avg)} · peak {format(Math.max(...present))}
        </span>
        <span>{lastP ? shortDate(lastP) : ''}</span>
      </div>
    </div>
  );
}

/** Multi-series line chart (used for macro / goal progress trends). */
export function LineChart({
  series,
  title,
  height = 130,
  format = (v: number) => String(Math.round(v * 10) / 10),
}: {
  series: { name: string; color: string; points: Point[] }[];
  title: string;
  height?: number;
  format?: (v: number) => string;
}) {
  const anyData = series.some((s) => s.points.some((p) => p.value != null));
  if (!anyData) return <Empty icon="chart" title="No data yet" hint={`Nothing logged for ${title.toLowerCase()} in this period.`} />;
  const dates = [...new Set(series.flatMap((s) => s.points.map((p) => p.date)))].sort();
  const allVals = series.flatMap((s) => s.points.map((p) => p.value).filter((v): v is number => v != null));
  const max = niceMax(Math.max(...allVals, 1));
  const w = 1000;
  const xOf = (d: Ymd) => {
    const i = dates.indexOf(d);
    return dates.length > 1 ? (i / (dates.length - 1)) * (w - 10) + 5 : w / 2;
  };
  const yOf = (v: number) => height - 8 - (v / max) * (height - 16);
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" role="img" aria-label={`${title} chart`}>
        {[0.25, 0.5, 0.75, 1].map((g) => (
          <line key={g} x1="0" x2={w} y1={height - g * (height - 8)} y2={height - g * (height - 8)} stroke="var(--line)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        {series.map((s) => {
          const pts = s.points.filter((p) => p.value != null) as { date: Ymd; value: number }[];
          if (pts.length < 1) return null;
          const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.date)},${yOf(p.value)}`).join(' ');
          return (
            <g key={s.name}>
              <path d={d} fill="none" stroke={s.color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
              {pts.map((p) => (
                <circle key={p.date} cx={xOf(p.date)} cy={yOf(p.value)} r="8" fill={s.color} opacity="0">
                  <title>{`${s.name} · ${p.date}: ${format(p.value)}`}</title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>
      <div className="axis">
        <span>{dates[0] ? shortDate(dates[0]) : ''}</span>
        <span>{title}</span>
        <span>{dates[dates.length - 1] ? shortDate(dates[dates.length - 1]) : ''}</span>
      </div>
      <div className="legend">
        {series.map((s) => (
          <span key={s.name}>
            <i style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Heatmap grid for habit history (7 rows × N weeks). */
export function Heatmap({ days: ds, isOn, isSkip, onPick }: { days: Ymd[]; isOn: (d: Ymd) => boolean; isSkip: (d: Ymd) => boolean; onPick?: (d: Ymd) => void }) {
  const todayStr = new Date();
  const todayY = `${todayStr.getFullYear()}-${String(todayStr.getMonth() + 1).padStart(2, '0')}-${String(todayStr.getDate()).padStart(2, '0')}`;
  return (
    <div className="heat" role="grid" aria-label="Habit history heatmap">
      {ds.map((d) => {
        const cls = d > todayY ? 'future' : isOn(d) ? 'on' : isSkip(d) ? 'skip' : '';
        return (
          <i
            key={d}
            role="gridcell"
            className={cls}
            title={`${d}${isOn(d) ? ' · done' : isSkip(d) ? ' · skipped' : ''}`}
            onClick={onPick ? () => onPick(d) : undefined}
            style={onPick ? { cursor: 'pointer' } : undefined}
          />
        );
      })}
    </div>
  );
}
