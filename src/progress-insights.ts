import { bandValue, bestSet, sessionCalories, zoneShares } from './insights.js';
import { addDays, dayKey, exerciseHistory, measured, numberFrom, recordLabels, timeSeconds, tonnage, weekStart } from './statistics.js';
import type { Completed, Records } from './statistics.js';
import type { BlockLog, Exercise } from './types.js';

export const weeklyGoal = 3;
export const muscleGuide = { low: 6, from: 10, to: 20 };
export const insightLimits = { strength: 2.5, cardioShare: .4, streak: 2, max: 4 };
export const baseExercises = ['bench_press', 'squat', 'pull_up', 'lat_pulldown', 'dumbbell_row', 'dumbbell_rdl', 'dip'];
export const periods = [['month', '4 недели'], ['quarter', '3 месяца'], ['all', 'Всё']] as const;
export type Period = typeof periods[number][0];
export type Datum = { at: number; value: number };

const sum = (values: (number | null)[]) => values.some(value => value !== null)
  ? values.reduce<number>((total, value) => total + (value ?? 0), 0) : null;

function localDays(from: Date, until: Date) {
  return Math.round((Date.UTC(until.getFullYear(), until.getMonth(), until.getDate()) -
    Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) / 86_400_000);
}

export function progressPeriod(history: Completed[], today: Date, choice: Period) {
  const end = addDays(today, 1);
  end.setHours(0, 0, 0, 0);
  const anchor = weekStart(today);
  const known = history.filter(s => s.finished < +end);
  const count = choice === 'quarter' ? 13 : 4;
  const start = choice === 'all' && known.length ? weekStart(new Date(known[0].finished)) : addDays(anchor, (1 - count) * 7);
  const duration = Math.max(0, localDays(start, anchor) / 7) + 1;
  const previousStart = addDays(start, -count * 7);
  const previousEnd = addDays(end, -count * 7);
  const current = known.filter(s => s.finished >= +start);
  const previous = choice === 'all' ? null : known.filter(s => s.finished >= +previousStart && s.finished < +previousEnd);
  return { start, current, previous, duration };
}

export function totals(sessions: Completed[]) {
  return { count: sessions.length, weight: tonnage(sessions), load: sum(sessions.map(s => bandValue(s.band, 'load'))),
    kcal: sum(sessions.map(sessionCalories)) };
}

export function progressWeeks(sessions: Completed[], start: Date, duration: number) {
  const buckets = new Map<number, Completed[]>();
  for (const session of sessions) {
    const key = +weekStart(new Date(session.finished));
    const list = buckets.get(key) ?? [];
    list.push(session);
    buckets.set(key, list);
  }
  return Array.from({ length: duration }, (_, i) => {
    const date = addDays(start, i * 7);
    const entries = buckets.get(+date) ?? [];
    const strength = totals(entries.filter(s => s.plan.type === 'strength'));
    const cardio = totals(entries.filter(s => s.plan.type === 'cardio'));
    const heart = entries.flatMap(s => {
      const rate = bandValue(s.band, 'hr_avg');
      return rate === null ? [] : [rate];
    });
    const zones = [0, 0, 0, 0, 0];
    for (const session of entries) zoneShares(session.band)?.forEach(({ seconds }, i) => { zones[i] += seconds; });
    const zoneTotal = zones.reduce((a, b) => a + b, 0);
    return { date, entries, strength, cardio, total: totals(entries), zones: zoneTotal ? zones.map(v => v / zoneTotal) : null,
      heart: heart.length ? heart.reduce((a, b) => a + b, 0) / heart.length : null };
  });
}
export type ProgressWeek = ReturnType<typeof progressWeeks>[number];

export function rollingLoad(weeks: ProgressWeek[], field: 'load' | 'weight') {
  return weeks.map((_, i) => {
    const slice = weeks.slice(Math.max(0, i - 3), i + 1);
    const values = slice.flatMap(w => w.total[field] === null ? w.entries.length ? [] : [0] : [w.total[field]!]);
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  });
}

