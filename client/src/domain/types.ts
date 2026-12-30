import type { Ymd } from './dates';

export type RecordType =
  | 'settings'
  | 'task'
  | 'activity'
  | 'habit'
  | 'goal'
  | 'workout'
  | 'workout_template'
  | 'body'
  | 'food_log'
  | 'saved_meal'
  | 'water'
  | 'sleep'
  | 'book'
  | 'reading_session'
  | 'focus_session'
  | 'journal';

export interface Base {
  id: string;
  t: RecordType;
  created_at: number;
  updated_at: number;
}

export type Priority = 'Top3' | 'MIT' | 'High' | 'Normal' | 'Low';
export type Repeat = 'None' | 'Daily' | 'Weekdays' | 'Weekly';
export type TaskStatus = 'Planned' | 'In progress' | 'Done' | 'Deferred';

export interface Task extends Base {
  t: 'task';
  title: string;
  date: Ymd;
  start_time?: string;
  end_time?: string;
  priority: Priority;
  status: TaskStatus;
  category?: string;
  estimate_min?: number;
  actual_min?: number;
  repeat: Repeat;
  deadline?: Ymd;
  goal_id?: string;
  notes?: string;
  /** completion keyed by local date — historical records stay intact */
  done?: Record<Ymd, boolean>;
}

export interface Activity extends Base {
  t: 'activity';
  title: string;
  date: Ymd;
  start_time?: string;
  end_time?: string;
  category?: string;
  notes?: string;
  task_id?: string;
}

export type HabitSchedule =
  | { kind: 'daily' }
  | { kind: 'weekdays' }
  | { kind: 'weekends' }
  | { kind: 'custom'; days: number[] }
  | { kind: 'weekly'; times: number };

export type HabitLogValue = 'done' | 'skip' | number;

export interface Habit extends Base {
  t: 'habit';
  title: string;
  icon?: string;
  category?: string;
  color?: string;
  start_date: Ymd;
  schedule: HabitSchedule;
  /** for quantity habits: target amount per day (e.g. 20 pages) */
  qty_target?: number;
  qty_unit?: string;
  notes?: string;
  archived?: boolean;
  /** date -> 'done' | 'skip' | quantity logged */
  log?: Record<Ymd, HabitLogValue>;
}

export interface Milestone {
  id: string;
  title: string;
  target_date?: Ymd;
  done_at?: Ymd;
}

export interface Goal extends Base {
  t: 'goal';
  title: string;
  description?: string;
  category?: string;
  start_date: Ymd;
  target_date?: Ymd;
  target_value: number;
  current_value: number;
  unit: string;
  status: 'Active' | 'Done' | 'Paused';
  milestones: Milestone[];
  history: { date: Ymd; value: number }[];
  /** optional derivation rule: completion % of a linked habit over its schedule */
  link_habit?: string;
  notes?: string;
}

export interface ExerciseSet {
  reps?: number;
  weight?: number;
  distance_km?: number;
  rpe?: number;
}

export interface WorkoutExercise {
  name: string;
  sets: ExerciseSet[];
}

export interface Workout extends Base {
  t: 'workout';
  date: Ymd;
  title: string;
  type: 'Push' | 'Pull' | 'Legs' | 'Full body' | 'Cardio' | 'Mobility' | 'Other';
  duration_min?: number;
  exercises: WorkoutExercise[];
  notes?: string;
}

export interface WorkoutTemplate extends Base {
  t: 'workout_template';
  title: string;
  type: Workout['type'];
  exercises: { name: string; suggested_sets: number }[];
}

export interface Body extends Base {
  t: 'body';
  date: Ymd;
  weight?: number;
  chest?: number;
  waist?: number;
  arms?: number;
  shoulders?: number;
  thighs?: number;
  notes?: string;
}

export type Meal = 'Breakfast' | 'Lunch' | 'Dinner' | 'Snacks';

/** Nutrients stored per logged entry; null = not available from source (never 0). */
export interface Nutrients {
  kcal: number | null;
  kj: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  saturated_fat_g: number | null;
  fiber_g: number | null;
  sugars_g: number | null;
  sodium_mg: number | null;
  cholesterol_mg: number | null;
}

