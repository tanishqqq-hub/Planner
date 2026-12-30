import { useEffect, useRef, useState } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { Nav } from './Nav';
import { DateProvider } from './dateCtx';
import { ToastProvider, useToast } from '../components/ui';
import { initStore, useStore } from '../db/store';
import { bootAuth, dismissSyncError, retrySync, useAuth } from '../auth/authStore';
import { TodayPage } from '../features/TodayPage';
import { CalendarPage } from '../features/CalendarPage';
import { TasksPage } from '../features/TasksPage';
import { HabitsPage } from '../features/HabitsPage';
import { GoalsPage } from '../features/GoalsPage';
import { FitnessPage } from '../features/FitnessPage';
import { NutritionPage } from '../features/NutritionPage';
import { WaterPage } from '../features/WaterPage';
import { SleepPage } from '../features/SleepPage';
import { FocusPage } from '../features/FocusPage';
import { ReadingPage } from '../features/ReadingPage';
import { JournalPage } from '../features/JournalPage';
import { AnalyticsPage } from '../features/AnalyticsPage';
import { SettingsPage } from '../features/SettingsPage';
import { AuthPage, SyncScreen } from '../features/AuthPage';
import { Empty } from '../components/ui';

export default function App() {
  return (
    <ToastProvider>
      <DateProvider>
        <AppInner />
      </DateProvider>
    </ToastProvider>
  );
}

function AppInner() {
  const { ready, error } = useStore();
  const { booting, user, syncing, syncMode, syncError } = useAuth();
  const { toast } = useToast();
  const [navOpen, setNavOpen] = useState(false);
  const [navMin, setNavMin] = useState(() => localStorage.getItem('nav-min') === '1');
  const loc = useLocation();
  const seenMode = useRef<string | null>(null);

  useEffect(() => {
    // strictly sequential: sync must never merge against an unloaded store
    void (async () => {
      await initStore();
      await bootAuth();
    })();
  }, []);

  useEffect(() => {
    setNavOpen(false);
    window.scrollTo(0, 0);
  }, [loc.pathname]);

  useEffect(() => {
    if (!syncMode) {
      seenMode.current = null;
      return;
    }
    if (seenMode.current === syncMode) return;
    seenMode.current = syncMode;
    if (syncMode === 'claim') toast('Existing planner data backed up to your account', 'ok');
    else if (syncMode === 'merge') toast('Your planner is synced', 'ok');
  }, [syncMode, toast]);

  const toggleMin = () => {
    setNavMin((m) => {
      localStorage.setItem('nav-min', m ? '0' : '1');
      return !m;
    });
  };

  if (!ready || booting) {
    return (
      <div className="shell">
        <main className="page">
          <div className="card">
            <div className="skel line" style={{ width: '40%', height: 22 }} />
            <div className="skel block" />
            <div className="skel line" />
            <div className="skel line" style={{ width: '70%' }} />
          </div>
          <p className="muted">Opening your planner…</p>
        </main>
      </div>
    );
  }

  if (!user) return <AuthPage />;
  if (syncing) return <SyncScreen />;

  if (error) {
    return (
      <main className="page">
        <div className="card">
          <Empty icon="db" title="Storage unavailable" hint={error} />
        </div>
      </main>
    );
  }

  return (
    <div className="shell">
      <Nav open={navOpen} min={navMin} onNavigate={() => setNavOpen(false)} onToggleMin={toggleMin} />
      {navOpen ? (
        <button type="button" className="nav-scrim" aria-label="Close menu" onClick={() => setNavOpen(false)} />
      ) : null}
      <main className="page">
        <MobileBar onMenu={() => setNavOpen(true)} />
        {syncError ? (
          <div className="card sync-banner" role="alert">
            <span>
              Cloud sync failed ({syncError}) — your data is safe on this device.
            </span>
            <span className="spacer" />
            <button type="button" className="btn sm" onClick={() => void retrySync()}>
              Retry
            </button>
            <button type="button" className="btn sm" onClick={dismissSyncError}>
              Dismiss
            </button>
          </div>
        ) : null}
        <Routes>
          <Route path="/" element={<TodayPage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/tasks" element={<TasksPage />} />
          <Route path="/habits" element={<HabitsPage />} />
          <Route path="/goals" element={<GoalsPage />} />
          <Route path="/fitness" element={<FitnessPage />} />
          <Route path="/nutrition" element={<NutritionPage />} />
          <Route path="/water" element={<WaterPage />} />
          <Route path="/sleep" element={<SleepPage />} />
          <Route path="/focus" element={<FocusPage />} />
          <Route path="/reading" element={<ReadingPage />} />
          <Route path="/journal" element={<JournalPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route
            path="*"
            element={
              <div className="card">
                <Empty icon="search" title="Page not found" hint="Use the sidebar to get back to your planner." />
              </div>
            }
          />
        </Routes>
      </main>
    </div>
  );
}

function MobileBar({ onMenu }: { onMenu: () => void }) {
  return (
    <div className="row nav-toggle" style={{ marginBottom: 10 }}>
      <button type="button" className="btn icon" onClick={onMenu} aria-label="Open menu">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>
      <b>Life Planner</b>
    </div>
  );
}
