import { readFileSync } from 'node:fs';
import { afterEach, expect, test } from 'vitest';
import { catalogueResults, catalogueState } from '../src/catalogue.js';
import type { Exercise } from '../src/types.js';

const exercises: Exercise[] = JSON.parse(readFileSync('data/exercises.json', 'utf8'));
const sections = (html: string) => [...html.matchAll(/data-group="([^"]+)"/g)].map(m => m[1]);
const idsIn = (html: string, group: string) => {
  const part = html.split(`data-group="${group}"`)[1]?.split('data-group=')[0] ?? '';
  return [...part.matchAll(/#exercise\/([a-z_]+)/g)].map(m => m[1]);
};
afterEach(() => { catalogueState.muscle = ''; catalogueState.kind = ''; catalogueState.query = ''; });

test('muscle filter lists main-target exercises first and helpers separately', () => {
  catalogueState.muscle = 'back';
  const html = catalogueResults({ exercises, sessions: [], plans: [] });
  expect(idsIn(html, 'back')).toEqual(expect.arrayContaining(['pull_up', 'lat_pulldown', 'seated_cable_row']));
  expect(idsIn(html, 'back')).not.toContain('squat');
  expect(idsIn(html, 'helpers')).toContain('squat');
  expect(sections(html).at(-1)).toBe('helpers');
});

test('chest filter does not show triceps-only exercises as chest work', () => {
  catalogueState.muscle = 'chest';
  const html = catalogueResults({ exercises, sessions: [], plans: [] });
  expect(idsIn(html, 'chest')).toEqual(expect.arrayContaining(['bench_press', 'incline_dumbbell_press']));
  expect(html).not.toContain('#exercise/rope_pushdown');
});
