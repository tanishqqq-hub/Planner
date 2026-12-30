import { useSyncExternalStore } from 'react';
import { initialSync, setSyncEnabled } from '../db/sync';

export interface AuthUser {
  email: string;
}

export interface AuthState {
  /** true while checking the session / running the first sync */
  booting: boolean;
  user: AuthUser | null;
  /** true while the first server sync (claim/merge) runs after auth */
  syncing: boolean;
  /** 'claim' = local data backed up · 'merge' = combined · 'empty' = new account */
  syncMode: 'claim' | 'merge' | 'empty' | null;
  syncError: string | null;
}

const initial: AuthState = {
  booting: true,
  user: null,
  syncing: false,
  syncMode: null,
  syncError: null,
};

let state: AuthState = initial;
const listeners = new Set<() => void>();

function emit(patch: Partial<AuthState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getAuthState(): AuthState {
  return state;
}

export function useAuth(): AuthState {
  return useSyncExternalStore(subscribe, getAuthState, getAuthState);
}

async function post(url: string, body: unknown): Promise<{ email: string }> {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await r.json().catch(() => ({}))) as { email?: string; error?: string };
  if (!r.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return { email: data.email ?? '' };
}

async function afterAuth(email: string): Promise<void> {
  emit({ user: { email }, syncing: true, syncMode: null, syncError: null });
  try {
    const mode = await initialSync();
    emit({ syncing: false, syncMode: mode, booting: false });
  } catch (e) {
    // keep the account signed in — local data still works; push retries later
    setSyncEnabled(true);
    emit({ syncing: false, syncError: (e as Error).message, booting: false });
  }
}

/** Check for an existing session on app load. */
export async function bootAuth(): Promise<void> {
  try {
    const r = await fetch('/api/auth/me');
    if (r.ok) {
      const data = (await r.json()) as { email?: string };
      if (data.email) {
        await afterAuth(data.email);
        return;
      }
    }
  } catch {
    /* server unreachable — show the sign-in screen */
  }
  emit({ booting: false });
}

export async function signup(email: string, password: string): Promise<void> {
  const data = await post('/api/auth/signup', { email, password });
  await afterAuth(data.email || email);
}

export async function login(email: string, password: string): Promise<void> {
  const data = await post('/api/auth/login', { email, password });
  await afterAuth(data.email || email);
}

export async function logout(): Promise<void> {
  try {
    await fetch('/api/auth/logout', { method: 'POST' });
  } catch {
    /* signing out locally is what matters */
  }
  setSyncEnabled(false);
  emit({ user: null, booting: false, syncing: false, syncMode: null, syncError: null });
}

export async function retrySync(): Promise<void> {
  if (!state.user) return;
  emit({ syncError: null, syncing: true });
  try {
    const mode = await initialSync();
    emit({ syncing: false, syncMode: mode });
  } catch (e) {
    setSyncEnabled(true);
    emit({ syncing: false, syncError: (e as Error).message });
  }
}

export function dismissSyncError(): void {
  emit({ syncError: null });
}
