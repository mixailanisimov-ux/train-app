import { describe, expect, it } from 'vitest';
import { exportBackup, importBackup } from '../src/backup.js';
import { cardioChange, previousBlock, sessionStats } from '../src/insights.js';
import { summary } from '../src/presentation.js';
import { createSession } from '../src/types.js';
import type { Cardio, Plan } from '../src/types.js';
import { addCardioBlock, removeCardioBlock } from '../src/workout-blocks.js';
import fixture from './fixtures/plan.json';

const strength: Plan = { ...fixture, type: 'strength' };
const treadmill: Cardio = { exercise_id: 'treadmill', duration_min: 5, target: 'Легко', log_fields: ['distance_km'] };
const name = (id: string) => id === 'rower' ? 'Гребной тренажёр' : 'Беговая дорожка';

describe('warmup and cooldown', () => {
  it('inserts matching logs in order, preserves the source plan and round-trips the backup', async () => {
    const plan: Plan = {
      ...strength, exercises: [treadmill, { ...treadmill, role: 'warmup' }, ...strength.exercises],
    };
    const session = createSession(plan);
    expect(addCardioBlock(session, 'warmup', 'rower')).toBe(2);
    expect(addCardioBlock(session, 'warmup', 'elliptical')).toBe(3);
    const cooldown = addCardioBlock(session, 'cooldown', 'treadmill')!;
    expect(cooldown).toBe(session.plan.exercises.length - 1);
    expect(session.plan.exercises).toHaveLength(plan.exercises.length + 3);
    expect(plan.exercises).toHaveLength(strength.exercises.length + 2);
    expect(session.blocks).toHaveLength(session.plan.exercises.length);
    expect(session.plan.exercises[2]).toMatchObject({
      exercise_id: 'rower', role: 'warmup', added: true, duration_min: 5,
      target: 'Разминка', log_fields: ['duration_min', 'distance_m', 'pace_500m', 'stroke_rate_spm', 'kcal'],
    });
    expect(session.plan.exercises[cooldown]).toMatchObject({
      exercise_id: 'treadmill', role: 'cooldown', added: true, duration_min: 5, target: 'Заминка',
    });
    session.blocks[2].cardio.distance_m = '1020';
    expect(await importBackup(await exportBackup([session], true))).toEqual([session]);
    session.blocks.pop();
    await expect(importBackup(await exportBackup([session], false))).rejects.toThrow();
  });

  it('only removes user-added blocks from an active session', () => {
    const session = createSession({ ...strength, exercises: [{ ...treadmill, role: 'warmup' }, ...strength.exercises] });
    const mainLog = session.blocks[1];
    const index = addCardioBlock(session, 'warmup', 'rower')!;
    expect(removeCardioBlock(session, 0)).toBe(false);
    expect(removeCardioBlock(session, index)).toBe(true);
    expect(session.blocks[1]).toBe(mainLog);
    expect(session.blocks).toHaveLength(session.plan.exercises.length);
    const end = addCardioBlock(session, 'cooldown', 'treadmill')!;
    session.finished = session.started + 1;
    expect(removeCardioBlock(session, end)).toBe(false);
    expect(addCardioBlock(session, 'warmup', 'rower')).toBeUndefined();
  });

  it('labels both roles in the report and includes time, distance and calories in totals', () => {
    const draft = createSession(strength);
    const warmup = addCardioBlock(draft, 'warmup', 'rower')!;
    const cooldown = addCardioBlock(draft, 'cooldown', 'treadmill')!;
    draft.blocks[warmup].cardio = { duration_min: '5:12', distance_m: '1020', kcal: '45', pace_500m: '2:15' };
    draft.blocks[cooldown].cardio = { duration_min: '4:48', distance_km: '0,5', kcal: '30' };
    const session = { ...draft, finished: draft.started + 60_000 };
    const report = summary(session, [], name).report;
    expect(report).toContain('Разминка — Гребной тренажёр:');
    expect(report).toContain('Заминка — Беговая дорожка:');
    expect(sessionStats(session, () => undefined)).toMatchObject({ minutes: 10, distance: 1.52, kcal: 75, pace: null, mainDistance: null });
    expect(sessionStats({ ...session, finished: draft.started + 30 * 60_000 }, () => undefined).minutes).toBe(30);
  });

  it('compares the same exercise only with the same role', () => {
    const logged = (id: string, finished: number, role?: Cardio['role'], distance = '3') => {
      const session = createSession({ ...strength, id, type: 'cardio', exercises: [{ ...treadmill, role }] });
      session.blocks[0].cardio.distance_km = distance;
      return { ...session, finished };
    };
    const main = logged('main', 1, undefined, '3');
    const warmup = logged('warm', 2, 'warmup', '1');
    const current = logged('current', 3, undefined, '4');
    const latestWarmup = logged('current-warm', 4, 'warmup', '1.2');
    expect(previousBlock(current, 0, [warmup])).toBeUndefined();
    const previous = previousBlock(current, 0, [main, warmup]);
    expect(cardioChange('distance_km', '4', previous?.cardio.distance_km)?.previous).toBe(3);
    expect(previousBlock(latestWarmup, 0, [main, warmup, current])).toBe(warmup.blocks[0]);
  });
});
