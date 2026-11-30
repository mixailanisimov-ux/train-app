import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { bestSet, cardioChange, change, headline, loadVsAverage, previousBlock, previousOfKind, sessionStats,
  strengthChange, weekSummary, zoneShares } from '../src/insights.js';
import { completed, weekStart } from '../src/statistics.js';
import type { Exercise, Session } from '../src/types.js';

const history = completed(JSON.parse(readFileSync('tests/fixtures/history-sample.json', 'utf8')).sessions as Session[]);
const exercises: Exercise[] = JSON.parse(readFileSync('data/exercises.json', 'utf8'));
const lookup = (id: string) => exercises.find(ex => ex.id === id);
const byId = (id: string) => history.find(s => s.id === id)!;

test('zone shares add up and keep the Mi Fitness order', () => {
  const zones = zoneShares(byId('2026-11-30-t4').band)!;
  expect(zones.map(z => z.label)).toEqual(['Лёгкая', 'Жиросжигание', 'Аэробная', 'Анаэробная', 'МПК']);
  expect(zones.reduce((a, z) => a + z.share, 0)).toBeCloseTo(1);
  expect(zones[1].seconds).toBe(30 * 60 + 8);
  expect(zoneShares(undefined)).toBeNull();
});

test('session stats: strength and cardio', () => {
  const t3 = sessionStats(byId('2026-11-28-t3'), lookup);
  expect(t3.kind).toBe('strength');
  expect(t3.minutes).toBe(91);
  expect(t3.tonnage).toBeGreaterThan(0);
  expect(t3.hrAvg).toBe(138);
  const t4 = sessionStats(byId('2026-11-30-t4'), lookup);
  expect(t4.distance).toBeCloseTo(3.48 + 2.316);
  expect(t4.pace).toBe(132);
  expect(t4.speed).toBe(9);
});

test('headline compares with the previous session of the same kind', () => {
  const t4 = byId('2026-11-30-t4');
  const prev = previousOfKind(t4, history)!;
  expect(prev.id).toBe('2026-11-23-cardio');
  const h = headline(sessionStats(t4, lookup), sessionStats(prev, lookup))!;
  expect(h.label).toBe('темп гребли');
  expect(h.change.better).toBe(true); // 2:12 быстрее 2:22
  expect(headline(sessionStats(byId('2026-11-20-trial'), lookup), undefined)).toBeNull();
});

test('strength change: weight, reps, bodyweight, no previous', () => {
  const t3 = byId('2026-11-28-t3');
  const bench = t3.plan.exercises.findIndex(b => b.exercise_id === 'bench_press');
  const prevBench = previousBlock(t3, bench, history)!;
  expect(bestSet(prevBench)!.weight).toBe(55);
  expect(strengthChange(t3.blocks[bench], prevBench)).toEqual({ text: 'как в прошлый раз', better: null });
  const dip = t3.plan.exercises.findIndex(b => b.exercise_id === 'dip');
  expect(previousBlock(t3, dip, history)).toBeUndefined();
  expect(strengthChange(t3.blocks[dip], undefined)).toBeNull();
  const own = { sets: [{ weight: '', reps: '12', done: true }], cardio: {}, detected: [], done: false, note: '', photos: [] };
  const before = { ...own, sets: [{ weight: '', reps: '10', done: true }] };
  expect(strengthChange(own, before)).toEqual({ text: '+2 повт.', better: true });
  const empty = { ...own, sets: [{ weight: '50', reps: '5', done: false }] };
  expect(strengthChange(own, empty)).toBeNull();
});

test('cardio change knows pace is better when lower', () => {
  expect(cardioChange('pace_500m', '2:12', '2:22')!.better).toBe(true);
  expect(cardioChange('distance_m', '2316', '2149')!.better).toBe(true);
  expect(cardioChange('distance_m', '2316', undefined)).toBeNull();
  expect(change(5, 0)).toBeNull();
});

test('week summary and load against the 4-week average', () => {
  const week = weekSummary(history, weekStart(new Date(2026, 10, 25)));
  expect(week.count).toBe(3);
  expect(week.load).toBe(121 + 155 + 142);
  expect(week.days.map(d => d.kind)).toEqual(['cardio', null, 'strength', null, null, 'strength', null]);
  const avg = loadVsAverage(byId('2026-11-30-t4'), history)!;
  expect(avg.average).toBeCloseTo((189 + 121 + 155 + 142) / 4);
});

test('cardio blocks compare only with the same kind of workout; duration has no delta', () => {
  const t4 = byId('2026-11-30-t4');
  const tread = t4.plan.exercises.findIndex(b => b.exercise_id === 'treadmill');
  expect(previousBlock(t4, tread, history)!.cardio.distance_km).toBe('3.33'); // 23.11, а не разминка 25.11
  expect(cardioChange('duration_min', '23:23', '12:00')).toBeNull();
});
