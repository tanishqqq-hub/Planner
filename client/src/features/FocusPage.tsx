import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { Bar, Card, Empty, useConfirm, useToast } from '../components/ui';
import { Icon } from '../components/Icon';
import { RecordForm } from '../components/RecordForm';
import { BarChart } from '../components/charts';
import { last, today } from '../domain/dates';
import { removeRecord, saveRecord, saveSettings, uid, useRecords, useSettings } from '../db/store';
import type { FocusSession, Task } from '../domain/types';

type Phase = 'idle' | 'running' | 'paused' | 'break';

interface ActiveTimer {
  kind: 'Focus' | 'Break';
  /** absent = countdown (backward compat with previously stored timers) */
  mode?: 'countdown' | 'stopwatch';
  remaining: number; // countdown: seconds left · stopwatch: seconds elapsed so far
  startedAt: number; // wall-clock ms when current run segment started
  duration: number; // countdown: total seconds of the current run segment · stopwatch: 0
  base?: number; // stopwatch: accumulated seconds before the current run segment
  paused?: boolean;
  task_id?: string;
}

function loadTimer(): ActiveTimer | null {
  try {
    const raw = localStorage.getItem(TIMER_KEY);
    if (!raw) return null;
    const t = JSON.parse(raw) as ActiveTimer;
    if (typeof t.duration !== 'number' || typeof t.startedAt !== 'number') return null;
    if (t.paused) return { ...t, remaining: Math.max(0, t.remaining ?? 0) };
    const elapsed = Math.floor((Date.now() - t.startedAt) / 1000);
    if (t.mode === 'stopwatch') return { ...t, remaining: Math.max(0, (t.base ?? 0) + elapsed) };
    return { ...t, remaining: Math.max(0, t.duration - elapsed) };
  } catch {
    return null;
  }
}

const TIMER_KEY = 'life-planner.timer.v1';

/* ---------- audio: WebAudio chime, unlocked on first user gesture ---------- */
let audioCtx: AudioContext | null = null;
let audioUnlocked = false;

function ensureAudio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext ?? (window as any).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') void audioCtx.resume();
  return audioCtx;
}

export function unlockAudio() {
  const ctx = ensureAudio();
  if (ctx && ctx.state === 'running') audioUnlocked = true;
}

export function playChime(volume = 0.7): { ok: boolean; reason?: string } {
  const ctx = ensureAudio();
  if (!ctx) return { ok: false, reason: 'Web Audio is not supported in this browser.' };
  if (ctx.state !== 'running') return { ok: false, reason: 'Audio is blocked until you interact with the page once (browser autoplay policy).' };
  try {
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(1, volume));
    gain.connect(ctx.destination);
    // pleasant 3-note chime
    [880, 1108.7, 1318.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, now + i * 0.22);
      g.gain.linearRampToValueAtTime(0.9, now + i * 0.22 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.22 + 0.6);
      osc.connect(g);
      g.connect(gain);
      osc.start(now + i * 0.22);
      osc.stop(now + i * 0.22 + 0.7);
    });
    audioUnlocked = true;
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: `Could not play sound: ${(e as Error).message}` };
  }
}