export interface FoodRef {
  name: string;
  brand?: string;
  source: 'openfoodfacts' | 'usda' | 'indian' | 'custom';
  source_id: string;
  /** per 100 g basis used for scaling */
  per100: Nutrients;
  /** original serving metadata from provider, kept for display */
  serving?: { label: string; grams?: number };
  url?: string;
}

export interface FoodLog extends Base {
  t: 'food_log';
  date: Ymd;
  meal: Meal;
  quantity_g: number;
  food: FoodRef;
  /** nutrients actually logged (scaled); computed at log time, deterministic */
  nutrients: Nutrients;
}

export interface SavedMeal extends Base {
  t: 'saved_meal';
  name: string;
  items: { food: FoodRef; quantity_g: number }[];
}

export interface Water extends Base {
  t: 'water';
  date: Ymd;
  amount: number;
}

export interface Sleep extends Base {
  t: 'sleep';
  date: Ymd;
  bedtime: string;
  wake_time: string;
  quality?: number;
  notes?: string;
}

export type BookStatus = 'Want to read' | 'Reading' | 'Completed' | 'Abandoned';

export interface Book extends Base {
  t: 'book';
  title: string;
  author?: string;
  status: BookStatus;
  start_date?: Ymd;
  completed_on?: Ymd;
  total_pages: number;
  pages_before_logging: number;
  rating?: number;
  notes?: string;
}

export interface ReadingSession extends Base {
  t: 'reading_session';
  date: Ymd;
  book_id: string;
  pages: number;
  minutes?: number;
}

export interface FocusSession extends Base {
  t: 'focus_session';
  date: Ymd;
  minutes: number;
  kind: 'Focus' | 'Break';
  task_id?: string;
  completed_at: number;
  /** idempotency key so a double-fired completion saves once */
  dedupe_key?: string;
}

export interface Journal extends Base {
  t: 'journal';
  date: Ymd;
  entry: string;
  updated_offline?: boolean;
}

export type AnyRecord =
  | Task
  | Activity
  | Habit
  | Goal
  | Workout
  | WorkoutTemplate
  | Body
  | FoodLog
  | SavedMeal
  | Water
  | Sleep
  | Book
  | ReadingSession
  | FocusSession
  | Journal;

export interface Settings extends Base {
  t: 'settings';
  name: string;
  timezone: string;
  week_starts: 'sunday' | 'monday';
  date_format: 'local' | 'iso' | 'us';
  /** daily targets */
  water_target: number;
  water_unit: 'ml' | 'l';
  bottle_size: number;
  /** workouts per week target for the Today progress bar */
  workout_week_target?: number;
  sleep_target: number;
  focus_target: number;
  weight_unit: 'kg' | 'lb';
  nutrition: {
    kcal: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
  };
  focus: {
    focus_min: number;
    break_min: number;
    volume: number;
    sound: boolean;
  };
  notify: boolean;
  /** dashboard widget order/visibility */
  widgets: string[];
  hidden_widgets: string[];
  score_weights: { tasks: number; habits: number; water: number; focus: number; sleep: number };
}

export const DEFAULT_SETTINGS: Omit<Settings, keyof Base> = {
  name: '',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  week_starts: 'monday',
  date_format: 'local',
  water_target: 2500,
  water_unit: 'ml',
  bottle_size: 750,
  workout_week_target: 3,
  sleep_target: 8,
  focus_target: 4,
  weight_unit: 'kg',
  nutrition: { kcal: 2000, protein_g: 120, carbs_g: 250, fat_g: 65 },
  focus: { focus_min: 25, break_min: 5, volume: 0.7, sound: true },
  notify: false,
  widgets: ['progress', 'agenda', 'priorities', 'habits', 'reading', 'goals', 'workouts', 'upcoming', 'water', 'nutrition', 'feed'],
  hidden_widgets: [],
  score_weights: { tasks: 3, habits: 3, water: 2, focus: 2, sleep: 2 },
};

export type SettingsRecord = Settings;
