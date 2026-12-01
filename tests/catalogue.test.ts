import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Exercise, Plan } from '../src/types.js';

const data = new URL('../data/', import.meta.url);
const read = <T>(path: string) => JSON.parse(readFileSync(new URL(path, data), 'utf8')) as T;
const catalogue = read<Exercise[]>('exercises.json');
const byId = new Map(catalogue.map(exercise => [exercise.id, exercise]));
const files = readdirSync(new URL('workouts/', data)).filter(file => file.endsWith('.json'));

describe('справочник упражнений', () => {
  it('покрывает основные упражнения и замены из всех планов', () => {
    for (const file of files) {
      for (const block of read<Plan>('workouts/' + file).exercises) {
        expect(byId.has(block.exercise_id), `${file}: ${block.exercise_id}`).toBe(true);
        if (block.alternative) expect(byId.has(block.alternative.exercise_id), `${file}: ${block.alternative.exercise_id}`).toBe(true);
      }
    }
  });
  it('содержит иллюстрацию и инструкцию для каждой записи', () => {
    for (const exercise of catalogue) {
      expect(exercise.illustration, exercise.id).toBeTruthy();
      expect(existsSync(new URL('../public/exercises/' + exercise.illustration, import.meta.url)), exercise.id).toBe(true);
      expect(exercise.steps?.length, exercise.id).toBeGreaterThanOrEqual(3);
      expect(exercise.steps?.length, exercise.id).toBeLessThanOrEqual(5);
      expect(exercise.steps?.every(step => step.trim()), exercise.id).toBe(true);
      expect(exercise.mistakes?.length, exercise.id).toBeGreaterThanOrEqual(2);
      expect(exercise.mistakes?.length, exercise.id).toBeLessThanOrEqual(3);
      if (exercise.kind === 'strength') expect(exercise.pattern, exercise.id).toBeTruthy();
      for (const alt of exercise.alternatives ?? []) expect(byId.has(alt), exercise.id).toBe(true);
    }
  });
  it('включает все новые упражнения и схемы движений', () => {
    for (const id of ['elliptical', 'assisted_pull_up', 't_bar_row', 'preacher_curl', 'back_extension', 'reverse_plank', 'cable_lateral_raise']) {
      expect(byId.get(id)?.figure, id).toBeDefined();
    }
  });
});
