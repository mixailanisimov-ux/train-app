import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { parseMatrix } from '../dist/src/ocr.js';
import { createSession } from '../dist/src/types.js';
import { summary } from '../dist/src/presentation.js';
import { exportBackup, importBackup } from '../dist/src/backup.js';
import { treadmill, rower } from './ocr-cases.mjs';

const plan = JSON.parse(await readFile('data/workouts/2026-12-02-t5.json', 'utf8'));
test('Matrix treadmill: time, distance, speed, incline, calories', () => {
  assert.deepEqual(parseMatrix('treadmill', treadmill.raw), treadmill.output);
  assert.deepEqual(parseMatrix('treadmill', '23:23 минуты\n3,48 км\n9,0 км/ч\n0,9 %\n270 ккал'), treadmill.output);
});
test('Matrix rower: elapsed time, not pause time', () => {
  assert.deepEqual(parseMatrix('rower', rower.raw), rower.output);
  assert.deepEqual(parseMatrix('rower', rower.raw.replace('2316m 10:10', '2316m\n10:10')), rower.output);
  assert.deepEqual(parseMatrix('rower', '01:43\nPause\n2316m'), { distance_m: '2316' });
  assert.equal(parseMatrix('rower', rower.raw).avg_watts, undefined);
});
test('Draft and report keep entered performance', () => {
  const session = createSession(plan);
  assert.equal(session.blocks[0].sets[0].weight, '57.5');
  assert.equal(session.blocks[0].sets[0].reps, '5');
  session.blocks[0].sets[0] = { weight: '57,5', reps: '6', done: true };
  session.note = 'Тестовая заметка';
  session.finished = session.started + 70 * 60_000;
  const result = summary(session, [], id => id);
  assert.equal(result.duration, 70);
  assert.equal(result.sets, 1);
  assert.equal(result.tonnage, 345);
  assert.match(result.report, /57,5×6/);
  assert.match(result.report, /Тестовая заметка/);
});
test('Backup restores an unfinished session and rejects malformed data', async () => {
  const session = createSession(plan);
  session.note = 'В процессе';
  session.restUntil = session.started + 5000;
  const raw = await exportBackup([session], false);
  assert.deepEqual(await importBackup(raw), [session]);
  await assert.rejects(importBackup('{"version":1,"sessions":[{"id":"bad"}]}'));
});

test('Service worker precaches the shell and workout files, and only activates updates on request', async () => {
  const { runInNewContext } = await import('node:vm');
  const source = await readFile('dist/sw.js', 'utf8');
  const handlers = new Map();
  let urls;
  let activations = 0;
  const cached = new Map();
  const cache = {
    addAll(requests) { urls = requests.map(request => request.url); },
    match(request) { return cached.get(request.url ?? request); },
  };
  const base = 'https://example.test/my-workouts/';
  class WorkerRequest {
    constructor(path) { this.url = new URL(path, base).href; }
  }
  runInNewContext(source, {
    URL, AbortSignal, Response, Request: WorkerRequest,
    self: {
      registration: { scope: base },
      addEventListener(type, handler) { handlers.set(type, handler); },
      skipWaiting() { activations += 1; },
    },
    caches: { open: async () => cache },
    fetch: async () => { throw new Error('offline'); },
  });
  let work;
  const waitUntil = promise => { work = promise; };
  handlers.get('install')({ waitUntil });
  await work;
  for (const filename of ['', 'src/main.js', 'manifest.webmanifest', 'data/index.json', 'data/workouts/2026-12-02-t5.json']) {
    assert.ok(urls.includes(base + filename));
  }
  assert.equal(activations, 0);
  const index = new Response('[{"id":"2026-12-02-t5"}]');
  cached.set(base + 'data/index.json', index);
  handlers.get('fetch')({ request: { method: 'GET', url: base + 'data/index.json' }, respondWith: waitUntil });
  assert.equal(await work, index);
  handlers.get('message')({ data: 'activate-update', waitUntil });
  assert.equal(activations, 1);
});
