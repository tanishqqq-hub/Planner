import { useState, type FormEvent } from 'react';
import { Field, Tabs } from '../components/ui';
import { Icon } from '../components/Icon';
import { login, signup, useAuth } from '../auth/authStore';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function AuthPage() {
  const { syncError } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const em = email.trim().toLowerCase();
    if (!EMAIL_RE.test(em)) return setError('Enter a valid email address.');
    if (password.length < 8) return setError('Password must be at least 8 characters.');
    if (mode === 'signup' && password !== confirm) return setError('Passwords do not match.');
    setBusy(true);
    try {
      if (mode === 'signin') await login(em, password);
      else await signup(em, password);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
    // on success the app switches to the sync screen — leave busy=true
  };

  return (
    <div className="auth-wrap">
      <section className="card auth-card">
        <div className="auth-brand">
          <Icon name="home" size={22} />
          <b>Life Planner</b>
        </div>
        <h3 style={{ marginBottom: 4 }}>{mode === 'signin' ? 'Welcome back' : 'Create your account'}</h3>
        <p className="muted" style={{ marginTop: 0, marginBottom: 14 }}>
          {mode === 'signin'
            ? 'Sign in to open your planner on this device.'
            : 'One account for all your devices — tasks, habits, nutrition and more, synced.'}
        </p>

        <Tabs
          value={mode}
          onChange={(m) => {
            setMode(m);
            setError(null);
          }}
          options={[
            { value: 'signin', label: 'Sign in' },
            { value: 'signup', label: 'Sign up' },
          ]}
        />

        <form onSubmit={submit} style={{ marginTop: 14, display: 'grid', gap: 12 }}>
          <Field label="Email">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              required
            />
          </Field>
          <Field label="Password" hint={mode === 'signup' ? 'At least 8 characters.' : undefined}>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'signup' ? 'Create a password' : 'Your password'}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              minLength={8}
              required
            />
          </Field>
          {mode === 'signup' ? (
            <Field label="Confirm password">
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Repeat your password"
                autoComplete="new-password"
                required
              />
            </Field>
          ) : null}

          {error ? (
            <p className="auth-err" role="alert">
              {error}
            </p>
          ) : null}

          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        {syncError ? (
          <p className="auth-err" role="alert">
            {syncError}
          </p>
        ) : null}

        <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>
          Your data is stored on this device and in your account — never sold, never shared.
        </p>
      </section>
    </div>
  );
}

/** Full-screen status shown while the first server sync runs after auth. */
export function SyncScreen() {
  return (
    <div className="auth-wrap" aria-live="polite">
      <section className="card auth-card">
        <div className="auth-brand">
          <Icon name="home" size={22} />
          <b>Life Planner</b>
        </div>
        <div className="skel line" style={{ width: '70%', height: 18 }} />
        <div className="skel block" />
        <div className="skel line" />
        <p className="muted" style={{ marginBottom: 0 }}>
          Syncing your planner…
        </p>
        <small className="muted">This only takes a moment — your data stays safe throughout.</small>
      </section>
    </div>
  );
}