export function progressStrength(sessions: Completed[]) {
  const ids = [...new Set(sessions.flatMap(s => s.plan.exercises.flatMap((block, i) =>
    'sets' in block && s.blocks[i].sets.some(set => set.done) ? [block.exercise_id] : [])))];
  return ids.flatMap(id => {
    const rows = exerciseHistory(sessions, id).flatMap(({ session, blocks }) => {
      const sets = blocks.flatMap(b => b.sets);
      const best = bestSet({ ...blocks[0], sets });
      const reps = sets.filter(set => set.done && !numberFrom(set.weight)).reduce((max, set) => Math.max(max, numberFrom(set.reps) ?? 0), 0);
      if (!best) return [];
      const estimated = Math.max(0, ...measured(sets).map(set => set.estimated));
      return [{ session, blocks, best, reps, estimated }];
    });
    if (!rows.length) return [];
    const latest = rows.at(-1)!;
    const body = latest.best.weight === 0;
    const series = rows.flatMap(row => {
      const value = body ? row.reps : row.best.weight;
      return value ? [{ at: row.session.finished, value }] : [];
    });
    return [{ id, rows, latest, body, series, estimates: body ? [] : rows.filter(row => row.estimated > 0)
      .map(row => ({ at: row.session.finished, value: row.estimated })) }];
  }).sort((a, b) => {
    const rank = (id: string) => baseExercises.indexOf(id) < 0 ? baseExercises.length : baseExercises.indexOf(id);
    return rank(a.id) - rank(b.id) || b.rows.length - a.rows.length || a.id.localeCompare(b.id);
  });
}

export type StrengthProgress = ReturnType<typeof progressStrength>[number];
type RecordKey = keyof Records;
type Entry = NonNullable<Records[RecordKey]>;
export interface RecordEvent { exercise: string; key: RecordKey; old: Entry | undefined; next: Entry }

export function recordEvents(history: Completed[], start: Date) {
  const current = new Map<string, Records>();
  const groups = new Map<number, Completed[]>();
  for (const session of history) {
    const bucket = groups.get(session.finished) ?? [];
    bucket.push(session);
    groups.set(session.finished, bucket);
  }
  const meaningful = (key: RecordKey, a: Entry, b: Entry) =>
    a[key] > b[key] || (key === 'reps' && a.reps === b.reps && a.weight > b.weight);
  const events: RecordEvent[] = [];
  for (const [at, sessions] of groups) {
    const bestInSession = new Map<string, Records>();
    for (const session of sessions) session.plan.exercises.forEach((block, i) => {
      for (const set of measured(session.blocks[i].sets)) {
        const records = bestInSession.get(block.exercise_id) ?? {};
        const candidate = { ...set, date: at };
        for (const key of Object.keys(recordLabels) as RecordKey[]) {
          const prior = records[key];
          if (!prior || meaningful(key, candidate, prior)) records[key] = candidate;
        }
        bestInSession.set(block.exercise_id, records);
      }
    });
    for (const [exercise, items] of bestInSession) {
      const records = current.get(exercise) ?? {};
      for (const key of Object.keys(items) as RecordKey[]) {
        const next = items[key]!, old = records[key];
        if (old && !meaningful(key, next, old)) continue;
        records[key] = next;
        // Первый подход с весом — это стартовая точка, а не рекорд: событие только при улучшении.
        if (old && at >= +start) events.push({ exercise, key, old, next });
      }
      current.set(exercise, records);
    }
  }
  return { events: events.reverse(), current };
}

const distance = (log: BlockLog) => numberFrom(log.cardio.distance_km) ??
  (numberFrom(log.cardio.distance_m) === null ? null : numberFrom(log.cardio.distance_m)! / 1000);

export function cardioProgress(sessions: Completed[]) {
  const definitions = [
    { label: 'Гребля · темп на 500 м', id: 'rower', unit: '', inverse: true, read: (log: BlockLog) => timeSeconds(log.cardio.pace_500m) },
    { label: 'Гребля · мощность', id: 'rower', unit: 'Вт', inverse: false, read: (log: BlockLog) => numberFrom(log.cardio.avg_watts) ?? numberFrom(log.cardio.watts) },
    { label: 'Дорожка · скорость', id: 'treadmill', unit: 'км/ч', inverse: false, read: (log: BlockLog) => numberFrom(log.cardio.avg_speed_kmh) },
    { label: 'Дорожка · дистанция', id: 'treadmill', unit: 'км', inverse: false, read: distance },
  ];
  return definitions.flatMap(({ id, read, ...item }) => {
    const series = exerciseHistory(sessions.filter(s => s.plan.type === 'cardio'), id, false).flatMap(({ session, blocks }) => {
      const values = blocks.map(read).filter((value): value is number => value !== null && value > 0);
      return values.length ? [{ at: session.finished, value: item.inverse ? Math.min(...values) : Math.max(...values) }] : [];
    });
    if (!series.length) return [];
    const values = series.map(point => point.value);
    return [{ ...item, series, latest: series.at(-1)!.value, best: item.inverse ? Math.min(...values) : Math.max(...values) }];
  });
}

