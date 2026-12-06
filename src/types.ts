export interface FigurePose {
  head: [number, number];
  lines: number[][];
  dumbbells?: number[][];
  dumbbells_vertical?: number[][];
  plates?: number[][];
  cables?: number[][];
}
export interface Figure {
  equipment_svg?: string;
  start: FigurePose | null;
  end: FigurePose;
  arrows?: number[][];
}
export interface Exercise {
  id: string;
  name: string;
  equipment: string;
  muscles_primary: string[];
  muscles_secondary: string[];
  technique: string[];
  figure?: Figure;
  illustration?: string;
  kind?: 'strength' | 'cardio';
  pattern?: 'compound' | 'isolation';
  steps?: string[];
  mistakes?: string[];
  setup?: string;
  breathing?: string;
  reps_hint?: string;
  rest_hint?: string;
  alternatives?: string[];
}
export const metrics = {
  distance_km: 'Расстояние, км', distance_m: 'Расстояние, м',
  avg_speed_kmh: 'Средняя скорость, км/ч', pace_500m: 'Темп на 500 м, мм:сс',
  avg_watts: 'Средняя мощность, Вт', watts: 'Мощность на экране, Вт',
  kcal: 'Калории, ккал', rounds: 'Раунды', duration_min: 'Время, мм:сс',
  avg_incline_pct: 'Средний наклон, %', stroke_rate_spm: 'Частота, гребков/мин',
};
export type Metric = keyof typeof metrics;
export type BlockRole = 'warmup' | 'cooldown';
export const blockRoleLabels = { warmup: 'Разминка', cooldown: 'Заминка' } satisfies Record<BlockRole, string>;
// Итоги тренировки с браслета (скриншот из Mi Fitness).
export const bandMetrics = {
  duration: 'Время, ч:мм:сс', kcal_active: 'Активные ккал', kcal_total: 'Всего ккал',
  hr_avg: 'Средний пульс', hr_max: 'Максимальный пульс',
  zone_light: 'Зона · лёгкая', zone_fatburn: 'Зона · жиросжигание', zone_aerobic: 'Зона · аэробная',
  zone_anaerobic: 'Зона · анаэробная', zone_vo2max: 'Зона · МПК',
  te_aerobic: 'Эффект · аэробный', te_anaerobic: 'Эффект · анаэробный',
  load: 'Нагрузка, TL', recovery_h: 'Восстановление, ч',
};
export type BandMetric = keyof typeof bandMetrics;
export interface Band {
  values: Partial<Record<BandMetric, string>>;
  detected: BandMetric[];
  photo: Photo | null;
}
interface BlockBase {
  exercise_id: string;
  role?: BlockRole;
  cues?: string[];
  alternative?: { exercise_id: string; note: string } | null;
}
export interface Strength extends BlockBase {
  sets: number;
  reps: string;
  target_weight: number | null;
  weight_note?: string;
  rest_sec: number;
}
export interface Cardio extends BlockBase {
  added?: true;
  duration_min: number;
  target: string;
  log_fields: Metric[];
}
export type Block = Strength | Cardio;
export interface Plan {
  id: string;
  date: string;
  title: string;
  type: 'strength' | 'cardio';
  duration_min: number;
  notes?: string;
  warmup: string[];
  exercises: Block[];
  rules: string[];
}
export interface SetLog { weight: string; reps: string; done: boolean }
export interface Photo { id: string; blob: Blob }
export interface BlockLog {
  sets: SetLog[];
  cardio: Partial<Record<Metric, string>>;
  detected: Metric[];
  done: boolean;
  note: string;
  photos: Photo[];
}
export interface Session {
  id: string;
  plan: Plan;
  started: number;
  finished: number | null;
  note: string;
  restUntil: number | null;
  blocks: BlockLog[];
  band?: Band;
  sharedAt?: number;
}
export function createSession(plan: Plan): Session {
  return {
    id: plan.id, plan: { ...plan, exercises: [...plan.exercises] }, started: Date.now(), finished: null, note: '', restUntil: null,
    blocks: plan.exercises.map(createBlockLog),
  };
}

export function createBlockLog(block: Block): BlockLog {
  return {
    sets: 'sets' in block ? Array.from({ length: block.sets }, () => ({
      weight: block.target_weight === null ? '' : String(block.target_weight),
      reps: block.reps.match(/^\s*\d+/)?.[0].trim() ?? '', done: false,
    })) : [],
    cardio: {}, detected: [], done: false, note: '', photos: [],
  };
}
