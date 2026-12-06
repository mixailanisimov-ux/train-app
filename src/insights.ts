// Вычисления для «Истории» и отчёта: итоги тренировки, недели, сравнения с прошлым разом.
import { addDays, blockVolume, measured, muscleLoad, numberFrom, timeSeconds, weekSessions } from './statistics.js';
import type { Completed } from './statistics.js';
import type { Band, BandMetric, BlockLog, Exercise, Metric } from './types.js';

export const zoneKeys = ['zone_light', 'zone_fatburn', 'zone_aerobic', 'zone_anaerobic', 'zone_vo2max'] as const;
export const zoneLabels = ['Лёгкая', 'Жиросжигание', 'Аэробная', 'Анаэробная', 'МПК'];

const clockSeconds = (value?: string) => {
  if (!value || !/^\d{1,2}(?::\d{2}){1,2}$/.test(value.trim())) return null;
  return value.trim().split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
};
export const bandValue = (band: Band | undefined, key: BandMetric) => numberFrom(band?.values[key]);

export function zoneShares(band?: Band) {
  if (!band) return null;
  const seconds = zoneKeys.map(key => clockSeconds(band.values[key]) ?? 0);
  const total = seconds.reduce((a, b) => a + b, 0);
  if (!total) return null;
  return zoneKeys.map((key, i) => ({ key, label: zoneLabels[i], seconds: seconds[i], share: seconds[i] / total }));
}

export function durationMinutes(session: Completed) {
  const band = clockSeconds(session.band?.values.duration);
  const elapsed = band ?? (session.finished - session.started) / 1000;
  // The workout clock already includes time spent on machines.
  const cardioSeconds = session.plan.exercises.some(block => block.role)
    ? session.plan.exercises.reduce((total, block, i) => {
      if ('sets' in block) return total;
      const duration = session.blocks[i].cardio.duration_min;
      return total + (timeSeconds(duration) ?? (numberFrom(duration) ?? 0) * 60);
    }, 0)
    : 0;
  return Math.round(Math.max(elapsed, cardioSeconds) / 60);
}

export function sessionCalories(session: Completed) {
  const band = bandValue(session.band, 'kcal_active');
  if (band !== null) return band;
  let total: number | null = null;
  session.plan.exercises.forEach((block, i) => {
    if ('sets' in block) return;
    const kcal = numberFrom(session.blocks[i].cardio.kcal);
    if (kcal !== null) total = (total ?? 0) + kcal;
  });
  return total;
}

const distanceKm = (values: Partial<Record<Metric, string>>) => {
  const km = numberFrom(values.distance_km);
  if (km !== null) return km;
  const m = numberFrom(values.distance_m);
  return m === null ? null : m / 1000;
};

export interface SessionStats {
  kind: 'strength' | 'cardio';
  minutes: number;
  tonnage: number;
  sets: number;
  distance: number | null;
  mainDistance: number | null;
  pace: number | null;   // лучший темп гребли, секунд на 500 м
  speed: number | null;  // лучшая средняя скорость на дорожке, км/ч
  hrAvg: number | null;
  hrMax: number | null;
  kcal: number | null;
  load: number | null;
  muscles: Record<string, number>;
}

export function sessionStats(session: Completed, lookup: (id: string) => Exercise | undefined): SessionStats {
  let distance: number | null = null, mainDistance: number | null = null;
  let pace: number | null = null, speed: number | null = null;
  session.plan.exercises.forEach((block, i) => {
    if ('sets' in block) return;
    const values = session.blocks[i].cardio;
    const d = distanceKm(values);
    if (d !== null) distance = (distance ?? 0) + d;
    if (block.role) return;
    if (d !== null) mainDistance = (mainDistance ?? 0) + d;
    const p = timeSeconds(values.pace_500m);
    if (p !== null && p > 0) pace = pace === null ? p : Math.min(pace, p);
    const s = numberFrom(values.avg_speed_kmh);
    if (s !== null && s > 0) speed = speed === null ? s : Math.max(speed, s);
  });
  return {
    kind: session.plan.type,
    minutes: durationMinutes(session),
    tonnage: Math.round(session.blocks.reduce((sum, block) => sum + blockVolume(block), 0) * 10) / 10,
    sets: session.blocks.reduce((sum, block) => sum + block.sets.filter(set => set.done).length, 0),
    distance: distance === null ? null : Math.round((distance as number) * 100) / 100,
    mainDistance,
    pace, speed,
    hrAvg: bandValue(session.band, 'hr_avg'),
    hrMax: bandValue(session.band, 'hr_max'),
    kcal: sessionCalories(session),
    load: bandValue(session.band, 'load'),
    muscles: muscleLoad([session], lookup),
  };
}

export interface Change { value: number; previous: number; diff: number; pct: number; better: boolean }
export function change(value: number | null, previous: number | null, lowerIsBetter = false): Change | null {
  if (value === null || previous === null || previous === 0) return null;
  const diff = value - previous;
  return { value, previous, diff, pct: diff / previous * 100, better: lowerIsBetter ? diff < 0 : diff > 0 };
}

export function previousOfKind(session: Completed, history: Completed[]) {
  return history.filter(s => s.id !== session.id && s.finished < session.finished && s.plan.type === session.plan.type).at(-1);
}

