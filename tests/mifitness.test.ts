import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseMiFitness, parseZones } from '../src/ocr.js';
import { exportBackup, importBackup } from '../src/backup.js';
import { createSession } from '../src/types.js';
import { summary } from '../src/presentation.js';
import { main, zones, expected } from './mifitness-cases.mjs';

test('Mi Fitness summary screen: main metrics and heart-rate zones', () => {
  const parsed = parseMiFitness(main);
  expect({ ...parsed, ...parseZones(zones, parsed.duration) }).toEqual(expected);
});

test('zones are ignored when they do not add up to the workout time', () => {
  expect(parseZones('00:05:28 00:30:08 00:21:03 00:17:41 00:06:28', '00:30:00')).toEqual({});
});

test('band data survives backup and appears in the report', async () => {
  const plan = JSON.parse(readFileSync('tests/fixtures/plan.json', 'utf8'));
  const session = createSession(plan);
  session.finished = session.started + 60_000;
  session.band = { values: { hr_avg: '140', hr_max: '178', kcal_active: '810' }, detected: ['hr_avg'],
    photo: { id: 'band', blob: new Blob(['jpeg'], { type: 'image/jpeg' }) } };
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
  try { raw = await exportBackup([session], true); } finally { globalThis.FileReader = oldReader; }
  const [restored] = await importBackup(raw);
  expect(restored.band?.values).toEqual(session.band.values);
  expect(restored.band?.photo?.id).toBe('band');
  expect(summary(restored, [restored], id => id).report).toContain('пульс ср. 140 / макс. 178');
});