function fmt(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function FocusPage() {
  const records = useRecords();
  const settings = useSettings();
  const { toast } = useToast();
  const { confirm, confirmEl } = useConfirm();

  const [active, setActive] = useState<ActiveTimer | null>(() => loadTimer());
  const [phase, setPhase] = useState<Phase>(() => (loadTimer() ? 'running' : 'idle'));
  const [customOpen, setCustomOpen] = useState(false);
  const [linkTask, setLinkTask] = useState<string>('');
  const [soundState, setSoundState] = useState<string>('');
  const [mode, setMode] = useState<'countdown' | 'stopwatch'>('countdown');
  const finishingRef = useRef(false);
  const [focusMin, setFocusMin] = useState(String(settings.focus.focus_min));
  const [breakMin, setBreakMin] = useState(String(settings.focus.break_min));

  const tasks = useMemo(() => records.filter((r): r is Task => r.t === 'task' && r.date <= today()), [records]);
  const sessions = useMemo(() => records.filter((r): r is FocusSession => r.t === 'focus_session'), [records]);

  const persistTimer = useCallback((t: ActiveTimer | null) => {
    if (t) localStorage.setItem(TIMER_KEY, JSON.stringify(t));
    else localStorage.removeItem(TIMER_KEY);
  }, []);

  // tick every second
  useEffect(() => {
    if (phase !== 'running' || !active) return;
    const iv = setInterval(() => {
      setActive((a) => {
        if (!a) return a;
        const elapsed = Math.floor((Date.now() - a.startedAt) / 1000);
        if (a.mode === 'stopwatch') {
          const next = { ...a, remaining: Math.max(0, (a.base ?? 0) + elapsed) };
          persistTimer(next);
          return next;
        }
        const remaining = Math.max(0, a.duration - elapsed);
        const next = { ...a, remaining };
        persistTimer(next);
        if (remaining === 0) {
          clearInterval(iv);
          completeRef.current(next);
        }
        return next;
      });
    }, 500);
    return () => clearInterval(iv);
  }, [phase, active?.startedAt, active?.duration, active?.base, persistTimer]);

  // completion handler (kept in ref so it can fire once even if effect re-runs)
  const completeRef = useRef<(t: ActiveTimer) => void>(() => {});
  completeRef.current = (t: ActiveTimer) => {
    if (finishingRef.current) return; // idempotency: never double-save
    finishingRef.current = true;
    const s = settings.focus;
    if (t.kind === 'Focus' && s.sound) {
      const r = playChime(s.volume);
      if (!r.ok) setSoundState(r.reason ?? 'Sound blocked');
    }
    if (settings.notify && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification(t.kind === 'Focus' ? 'Focus session complete' : 'Break over', {
          body: t.kind === 'Focus' ? `${Math.round(t.duration / 60)} minutes of focus logged.` : 'Time to get back to it.',
        });
      } catch {
        /* notification failed — non-fatal */
      }
    }
    let note = t.kind === 'Focus' ? 'Session complete — nice work' : 'Break finished';
    let noteKind: 'ok' | 'info' = 'ok';
    if (t.kind === 'Focus') {
      if (t.duration >= 60) {
        const dedupe_key = `focus-${t.startedAt}`;
        const exists = sessions.some((s) => s.dedupe_key === dedupe_key);
        if (!exists) {
          void saveRecord({
            id: uid(),
            t: 'focus_session',
            date: today(),
            minutes: Math.round(t.duration / 60),
            kind: 'Focus',
            task_id: t.task_id,
            completed_at: Date.now(),
            dedupe_key,
            created_at: 0,
            updated_at: 0,
          } as FocusSession).then(() => toast('Focus session saved', 'ok'));
        }
      } else {
        note = 'Session under a minute — not logged';
        noteKind = 'info';
      }
    }
    persistTimer(null);
    setActive(null);
    setPhase('idle');
    finishingRef.current = false;
    toast(note, noteKind);
  };

  // reload-safe: if timer hit zero while away, complete on load
  useEffect(() => {
    if (active && active.remaining === 0 && phase === 'running' && active.mode !== 'stopwatch') {
      completeRef.current(active);
    }
  }, []);

  const start = (minutes: number, kind: 'Focus' | 'Break' = 'Focus') => {
    if (!Number.isFinite(minutes) || minutes <= 0) return toast('Enter a positive number of minutes.', 'err');
    unlockAudio();
    const t: ActiveTimer = {
      kind,
      duration: Math.round(minutes * 60),
      remaining: Math.round(minutes * 60),
      startedAt: Date.now(),
      task_id: linkTask || undefined,
    };
    setActive(t);
    setPhase('running');
    persistTimer(t);
    setSoundState('');
  };

  const startStopwatch = () => {
    unlockAudio();
    const t: ActiveTimer = {
      kind: 'Focus',
      mode: 'stopwatch',
      duration: 0,
      base: 0,
      remaining: 0,
      startedAt: Date.now(),
      task_id: linkTask || undefined,
    };
    setActive(t);
    setPhase('running');
    persistTimer(t);
    setSoundState('');
  };

  const stopwatchElapsed = (t: ActiveTimer): number =>
    t.paused ? t.remaining : (t.base ?? 0) + Math.floor((Date.now() - t.startedAt) / 1000);

  /** Stop the stopwatch and log whatever time accumulated (≥ 1 min). */
  const finishStopwatch = () => {
    if (!active || active.mode !== 'stopwatch') return;
    const elapsed = stopwatchElapsed(active);
    const startedAt = active.startedAt;
    const task_id = active.task_id;
    persistTimer(null);
    setActive(null);
    setPhase('idle');
    if (elapsed < 60) {
      toast('Stopped under a minute — nothing logged', 'info');
      return;
    }
    const minutes = Math.max(1, Math.round(elapsed / 60));
    void saveRecord({
      id: uid(),
      t: 'focus_session',
      date: today(),
      minutes,
      kind: 'Focus',
      task_id,
      completed_at: Date.now(),
      dedupe_key: `focus-${startedAt}`,
      created_at: 0,
      updated_at: 0,
    } as FocusSession).then(() => toast(`${minutes} min saved`, 'ok'));
  };

  const discardStopwatch = async () => {
    if (!(await confirm('Discard this stopwatch time? Nothing will be logged.', 'Discard'))) return;
    persistTimer(null);
    setActive(null);
    setPhase('idle');
    toast('Stopwatch discarded — no session recorded', 'info');
  };

  const pause = () => {
    if (!active) return;
    let remaining = active.remaining;
    if (active.mode === 'stopwatch' && !active.paused) {
      remaining = (active.base ?? 0) + Math.floor((Date.now() - active.startedAt) / 1000);
    }
    const frozen: ActiveTimer = { ...active, paused: true, remaining };
    setActive(frozen);
    setPhase('paused');
    persistTimer(frozen);
  };

  const resume = () => {
    if (!active) return;
    const t: ActiveTimer =
      active.mode === 'stopwatch'
        ? { ...active, paused: false, base: active.remaining, startedAt: Date.now(), remaining: active.remaining }
        : {
            ...active,
            paused: false,
            duration: active.remaining,
            startedAt: Date.now(),
            remaining: active.remaining,
          };
    setActive(t);
    setPhase('running');
    persistTimer(t);
  };

  const reset = async () => {
    if (active && active.mode !== 'stopwatch' && active.kind === 'Focus') {
      const elapsedSec = Math.max(0, active.duration - active.remaining);
      const mins = Math.round(elapsedSec / 60);
      if (elapsedSec >= 60) {
        const startedAt = active.startedAt;
        const task_id = active.task_id;
        const log = await confirm(`Log ${mins} minute${mins === 1 ? '' : 's'} of focus time before cancelling?`, 'Log it');
        persistTimer(null);
        setActive(null);
        setPhase('idle');
        if (log) {
          void saveRecord({
            id: uid(),
            t: 'focus_session',
            date: today(),
            minutes: mins,
            kind: 'Focus',
            task_id,
            completed_at: Date.now(),
            dedupe_key: `focus-${startedAt}`,
            created_at: 0,
            updated_at: 0,
          } as FocusSession).then(() => toast(`${mins} min logged`, 'ok'));
        } else {
          toast('Timer reset — no session recorded', 'info');
        }
        return;
      }
    }
    setActive(null);
    setPhase('idle');
    persistTimer(null);
    toast('Timer reset — no session recorded', 'info');
  };

  const requestNotify = async () => {
    if (typeof Notification === 'undefined') return toast('This browser does not support notifications.', 'err');
    const p = await Notification.requestPermission();
    await saveSettings({ notify: p === 'granted' });
    toast(p === 'granted' ? 'Notifications enabled' : 'Notifications denied by the browser', p === 'granted' ? 'ok' : 'info');
  };

  const testSound = () => {
    unlockAudio();
    const r = playChime(settings.focus.volume);
    setSoundState(r.ok ? '✓ Test sound played' : r.reason ?? 'Blocked');
    if (!r.ok) toast(r.reason ?? 'Sound blocked', 'err');
  };

  const removeSession = async (s: FocusSession) => {
    if (await confirm('Delete this focus session record?', 'Delete')) {
      await removeRecord(s.id);
      toast('Session deleted', 'ok');
    }
  };

  const points = last(30).map((d) => {
    const mins = sessions.filter((s) => s.date === d && s.kind === 'Focus').reduce((n, s) => n + s.minutes, 0);
    return { date: d, value: mins ? mins : null };
  });
  const weekMins = sessions
    .filter((s) => last(7).includes(s.date) && s.kind === 'Focus')
    .reduce((n, s) => n + s.minutes, 0);

  return (
    <>
      <PageHeader title="Focus" showDate />
      <div className="dash">
        <div className="dash-col">
          <Card
            title={
              phase === 'idle' || !active
                ? 'Focus timer'
                : active.mode === 'stopwatch'
                  ? phase === 'paused'
                    ? 'Stopwatch — paused'
                    : 'Stopwatch'
                  : phase === 'paused'
                    ? 'Paused'
                    : active.kind === 'Break'
                      ? 'Break'
                      : 'Focusing'
            }
            icon="clock"
          >
            <div className="timer-face" aria-live="polite" aria-atomic="true">
              {active ? fmt(Math.max(0, active.remaining)) : fmt(settings.focus.focus_min * 60)}
            </div>
            {active && active.mode !== 'stopwatch' ? (
              <Bar pct={active.duration ? ((active.duration - active.remaining) / active.duration) * 100 : 0} tall />
            ) : null}
            {phase === 'idle' || !active ? (
              <>
                <div className="row" style={{ justifyContent: 'center', gap: 4, marginBottom: 10 }}>
                  <button
                    type="button"
                    className={`btn ${mode === 'countdown' ? 'primary' : ''}`}
                    onClick={() => setMode('countdown')}
                    aria-pressed={mode === 'countdown'}
                  >
                    Timer
                  </button>
                  <button
                    type="button"
                    className={`btn ${mode === 'stopwatch' ? 'primary' : ''}`}
                    onClick={() => setMode('stopwatch')}
                    aria-pressed={mode === 'stopwatch'}
                  >
                    Stopwatch
                  </button>
                </div>
                <div className="row" style={{ justifyContent: 'center' }}>
                  {mode === 'countdown' ? (
                    <>
                      <button type="button" className="btn primary" onClick={() => start(Number(focusMin) || settings.focus.focus_min, 'Focus')}>
                        <Icon name="play" /> Start {focusMin} min
                      </button>
                      <button type="button" className="btn" onClick={() => start(Number(breakMin) || settings.focus.break_min, 'Break')}>
                        Break {breakMin}
                      </button>
                      <button type="button" className="btn" onClick={() => setCustomOpen(true)}>
                        Custom
                      </button>
                    </>
                  ) : (
                    <button type="button" className="btn primary" onClick={startStopwatch}>
                      <Icon name="play" /> Start stopwatch
                    </button>
                  )}
                </div>
                {mode === 'stopwatch' ? (
                  <small className="muted" style={{ display: 'block', textAlign: 'center', marginTop: 8 }}>
                    Counts up — stop and save whenever you&apos;re done; the time is logged as a focus session.
                  </small>
                ) : null}
              </>
            ) : phase === 'running' ? (
              active.mode === 'stopwatch' ? (
                <div className="row" style={{ justifyContent: 'center' }}>
                  <button type="button" className="btn" onClick={pause}>
                    <Icon name="pause" /> Pause
                  </button>
                  <button type="button" className="btn primary" onClick={finishStopwatch}>
                    <Icon name="check" /> Stop &amp; save
                  </button>
                  <button type="button" className="btn danger-btn" onClick={() => void discardStopwatch()}>
                    <Icon name="x" /> Discard
                  </button>
                </div>
              ) : (
                <div className="row" style={{ justifyContent: 'center' }}>
                  <button type="button" className="btn" onClick={pause}>
                    <Icon name="pause" /> Pause
                  </button>
                  <button type="button" className="btn danger-btn" onClick={() => void reset()}>
                    <Icon name="x" /> Cancel
                  </button>
                </div>
              )
            ) : active.mode === 'stopwatch' ? (
              <div className="row" style={{ justifyContent: 'center' }}>
                <button type="button" className="btn primary" onClick={resume}>
                  <Icon name="play" /> Resume
                </button>
                <button type="button" className="btn" onClick={finishStopwatch}>
                  <Icon name="check" /> Stop &amp; save
                </button>
                <button type="button" className="btn danger-btn" onClick={() => void discardStopwatch()}>
                  <Icon name="x" /> Discard
                </button>
              </div>
            ) : (
              <div className="row" style={{ justifyContent: 'center' }}>
                <button type="button" className="btn primary" onClick={resume}>
                  <Icon name="play" /> Resume
                </button>
                <button type="button" className="btn danger-btn" onClick={() => void reset()}>
                  <Icon name="x" /> Cancel
                </button>
              </div>
            )}
            <div className="row" style={{ marginTop: 10 }}>
              <label className="row tight" style={{ gap: 6 }}>
                <small>Focus</small>
                <input type="number" min={1} max={240} value={focusMin} style={{ width: 70 }} aria-label="Focus minutes" onChange={(e) => setFocusMin(e.target.value)} />
              </label>
              <label className="row tight" style={{ gap: 6 }}>
                <small>Break</small>
                <input type="number" min={1} max={60} value={breakMin} style={{ width: 70 }} aria-label="Break minutes" onChange={(e) => setBreakMin(e.target.value)} />
              </label>
              <label className="row tight" style={{ gap: 6 }}>
                <small>Link task</small>
                <select value={linkTask} onChange={(e) => setLinkTask(e.target.value)} aria-label="Link a task to this session">
                  <option value="">None</option>
                  {tasks.slice(0, 60).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="divider" />
            <div className="row">
              <button type="button" className="btn" onClick={testSound}>
                <Icon name="zap" /> Test sound
              </button>
              <label className="row tight" style={{ gap: 6 }}>
                <small>Volume</small>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(settings.focus.volume * 100)}
                  aria-label="Sound volume"
                  onChange={(e) => void saveSettings({ focus: { ...settings.focus, volume: Number(e.target.value) / 100 } })}
                />
              </label>
              <button
                type="button"
                className={`btn ${settings.focus.sound ? 'on' : ''}`}
                onClick={() => void saveSettings({ focus: { ...settings.focus, sound: !settings.focus.sound } })}
                aria-pressed={settings.focus.sound}
              >
                <Icon name={settings.focus.sound ? 'check' : 'x'} /> Sound {settings.focus.sound ? 'on' : 'off'}
              </button>
            </div>
            {soundState ? <p className="muted">{soundState}</p> : null}
            <small>
              Sound plays automatically when a session reaches zero. Browsers require one click/tap on the page before audio is allowed —
              press Start (or Test sound) once if nothing plays. Current audio state: <b>{audioUnlocked ? 'ready' : 'needs a first interaction'}</b>.
            </small>
            <div className="row" style={{ marginTop: 6 }}>
              <button type="button" className="btn" onClick={() => void requestNotify()}>
                <Icon name="bell" /> Enable notifications
              </button>
              <small>
                Status:{' '}
                {typeof Notification === 'undefined'
                  ? 'unsupported'
                  : Notification.permission === 'granted'
                    ? 'granted'
                    : Notification.permission === 'denied'
                      ? 'denied'
                      : 'not requested'}
              </small>
            </div>
          </Card>
        </div>
        <div className="dash-col">
          <Card title="This week" icon="chart">
            <div className="big">{Math.round((weekMins / 60) * 10) / 10} <small>hours</small></div>
            <small>{sessions.filter((s) => last(7).includes(s.date) && s.kind === 'Focus').length} completed sessions</small>
          </Card>
          <Card title="Saved sessions" icon="list">
            {sessions.length === 0 ? (
              <Empty icon="clock" title="No sessions yet" hint="Completed focus sessions are saved here with date, duration and linked task." />
            ) : (
              [...sessions]
                .sort((a, b) => b.completed_at - a.completed_at)
                .slice(0, 8)
                .map((s) => (
                  <div key={s.id} className="item">
                    <span className="grow">
                      <div className="title">
                        {s.minutes} min {s.kind === 'Break' ? '· break' : ''}
                      </div>
                      <div className="sub">
                        {s.date}
                        {s.task_id ? ` · ${tasks.find((t) => t.id === s.task_id)?.title ?? 'linked task'}` : ''}
                      </div>
                    </span>
                    <button type="button" className="btn sm danger-btn" onClick={() => void removeSession(s)} aria-label="Delete session">
                      <Icon name="trash" />
                    </button>
                  </div>
                ))
            )}
          </Card>
        </div>
      </div>

      <Card title="Focus minutes — last 30 days" icon="chart">
        <BarChart points={points} title="Focus minutes" unit=" min" />
      </Card>

      {customOpen ? (
        <RecordForm
          open
          title="Custom session"
          fields={[
            { name: 'minutes', label: 'Minutes', type: 'number', required: true, min: 1, max: 480 },
            { name: 'kind', label: 'Type', type: 'select', options: [{ value: 'Focus', label: 'Focus' }, { value: 'Break', label: 'Break' }] },
          ]}
          initial={{ minutes: '45', kind: 'Focus' }}
          onClose={() => setCustomOpen(false)}
          onSubmit={(v) => {
            setCustomOpen(false);
            start(Number(v.minutes), v.kind === 'Break' ? 'Break' : 'Focus');
          }}
        />
      ) : null}
      {confirmEl}
    </>
  );
}
