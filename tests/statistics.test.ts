import { expect, test } from 'vitest';
import { createSession } from '../src/types.js';
import { addDays, blockVolume, completed, exerciseRecords, muscleLoad, progression, sessionRecords,
  timeSeconds, tonnage, weekSessions, weekStart, weeklyStreak } from '../src/statistics.js';
import type { Exercise, Plan, Strength } from '../src/types.js';

const press: Exercise = {
  id:'press', name:'Жим', equipment:'Штанга, скамья', technique:[],
  muscles_primary:['chest', 'triceps'], muscles_secondary:['front_delts', 'triceps'],
};
const block: Strength = { exercise_id:'press', sets:2, reps:'5–6', target_weight:50, rest_sec:90 };
const date = new Date(2026,10,30,18);
function session(day: Date, weight: string, reps: string, done = true, id = String(+day)) {
  const plan: Plan = { id, date:'2026-11-30', title:'Тест', type:'strength', duration_min:50, exercises:[block], warmup:[], rules:[] };
  const entry = createSession(plan);
  entry.started = +day - 60_000;
  entry.finished = +day;
  entry.blocks[0].sets[0] = { weight, reps, done };
  return entry;
}
test('completed sets contribute to volume and to primary and secondary muscle load', () => {
  const history = completed([session(date,'57,5','6'), session(addDays(date,1),'100','20',false)]);
  expect(tonnage(weekSessions(history,weekStart(date)))).toBe(345);
  expect(blockVolume(history[0].blocks[0])).toBe(345);
  expect(muscleLoad(history,id => id === 'press' ? press : undefined)).toEqual({chest:1,triceps:1,front_delts:.5});
});
test('a current partial week keeps the previous streak', () => {
  const entries = [-14,-13,-12,-7,-6,-5,0].map(offset => session(addDays(date,offset),'55','5'));
  expect(weeklyStreak(completed(entries),date)).toBe(2);
  entries.push(session(addDays(date,1),'55','5'),session(addDays(date,2),'55','5'));
  expect(weeklyStreak(completed(entries),addDays(date,3))).toBe(3);
});
test('records are grounded in completed weighted sets and include their dates', () => {
  const prior = session(addDays(date,-1),'55','5'), next = session(date,'56','7');
  const best = exerciseRecords(completed([prior,next])).get('press')!;
  expect(best.weight).toMatchObject({weight:56,date:+date});
  expect(best.estimated?.estimated).toBeCloseTo(56 * (1 + 7/30));
  expect(best.reps?.reps).toBe(7);
  expect(Object.keys(sessionRecords(next,[prior,next]).get('press')!)).toHaveLength(3);
  expect(sessionRecords(prior,[prior,next]).get('press')?.weight?.date).toBe(prior.finished);
  expect(sessionRecords(session(addDays(date,1),'56','7'),[prior,next]).get('press')).toEqual({});
});
test('progression requires every previous set to reach the target and uses the selected increment', () => {
  const previous = session(date,'55','6').blocks[0];
  const settings = {barbell:'5',dumbbell:'1'};
  expect(progression(block,previous,press,settings)).toBeNull();
  previous.sets[1] = {weight:'55',reps:'6',done:true};
  expect(progression(block,previous,press,settings)).toBe(5);
  expect(progression(block,previous,{...press,equipment:'Гантели'},settings)).toBe(1);
  expect(progression(block,previous,{...press,equipment:'Тренажёр'},settings)).toBeNull();
  expect(timeSeconds('2:12')).toBe(132);
});
