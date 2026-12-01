import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cardioProgress, progressCalendar, progressFindings, progressPeriod, progressStrength,
  progressWeeks, recordEvents, rollingLoad, totals } from '../src/progress-insights.js';
import { completed, weekStart } from '../src/statistics.js';
import type { Session } from '../src/types.js';

const fixture = (file: string) => completed((JSON.parse(readFileSync(new URL(`./fixtures/${file}.json`, import.meta.url), 'utf8')) as {
  sessions: Session[];
}).sessions);
const sample = fixture('history-sample');
const demo = fixture('progress-demo');
const date = new Date(2026, 11, 6, 20);

describe('инфографика прогресса', () => {
  it('выбирает равные периоды, не включая будущие записи, и строит календарь на 12 недель', () => {
    const monday = new Date(2026, 10, 30, 20);
    const period = progressPeriod(demo, monday, 'month');
    expect(period.duration).toBe(4);
    expect(period.current.at(-1)?.plan.date).toBe('2026-11-30');
    expect(period.previous?.some(s => s.plan.date === '2026-11-02')).toBe(true);
    expect(period.previous?.some(s => s.plan.date === '2026-11-04')).toBe(false);
    expect(progressPeriod(demo, date, 'all').previous).toBeNull();
    expect(progressCalendar(demo, date).days).toHaveLength(84);
    expect(progressCalendar(demo, date).days.filter(d => d.sessions.length)).toHaveLength(30);
  });
  it('складывает показания и зоны, оставляет нули только для известных значений и дней отдыха', () => {
    const before = weekStart(new Date(2026, 10, 23));
    const weeks = progressWeeks(sample, before, 2);
    expect(totals(weeks[0].entries)).toMatchObject({ count: 3, load: 418, kcal: 2426 });
    expect(weeks[0].cardio.load).toBe(121);
    expect(weeks[0].zones?.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    expect(rollingLoad(weeks, 'load')).toEqual([418, 277]);
    expect(totals([{ ...sample[0], band: undefined }]).load).toBeNull();
  });
  it('сравнивает собственный вес по повторам, дорожку по скорости и греблю по меньшему темпу', () => {
    expect(progressStrength(sample).find(x => x.id === 'dip')).toMatchObject({ body: true, latest: { best: { reps: 12 } } });
    expect(progressStrength(sample).find(x => x.id === 'pull_up')).toMatchObject({ body: false, latest: { best: { weight: 2.5, reps: 10 } } });
    expect(progressStrength(sample).find(x => x.id === 'bench_press')?.estimates.length).toBeGreaterThan(1);
    expect(cardioProgress(sample)[0]).toMatchObject({ latest: 132, best: 132, inverse: true });
    expect(cardioProgress(sample)[0].series[0].value).toBe(142);
  });
  it('показывает предыдущий личный результат, включая результаты до начала периода', () => {
    const { events } = recordEvents(demo, new Date(2026, 9, 1));
    expect(events.some(e => e.key === 'weight' && e.old && e.next.weight > e.old.weight)).toBe(true);
    expect(events[0].next.date).toBeGreaterThan(events.at(-1)!.next.date);
  });
  const window = progressPeriod(demo, date, 'quarter');
  const weeks = progressWeeks(window.current, window.start, window.duration);
  it('сигнализирует о росте веса в базовом упражнении', () => {
    expect(progressFindings(weeks, progressStrength(window.current), [], {}, []).some(f => f.kind === 'strength')).toBe(true);
  });
  it('считает рекорды и выбирает последний', () => {
    const records = recordEvents(demo, window.start).events;
    expect(progressFindings([], [], records, {}, [])).toEqual([{ kind: 'records', count: records.length, latest: records[0] }]);
  });
  it('выделяет группы строго ниже порога', () => {
    expect(progressFindings([], [], [], { calves: 5.5, pecs: 6 }, ['calves', 'pecs']))
      .toEqual([{ kind: 'muscles', codes: ['calves'] }]);
  });
  it('показывает долю кардио при достижении порога TL', () => {
    const sessions = demo.slice(0, 3).map(s => ({ ...s, band: { ...s.band!, values: {
      ...s.band!.values, load: s.plan.type === 'cardio' ? '150' : '100',
    } } }));
    const first = progressWeeks(sessions, weekStart(new Date(sessions[0].finished)), 1);
    expect(progressFindings(first, [], [], {}, [])).toEqual([{ kind: 'cardio', share: 150 / 350, count: 1, total: 3 }]);
  });
  it('разрывает серию на пропущенной неделе', () => {
    expect(progressFindings(weeks, [], [], {}, []).find(f => f.kind === 'streak')).toEqual({ kind: 'streak', count: 4 });
  });
});