export function progressCalendar(sessions: Completed[], today: Date) {
  const start = addDays(weekStart(today), -77);
  const byDay = new Map<string, Completed[]>();
  for (const session of sessions) {
    if (session.finished < +start) continue;
    const key = dayKey(new Date(session.finished));
    const list = byDay.get(key) ?? [];
    list.push(session);
    byDay.set(key, list);
  }
  const useTL = [...byDay.values()].flat().some(s => bandValue(s.band, 'load') !== null);
  const days = Array.from({ length: 84 }, (_, i) => {
    const date = addDays(start, i);
    const key = dayKey(date);
    const sessions = byDay.get(key) ?? [];
    const values = totals(sessions);
    const kind = !sessions.length ? '' : sessions.some(s => s.plan.type === 'strength')
      ? sessions.some(s => s.plan.type === 'cardio') ? 'mixed' : 'strength' : 'cardio';
    return { date, key, sessions, kind, value: useTL ? values.load : values.weight };
  });
  return { days, unit: useTL ? 'TL' : 'кг', max: Math.max(1, ...days.map(day => day.value ?? 0)) };
}

export function workedMuscles(sessions: Completed[], lookup: (id: string) => Exercise | undefined) {
  return [...new Set(sessions.flatMap(s => s.plan.exercises.flatMap((block, i) => {
    const exercise = lookup(block.exercise_id);
    return exercise && s.blocks[i].sets.some(set => set.done) ? [...exercise.muscles_primary, ...exercise.muscles_secondary] : [];
  })))];
}

export type ProgressFinding =
  | { kind: 'strength'; id: string; gain: number; weeks: number }
  | { kind: 'records'; count: number; latest: RecordEvent }
  | { kind: 'muscles'; codes: string[] }
  | { kind: 'cardio'; share: number; count: number; total: number }
  | { kind: 'streak'; count: number };

export function progressFindings(weeks: ProgressWeek[], strength: StrengthProgress[], records: RecordEvent[],
  muscle: Record<string, number>, active: string[]): ProgressFinding[] {
  const out: ProgressFinding[] = [];
  const gain = strength.filter(s => !s.body && baseExercises.includes(s.id)).map(s => ({
    id: s.id, gain: s.series.at(-1)!.value - s.series[0].value,
    weeks: Math.max(1, Math.round(localDays(weekStart(new Date(s.series[0].at)), weekStart(new Date(s.series.at(-1)!.at))) / 7)),
  })).sort((a, b) => b.gain - a.gain)[0];
  if (gain && gain.gain >= insightLimits.strength) out.push({ kind: 'strength', ...gain });
  if (records.length) out.push({ kind: 'records', count: records.length, latest: records[0] });
  const low = active.filter(code => (muscle[code] ?? 0) < muscleGuide.low)
    .sort((a, b) => (muscle[a] ?? 0) - (muscle[b] ?? 0));
  if (low.length) out.push({ kind: 'muscles', codes: low.slice(0, 2) });
  const last = [...weeks].reverse().find(week => week.total.count >= weeklyGoal && week.strength.load !== null && week.cardio.load !== null);
  if (last && last.total.load && last.cardio.load! / last.total.load >= insightLimits.cardioShare) {
    out.push({ kind: 'cardio', share: last.cardio.load! / last.total.load, count: last.cardio.count, total: last.total.count });
  }
  let streak = 0;
  let longest = 0;
  for (const week of weeks) {
    streak = week.total.count >= weeklyGoal ? streak + 1 : 0;
    longest = Math.max(streak, longest);
  }
  if (longest >= insightLimits.streak) out.push({ kind: 'streak', count: longest });
  return out.slice(0, insightLimits.max);
}
