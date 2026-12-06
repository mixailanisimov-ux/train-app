import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { metrics } from '../src/types.ts';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const id = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]*$/.test(value);
const text = value => typeof value === 'string' && value.trim().length > 0;
const strings = value => Array.isArray(value) && value.every(text);
const nonnegative = value => Number.isFinite(value) && value >= 0;
const check = (value, file, field) => {
  if (!value) throw new Error(`${file}: проверь поле ${field}`);
};
const exerciseFile = 'data/exercises.json';
const exercises = read(exerciseFile);
check(Array.isArray(exercises), exerciseFile, 'список упражнений');
const exerciseIds = new Set();
for (const [i, ex] of exercises.entries()) {
  const at = field => `[${i}].${field}`;
  check(ex && id(ex.id) && !exerciseIds.has(ex.id), exerciseFile, at('id'));
  exerciseIds.add(ex.id);
  if (ex.illustration !== undefined) {
    check(typeof ex.illustration === 'string' && /^[a-z0-9_-]+\.jpg$/.test(ex.illustration)
      && existsSync('public/exercises/' + ex.illustration), exerciseFile, at('illustration'));
  }

  for (const key of ['name', 'equipment']) check(text(ex[key]), exerciseFile, at(key));
  for (const key of ['muscles_primary', 'muscles_secondary', 'technique']) check(strings(ex[key]), exerciseFile, at(key));
  if (ex.kind !== undefined) check(['strength', 'cardio'].includes(ex.kind), exerciseFile, at('kind'));
  if (ex.pattern !== undefined) check(ex.kind !== 'cardio' && ['compound', 'isolation'].includes(ex.pattern), exerciseFile, at('pattern'));
  for (const [key, min, max] of [['steps', 3, 5], ['mistakes', 2, 3]]) {
    if (ex[key] !== undefined) check(strings(ex[key]) && ex[key].length >= min && ex[key].length <= max, exerciseFile, at(key));
  }
  for (const key of ['setup', 'breathing', 'reps_hint', 'rest_hint']) {
    if (ex[key] !== undefined) check(text(ex[key]), exerciseFile, at(key));
  }
  if (ex.alternatives !== undefined) check(Array.isArray(ex.alternatives) && ex.alternatives.every(id)
    && new Set(ex.alternatives).size === ex.alternatives.length && !ex.alternatives.includes(ex.id), exerciseFile, at('alternatives'));
  if (ex.figure) {
    const { equipment_svg: svg, start, end, arrows } = ex.figure;
    const coords = (value, min) => Array.isArray(value) && value.length >= min && value.length % 2 === 0 && value.every(Number.isFinite);
    const pose = value => value && coords(value.head, 2) && value.head.length === 2 &&
      Array.isArray(value.lines) && value.lines.every(line => coords(line, 4)) &&
      ['plates', 'dumbbells', 'dumbbells_vertical', 'cables'].every(key =>
        value[key] === undefined || (Array.isArray(value[key]) && value[key].every(line => coords(line, key === 'cables' ? 4 : 2))));
    check((svg === undefined || svg === '' || /^(<path d="[A-Za-z0-9 .,+-]+"\/>)+$/.test(svg)) &&
      (start === null || pose(start)) && pose(end) &&
      (arrows === undefined || Array.isArray(arrows) && arrows.every(line => coords(line, 4) && line.length === 4)),
    exerciseFile, at('figure'));
  }
}
for (const [i, ex] of exercises.entries()) {
  for (const alternative of ex.alternatives ?? []) check(exerciseIds.has(alternative), exerciseFile, `[${i}].alternatives: ${alternative}`);
}
const files = readdirSync('data/workouts').filter(file => file.endsWith('.json'));
const ids = new Set();
const index = files.map(filename => {
  const path = 'data/workouts/' + filename;
  const plan = read(path);
  check(plan && id(plan.id) && !ids.has(plan.id), path, 'id');
  ids.add(plan.id);
  check(id(filename.slice(0, -5)), path, 'имя файла');
  const date = new Date(plan.date);
  check(typeof plan.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(plan.date) &&
    Number.isFinite(+date) && date.toISOString().slice(0, 10) === plan.date, path, 'date');
  check(text(plan.title), path, 'title');
  check(['strength', 'cardio'].includes(plan.type), path, 'type');
  check(nonnegative(plan.duration_min), path, 'duration_min');
  for (const key of ['warmup','rules']) check(strings(plan[key]), path, key);
  if (plan.notes !== undefined) check(typeof plan.notes === 'string', path, 'notes');
  check(Array.isArray(plan.exercises) && plan.exercises.length > 0, path, 'exercises');
  for (const [i, block] of plan.exercises.entries()) {
    const at = field => `exercises[${i}].${field}`;
    check(block && id(block.exercise_id) && exerciseIds.has(block.exercise_id), path, at('exercise_id'));
    if (block.role !== undefined) check(['warmup', 'cooldown'].includes(block.role), path, at('role'));
    if (block.cues !== undefined) check(strings(block.cues), path, at('cues'));
    if (block.alternative != null) check(id(block.alternative.exercise_id) && exerciseIds.has(block.alternative.exercise_id) && text(block.alternative.note), path, at('alternative'));
    if ('sets' in block) {
      check(Number.isInteger(block.sets) && block.sets > 0 && block.sets <= 100, path, at('sets'));
      check(text(block.reps), path, at('reps'));
      check(block.target_weight === null || nonnegative(block.target_weight), path, at('target_weight'));
      check(nonnegative(block.rest_sec), path, at('rest_sec'));
      if (block.weight_note !== undefined) check(typeof block.weight_note === 'string', path, at('weight_note'));
    } else {
      check(nonnegative(block.duration_min), path, at('duration_min'));
      check(text(block.target), path, at('target'));
      check(strings(block.log_fields) && block.log_fields.every(key => Object.hasOwn(metrics, key)) &&
        new Set(block.log_fields).size === block.log_fields.length, path, at('log_fields'));
    }
  }
  return { id: plan.id, date: plan.date, title: plan.title, type: plan.type, file: 'workouts/' + filename };
});
index.sort((a,b) => a.date.localeCompare(b.date));
rmSync('public/data', { recursive: true, force: true });
mkdirSync('public/data/workouts', { recursive: true });
cpSync(exerciseFile, 'public/data/exercises.json');
for (const filename of files) cpSync('data/workouts/' + filename, 'public/data/workouts/' + filename);
writeFileSync('public/data/index.json', JSON.stringify(index));

if (process.argv.includes('--ocr')) {
  const root = 'node_modules/';
  const core = root + 'tesseract.js-core/';
  rmSync('public/ocr', { recursive: true, force: true });
  mkdirSync('public/ocr', { recursive: true });
  for (const file of ['tesseract.min.js', 'worker.min.js']) cpSync(root + 'tesseract.js/dist/' + file, 'public/ocr/' + file);
  for (const file of readdirSync(core).filter(file => /^tesseract-core.*\.wasm(?:\.js)?$/.test(file))) {
    cpSync(core + file, 'public/ocr/' + file);
  }
  for (const lang of ['rus','eng']) {
    cpSync(root + `@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`, `public/ocr/${lang}.traineddata.gz`);
  }
}
