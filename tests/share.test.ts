import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportBackup, exportSession, importBackup } from '../src/backup.js';
import { summary } from '../src/presentation.js';
import { shareFile } from '../src/share.js';
import { createSession } from '../src/types.js';
import type { Plan } from '../src/types.js';

const plan: Plan = {
  id: 'qa-photo', date: '2026-12-05', title: 'Проверка экспорта', type: 'cardio',
  duration_min: 30, warmup: [], rules: [],
  exercises: [{ exercise_id: 'rower', duration_min: 30, target: '30 минут', log_fields: ['distance_m'] }],
};
const name = (id: string) => id;
const photo = (id: string, value: string) => ({ id, blob: new Blob([value], { type: 'image/jpeg' }) });
const workout = () => ({
  ...createSession(plan),
  started: Date.parse('2026-12-05T01:00:00+03:00'),
  finished: Date.parse('2026-12-05T01:30:00+03:00'),
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('exportSession', () => {
  it('uses the local date of the finish or start', async () => {
    vi.stubEnv('TZ', 'Europe/Moscow');
    const session = workout();
    expect((await exportSession(session, [], name)).filename).toBe('trenirovka-2026-12-05-qa-photo.txt');
    const draft = { ...session, finished: null, started: Date.parse('2026-12-06T01:30:00+03:00') };
    expect((await exportSession(draft, [], name)).filename).toBe('trenirovka-2026-12-06-qa-photo.txt');
    expect((await exportSession({ ...session, id: '2026-12-05-t6' }, [], name)).filename).toBe('trenirovka-2026-12-05-t6.txt');
  });

  it('exports one session with the Claude report and round-trips both photos', async () => {
    vi.stubGlobal('FileReader', class {
      result = '';
      onload?: () => void;

      async readAsDataURL(blob: Blob) {
        this.result = 'data:' + blob.type + ';base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64');
        this.onload?.();
      }
    });
    const session = {
      ...workout(),
      sharedAt: Date.parse('2026-12-05T01:40:00+03:00'),
      band: { values: { hr_avg: '120' }, detected: [], photo: photo('band', 'watch screenshot') },
    };
    session.blocks[0].photos = [photo('rower', 'monitor photo')];
    const { content } = await exportSession(session, [session], name);
    const parsed = JSON.parse(content);
    expect(parsed.report).toBe(summary(session, [session], name).report);
    expect(parsed.sessions).toEqual(JSON.parse(await exportBackup([session], true)).sessions);
    const imported = await importBackup(content);
    expect(imported).toHaveLength(1);
    expect(imported[0]).toEqual(session);
    expect(await imported[0].blocks[0].photos[0].blob.text()).toBe('monitor photo');
    expect(await imported[0].band?.photo?.blob.text()).toBe('watch screenshot');
  });
});

describe('shareFile', () => {
  function mockDownload() {
    vi.useFakeTimers();
    const link = { href: '', download: '', click: vi.fn() };
    vi.stubGlobal('document', { createElement: vi.fn(() => link) });
    return link;
  }

  it('shares a plain text file', async () => {
    const share = vi.fn<(data: ShareData) => Promise<void>>().mockResolvedValue(undefined);
    const canShare = vi.fn(() => true);
    const link = mockDownload();
    vi.stubGlobal('navigator', { canShare, share });
    expect(await shareFile('workout.txt', '{}')).toBe('shared');
    const { files, title } = share.mock.calls[0][0];
    expect(canShare).toHaveBeenCalledWith({ files });
    expect(title).toBe('workout.txt');
    expect(files).toHaveLength(1);
    expect(files?.[0]).toBeInstanceOf(File);
    expect(files?.[0].type).toBe('text/plain');
    expect(files?.[0].name).toBe('workout.txt');
    expect(await files?.[0].text()).toBe('{}');
    expect(link.click).not.toHaveBeenCalled();
  });

  it('cancels without downloading or notifying', async () => {
    const link = mockDownload();
    const notify = vi.fn();
    vi.stubGlobal('navigator', {
      canShare: () => true,
      share: vi.fn().mockRejectedValue(new DOMException('Dismissed', 'AbortError')),
    });
    expect(await shareFile('workout.txt', '{}', notify)).toBe('cancelled');
    expect(link.click).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('downloads when canShare is missing', async () => {
    const link = mockDownload();
    const notify = vi.fn();
    vi.stubGlobal('navigator', {});
    expect(await shareFile('workout.txt', '{}', notify)).toBe('downloaded');
    expect(link.download).toBe('workout.txt');
    expect(link.click).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith('Файл скачан');
    vi.runOnlyPendingTimers();
  });

  it('downloads and explains an error opening the share menu', async () => {
    const link = mockDownload();
    const notify = vi.fn();
    vi.stubGlobal('navigator', {
      canShare: () => true,
      share: vi.fn().mockRejectedValue(new DOMException('Unavailable', 'NotAllowedError')),
    });
    expect(await shareFile('workout.txt', '{}', notify)).toBe('downloaded');
    expect(link.click).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith('Не удалось открыть меню «Поделиться» — файл скачан');
    vi.runOnlyPendingTimers();
  });
});
