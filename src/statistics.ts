import type { BlockLog, Exercise, Session, SetLog, Strength } from './types.js';

export const dayKey = (date: Date) =>
  [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');

export function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function weekStart(date: Date) {
  const start = addDays(date, -((date.getDay() + 6) % 7));
  start.setHours(0, 0, 0, 0);
  return start;
}

export function daysOfWeek(date: Date) {
  const start = weekStart(date);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export type Completed = Session & { finished: number };
export const completed = (sessions: Session[]) => sessions.filter((s): s is Completed => s.finished !== null)
  .sort((a, b) => a.finished - b.finished);
export const weekSessions = (sessions: Completed[], start: Date) =>
  sessions.filter(s => s.finished >= +start && s.finished < +addDays(start, 7));

export function weeklyStreak(sessions: Completed[], date: Date) {
  let start = weekStart(date);
  if (weekSessions(sessions, start).length < 3) start = addDays(start, -7);
  let count = 0;
  while (weekSessions(sessions, start).length >= 3) {
    count += 1;
    start = addDays(start, -7);
  }
  return count;
}

export function numberFrom(value?: string) {
  if (!value?.trim()) return null;
  const number = Number(value.trim().replace(',', '.'));
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function timeSeconds(value?: string) {
  if (!value || !/^\d{1,3}(?::[0-5]\d){1,2}$/.test(value)) return null;
  return value.split(':').reduce((seconds, part) => seconds * 60 + Number(part), 0);
}

export const clockLabel = (value: number) => {
  const seconds = Math.round(value);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

type Measured = { weight: number; reps: number; estimated: number };
export function measured(sets: SetLog[]): Measured[] {
  return sets.flatMap(set => {
    const weight = numberFrom(set.weight), reps = numberFrom(set.reps);
    if (!set.done || weight === null || weight === 0 || reps === null || reps === 0) return [];
    return [{ weight, reps, estimated: weight * (1 + reps / 30) }];
  });
}

export const blockVolume = (block: BlockLog) =>
  measured(block.sets).reduce((sum, set) => sum + set.weight * set.reps, 0);
export const tonnage = (sessions: Completed[]) =>
  sessions.reduce((sum, s) => sum + s.blocks.reduce((total, block) => total + blockVolume(block), 0), 0);

export function exerciseHistory(sessions: Completed[], exercise: string, includeRoleBlocks = true) {
  return sessions.flatMap(session => {
    const blocks = session.plan.exercises.flatMap((block, index) =>
      block.exercise_id === exercise && (includeRoleBlocks || !block.role) ? [session.blocks[index]] : []);
    return blocks.length ? [{ session, blocks }] : [];
  });
}

export function muscleLoad(sessions: Completed[], lookup: (id: string) => Exercise | undefined) {
  const load: Record<string, number> = {};
  for (const session of sessions) session.plan.exercises.forEach((block, index) => {
    if (!('sets' in block)) return;
    const sets = session.blocks[index].sets.filter(set => set.done).length;
    const exercise = lookup(block.exercise_id);
    if (!sets || !exercise) return;
    const primary = new Set(exercise.muscles_primary);
    for (const code of primary) load[code] = (load[code] ?? 0) + sets;
    for (const code of new Set(exercise.muscles_secondary)) {
      if (!primary.has(code)) load[code] = (load[code] ?? 0) + sets / 2;
    }
  });
  return load;
}

type RecordKind = 'weight' | 'estimated' | 'reps';
export const recordLabels: Record<RecordKind, string> = {
  weight: 'Лучший вес', estimated: 'Расчётный максимум', reps: 'Повторы с весом',
};
type Entry = Measured & { date: number };
export type Records = Partial<Record<RecordKind, Entry>>;
const better = (key: RecordKind, candidate: Entry, prior: Entry) =>
  candidate[key] > prior[key] || (key === 'reps' && candidate.reps === prior.reps && candidate.weight > prior.weight);

export function exerciseRecords(sessions: Completed[]) {
  const records = new Map<string, Records>();
  for (const session of sessions) session.plan.exercises.forEach((block, index) => {
    if (block.role) return;
    const sets = measured(session.blocks[index].sets);
    if (!sets.length) return;
    const best = records.get(block.exercise_id) ?? {};
    for (const set of sets) {
      const entry = { ...set, date: session.finished };
      for (const key of Object.keys(recordLabels) as RecordKind[]) {
        const prior = best[key];
        if (!prior || better(key, entry, prior)) best[key] = entry;
      }
    }
    records.set(block.exercise_id, best);
  });
  return records;
}

export function sessionRecords(session: Session, history: Session[]) {
  if (session.finished === null) return new Map<string, Records>();
  const before = exerciseRecords(completed(history).filter(s => s.id !== session.id && s.finished < session.finished!));
  const current = exerciseRecords(completed([session]));
  for (const [id, result] of current) {
    for (const key of Object.keys(recordLabels) as RecordKind[]) {
      const candidate = result[key], prior = before.get(id)?.[key];
      if (candidate && prior && !better(key, candidate, prior)) delete result[key];
    }
  }
  return current;
}

export function progression(block: Strength, previous: BlockLog | undefined, exercise: Exercise | undefined,
  steps: { barbell: string; dumbbell: string }) {
  if (!previous || !exercise || !block.target_weight || !previous.sets.length) return null;
  const upper = Number(block.reps.match(/^\s*\d+(?:\s*[-–—]\s*(\d+))?\s*$/)?.[1] ?? block.reps);
  if (!Number.isFinite(upper) || upper <= 0 || !previous.sets.every(set => set.done && Number(set.reps) >= upper)) return null;
  const equipment = exercise.equipment.toLowerCase();
  if (equipment.includes('гантел')) return numberFrom(steps.dumbbell);
  if (equipment.includes('штанг')) return numberFrom(steps.barbell);
  return null;
}
