import { describe, expect, it } from 'vitest';
import { ensureSettings } from '../src/db/idb';
import { DEFAULT_SETTINGS, type Settings } from '../src/domain/types';

const stored = (patch: Partial<Settings>): Settings =>
  ({
    ...DEFAULT_SETTINGS,
    ...patch,
    id: 'settings',
    t: 'settings',
    created_at: 1,
    updated_at: 1,
  }) as Settings;

describe('ensureSettings', () => {
  it('appends new default widget keys missing from a saved dashboard', () => {
    const oldWidgets = ['progress', 'agenda', 'water'];
    const out = ensureSettings(stored({ widgets: oldWidgets }));
    expect(out.widgets.slice(0, oldWidgets.length)).toEqual(oldWidgets);
    expect(out.widgets).toContain('reading');
    expect(out.widgets).toContain('workouts');
  });

  it('does not duplicate widgets already present', () => {
    const out = ensureSettings(stored({}));
    expect(out.widgets).toEqual(DEFAULT_SETTINGS.widgets);
    expect(new Set(out.widgets).size).toBe(out.widgets.length);
  });

  it('fills settings fields added after the record was saved', () => {
    const legacy = stored({ widgets: DEFAULT_SETTINGS.widgets });
    delete legacy.workout_week_target;
    const out = ensureSettings(legacy);
    expect(out.workout_week_target).toBe(DEFAULT_SETTINGS.workout_week_target);
  });
});
