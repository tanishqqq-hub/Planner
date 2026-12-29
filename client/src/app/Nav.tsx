import { NavLink } from 'react-router-dom';
import { Icon } from '../components/Icon';

const GROUPS: { label: string; links: { to: string; label: string; icon: string }[] }[] = [
  { label: 'Overview', links: [{ to: '/', label: 'Today', icon: 'home' }] },
  {
    label: 'Plan',
    links: [
      { to: '/calendar', label: 'Calendar', icon: 'cal' },
      { to: '/tasks', label: 'Tasks & activities', icon: 'list' },
    ],
  },
  {
    label: 'Build consistency',
    links: [
      { to: '/habits', label: 'Habits', icon: 'repeat' },
      { to: '/goals', label: 'Goals', icon: 'target' },
    ],
  },
  {
    label: 'Health & fitness',
    links: [
      { to: '/fitness', label: 'Fitness', icon: 'dumbbell' },
      { to: '/nutrition', label: 'Nutrition', icon: 'food' },
      { to: '/water', label: 'Water', icon: 'drop' },
      { to: '/sleep', label: 'Sleep', icon: 'moon' },
    ],
  },
  {
    label: 'Focus & learning',
    links: [
      { to: '/focus', label: 'Focus', icon: 'clock' },
      { to: '/reading', label: 'Reading', icon: 'book' },
    ],
  },
  { label: 'Personal', links: [{ to: '/journal', label: 'Journal', icon: 'pen' }] },
  { label: 'Insights', links: [{ to: '/analytics', label: 'Analytics', icon: 'chart' }] },
  { label: 'Settings', links: [{ to: '/settings', label: 'Settings', icon: 'gear' }] },
];

export function Nav({
  open,
  min,
  onNavigate,
  onToggleMin,
}: {
  open: boolean;
  min: boolean;
  onNavigate: () => void;
  onToggleMin: () => void;
}) {
  return (
    <nav className={`side ${open ? 'open' : ''} ${min ? 'min' : ''}`} aria-label="Main navigation">
      <div className="nav-brand">
        <span className="logo" aria-hidden="true">
          <Icon name="home" size={15} />
        </span>
        <span>Life Planner</span>
      </div>
      {GROUPS.map((g) => (
        <details key={g.label} className="nav-group" open>
          <summary>{g.label}</summary>
          <div className="nav-group-body">
            {g.links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.to === '/'}
                className={({ isActive }) => `nav-link ${isActive ? 'on' : ''}`}
                onClick={onNavigate}
                tabIndex={0}
              >
                <Icon name={l.icon} size={18} />
                {l.label}
              </NavLink>
            ))}
          </div>
        </details>
      ))}
      <div className="nav-foot">
        <button type="button" className="btn ghost" style={{ width: '100%' }} onClick={onToggleMin} aria-label={min ? 'Expand sidebar' : 'Collapse sidebar'}>
          <Icon name={min ? 'right' : 'menu'} />
          {!min && 'Collapse'}
        </button>
      </div>
    </nav>
  );
}
