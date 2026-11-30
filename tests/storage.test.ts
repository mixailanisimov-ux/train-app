import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { deleteSession, mergeSessions, openDatabase, readSessions, readSetting, saveSession, saveSetting } from '../src/db.js';
import { exportBackup, importBackup } from '../src/backup.js';
import { parseMatrix } from '../src/ocr.js';
import { createSession } from '../src/types.js';
import { treadmill, rower } from './ocr-cases.mjs';

const plan = JSON.parse(readFileSync('data/workouts/2026-12-02-t5.json', 'utf8'));
function fixture() {
  const session = createSession({
    ...plan,
    exercises: [...plan.exercises, { exercise_id: 'rower', duration_min: 10, target: '10 минут',
      log_fields: ['distance_m', 'duration_min', 'pace_500m', 'watts'] }],
  });
  session.restUntil = session.started + 30_000;
  session.note = 'Тренировка в процессе';
  session.blocks[0].sets[0] = { weight: '60', reps: '6', done: true };
  session.blocks[0].note = 'Первый блок';
  session.blocks[2].cardio = { distance_m: '2316', duration_min: '10:10', pace_500m: '2:12', watts: '170' };
  session.blocks[2].detected = ['pace_500m'];
  session.blocks[2].done = true;
  session.blocks[2].photos = [{ id: 'photo', blob: new Blob(['sample-jpeg'], { type: 'image/jpeg' }) }];
  return session;
}

test('each field survives database close and reopen', async () => {
  const session = fixture();
  let db = await openDatabase('reopen');
  await saveSession(db, session);
  db.close();
  db = await openDatabase('reopen');
  const [restored] = await readSessions(db);
  expect(restored).toEqual(session);
  expect(await restored.blocks[2].photos[0].blob.text()).toBe('sample-jpeg');
  expect(restored.finished).toBeNull();
  db.close();
});

test('export, delete and import restore entries; collisions only replace by choice', async () => {
  const session = fixture();
  const db = await openDatabase('backup');
  await saveSession(db, session);
  const oldReader = globalThis.FileReader;
  class Reader {
    result = '';
    onload?: () => void;
    readAsDataURL(blob: Blob) {
      void blob.arrayBuffer().then(buffer => {
        this.result = 'data:image/jpeg;base64,' + Buffer.from(buffer).toString('base64');
        this.onload?.();
      });
    }
  }
  globalThis.FileReader = Reader as unknown as typeof FileReader;
  let raw: string;
  try { raw = await exportBackup(await readSessions(db), true); }
  finally { globalThis.FileReader = oldReader; }
  await deleteSession(db, session.id);
  const incoming = await importBackup(raw);
  expect(await mergeSessions(db, incoming, new Set())).toBe(1);
  expect(await readSessions(db)).toEqual([session]);
  const changed = { ...session, note: 'другая запись' };
  expect(await mergeSessions(db, [changed], new Set())).toBe(0);
  expect(await mergeSessions(db, [changed], new Set([changed.id]))).toBe(1);
  expect((await readSessions(db))[0].note).toBe('другая запись');
  db.close();
});

test('version 1 to 2 keeps the previous session', async () => {
  const session = fixture();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('migration', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('sessions', { keyPath: 'id' }).put(session);
    request.onsuccess = () => { request.result.close(); resolve(); };
    request.onerror = () => reject(request.error);
  });
  const db = await openDatabase('migration');
  expect(db.version).toBe(2);
  expect(await readSessions(db)).toEqual([session]);
  await saveSetting(db, 'test', 123);
  expect(await readSetting(db, 'test')).toBe(123);
  db.close();
});

test('Matrix OCR output uses total duration and skips paused timer', () => {
  expect(parseMatrix('treadmill', treadmill.raw)).toEqual(treadmill.output);
  expect(parseMatrix('rower', rower.raw)).toEqual(rower.output);
});