// Главный показатель для карточки в ленте: тоннаж у силовой; темп, скорость или дистанция у кардио.
export function headline(current: SessionStats, previous: SessionStats | undefined) {
  if (!previous) return null;
  if (current.kind === 'strength') {
    const c = change(current.tonnage || null, previous.tonnage || null);
    return c && { label: 'тоннаж', change: c };
  }
  const pace = change(current.pace, previous.pace, true);
  if (pace) return { label: 'темп гребли', change: pace };
  const speed = change(current.speed, previous.speed);
  if (speed) return { label: 'скорость', change: speed };
  const distance = change(current.mainDistance, previous.mainDistance);
  return distance && { label: 'дистанция', change: distance };
}

// Для кардио-блока сравниваем только с тренировками того же типа: 12 минут разминки
// на дорожке перед силовой — не повод для «+95 %» к кардио-дню.
export function previousBlock(session: Completed, index: number, history: Completed[]): BlockLog | undefined {
  const block = session.plan.exercises[index];
  const id = block.exercise_id;
  const sameKind = !('sets' in block);
  for (const earlier of history.filter(s => s.id !== session.id && s.finished < session.finished &&
      (!sameKind || s.plan.type === session.plan.type)).reverse()) {
    const found = earlier.plan.exercises.flatMap((candidate, i) =>
      candidate.exercise_id === id && candidate.role === block.role ? [earlier.blocks[i]] : [])
      .find(log => log.sets.some(set => set.done) || Object.values(log.cardio).some(Boolean));
    if (found) return found;
  }
  return undefined;
}

// Лучший подход: с весом — по весу, затем по повторам; без веса — по повторам.
export function bestSet(log: BlockLog) {
  const weighted = measured(log.sets);
  if (weighted.length) return weighted.reduce((a, b) => b.weight > a.weight || (b.weight === a.weight && b.reps > a.reps) ? b : a);
  const reps = log.sets.filter(set => set.done).map(set => numberFrom(set.reps)).filter((r): r is number => r !== null && r > 0);
  return reps.length ? { weight: 0, reps: Math.max(...reps), estimated: 0 } : null;
}

export function strengthChange(current: BlockLog, previous: BlockLog | undefined) {
  const now = bestSet(current), before = previous ? bestSet(previous) : null;
  if (!now || !before) return null;
  if (now.weight && before.weight) {
    if (now.weight !== before.weight) return { text: `${now.weight > before.weight ? '+' : '−'}${fmt(Math.abs(now.weight - before.weight))} кг`, better: now.weight > before.weight };
    if (now.reps !== before.reps) return { text: `${now.reps > before.reps ? '+' : '−'}${Math.abs(now.reps - before.reps)} повт.`, better: now.reps > before.reps };
    return { text: 'как в прошлый раз', better: null };
  }
  if (!now.weight && !before.weight && now.reps !== before.reps) {
    return { text: `${now.reps > before.reps ? '+' : '−'}${Math.abs(now.reps - before.reps)} повт.`, better: now.reps > before.reps };
  }
  return null;
}

const lowerBetter: Metric[] = ['pace_500m'];
export function cardioChange(key: Metric, value?: string, previous?: string) {
  if (key === 'duration_min') return null; // время блока зависит от плана, а не от формы
  const parse = (v?: string) => ['pace_500m', 'duration_min'].includes(key) ? timeSeconds(v) : numberFrom(v);
  return change(parse(value), parse(previous), lowerBetter.includes(key));
}

export interface WeekDay { date: Date; kind: 'strength' | 'cardio' | null; load: number; sessions: Completed[] }
export function weekSummary(history: Completed[], start: Date) {
  const sessions = weekSessions(history, start);
  const days: WeekDay[] = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i);
    const list = weekSessions(sessions, date).filter(s => s.finished < +addDays(date, 1));
    const kind = list.some(s => s.plan.type === 'strength') ? 'strength' : list.length ? 'cardio' : null;
    return { date, kind, load: list.reduce((sum, s) => sum + (bandValue(s.band, 'load') ?? 0), 0), sessions: list };
  });
  const sum = (get: (s: Completed) => number | null) => sessions.reduce((acc, s) => acc + (get(s) ?? 0), 0);
  return {
    count: sessions.length, days,
    load: sum(s => bandValue(s.band, 'load')),
    kcal: sum(sessionCalories),
    tonnage: Math.round(sessions.reduce((acc, s) => acc + s.blocks.reduce((t, b) => t + blockVolume(b), 0), 0)),
    hasBand: sessions.some(s => s.band && bandValue(s.band, 'load') !== null),
  };
}

// Нагрузка тренировки против средней за 4 недели до неё.
export function loadVsAverage(session: Completed, history: Completed[]) {
  const load = bandValue(session.band, 'load');
  if (load === null) return null;
  const from = session.finished - 28 * 86_400_000;
  const earlier = history.filter(s => s.id !== session.id && s.finished < session.finished && s.finished >= from)
    .map(s => bandValue(s.band, 'load')).filter((v): v is number => v !== null);
  if (!earlier.length) return null;
  const average = earlier.reduce((a, b) => a + b, 0) / earlier.length;
  return { average, pct: (load - average) / average * 100 };
}

export function effectLabel(value: number) {
  if (value < 1) return 'Без эффекта';
  if (value < 2) return 'Незначительный';
  if (value < 3) return 'Поддержание';
  if (value < 4) return 'Улучшение';
  if (value < 5) return 'Сильное улучшение';
  return 'Перегрузка';
}

const number = new Intl.NumberFormat('ru', { maximumFractionDigits: 1 });
export const fmt = (n: number) => number.format(n);

