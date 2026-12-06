import { summary } from './presentation.js';
import { dayKey } from './statistics.js';
import { bandMetrics, metrics } from './types.js';
import type { Session } from './types.js';

function encode(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function serializeSession(session: Session, includePhotos: boolean) {
  return {
    ...session,
    blocks: await Promise.all(session.blocks.map(async block => ({
      ...block,
      photos: includePhotos
        ? await Promise.all(block.photos.map(async photo => ({ id: photo.id, data: await encode(photo.blob) })))
        : [],
    }))),
    ...(session.band ? { band: { ...session.band,
      photo: includePhotos && session.band.photo ? { id: session.band.photo.id, data: await encode(session.band.photo.blob) } : null } } : {}),
  };
}

export async function exportBackup(sessions: Session[], includePhotos: boolean) {
  return JSON.stringify({ version: 1, sessions: await Promise.all(sessions.map(session => serializeSession(session, includePhotos))) });
}

export async function exportSession(session: Session, history: Session[], name: (id: string) => string) {
  const date = dayKey(new Date(session.finished ?? session.started));
  const { report } = summary(session, history, name);
  return {
    filename: `trenirovka-${session.id.startsWith(date) ? session.id : `${date}-${session.id}`}.txt`,
    content: JSON.stringify({ version: 1, report, sessions: [await serializeSession(session, true)] }),
  };
}

const object = (raw: unknown): raw is Record<string, unknown> => !!raw && typeof raw === 'object' && !Array.isArray(raw);
const string = (raw: unknown): raw is string => typeof raw === 'string';
const finite = (raw: unknown): raw is number => typeof raw === 'number' && Number.isFinite(raw) && raw >= 0;
const strings = (raw: unknown) => Array.isArray(raw) && raw.every(string);
function validSession(raw: unknown): boolean {
  if (!object(raw) || !object(raw.plan) || !string(raw.id) || raw.id !== raw.plan.id || !raw.id) return false;
  const plan = raw.plan;
  if (!string(plan.date) || !/^\d{4}-\d\d-\d\d$/.test(plan.date) || !Number.isFinite(Date.parse(plan.date)) ||
      !string(plan.title) || !['strength', 'cardio'].includes(String(plan.type)) ||
      !finite(plan.duration_min) || !strings(plan.warmup) || !strings(plan.rules) ||
      !Array.isArray(plan.exercises) || !plan.exercises.length ||
      !Array.isArray(raw.blocks) || raw.blocks.length !== plan.exercises.length ||
      !finite(raw.started) || !(raw.finished === null || (finite(raw.finished) && raw.finished >= raw.started)) ||
      (raw.sharedAt !== undefined && !finite(raw.sharedAt)) ||
      !(raw.restUntil === null || finite(raw.restUntil)) || !string(raw.note)) return false;
  if (raw.band !== undefined) {
    const band = raw.band;
    if (!object(band) || !object(band.values) ||
        !Object.entries(band.values).every(([key, val]) => Object.hasOwn(bandMetrics, key) && string(val)) ||
        !Array.isArray(band.detected) || !band.detected.every(x => string(x) && Object.hasOwn(bandMetrics, x)) ||
        !(band.photo === null || (object(band.photo) && string(band.photo.id) && string(band.photo.data) &&
          /^data:image\/jpeg;base64,[\w+/]+=*$/i.test(band.photo.data)))) return false;
  }
  const blocks = raw.blocks;
  return plan.exercises.every((item, i) => {
    if (!object(item) || !string(item.exercise_id) || (item.cues !== undefined && !strings(item.cues))) return false;
    if (item.role !== undefined && item.role !== 'warmup' && item.role !== 'cooldown') return false;
    if (item.added !== undefined && (item.added !== true || item.role === undefined || 'sets' in item)) return false;
    if (item.alternative != null && (!object(item.alternative) || !string(item.alternative.exercise_id) ||
        !string(item.alternative.note))) return false;
    const block: unknown = blocks[i];
    if (!object(block) || !string(block.note) || typeof block.done !== 'boolean' ||
        !Array.isArray(block.detected) || !block.detected.every(x => string(x) && Object.hasOwn(metrics, x)) ||
        !object(block.cardio) || !Object.entries(block.cardio).every(([key, val]) => Object.hasOwn(metrics, key) && string(val)) ||
        !Array.isArray(block.sets) || !Array.isArray(block.photos)) return false;
    return block.photos.every(photo => object(photo) && string(photo.id) && string(photo.data) &&
      /^data:image\/jpeg;base64,[\w+/]+=*$/i.test(photo.data)) &&
      ('sets' in item
        ? finite(item.sets) && Number.isInteger(item.sets) && item.sets > 0 && block.sets.length === item.sets &&
          string(item.reps) && (item.target_weight === null || finite(item.target_weight)) && finite(item.rest_sec) &&
          block.sets.every(set => object(set) && string(set.weight) && string(set.reps) && typeof set.done === 'boolean')
        : block.sets.length === 0 && finite(item.duration_min) && string(item.target) &&
          Array.isArray(item.log_fields) && item.log_fields.every(x => string(x) && Object.hasOwn(metrics, x)));
  });
}

export async function importBackup(content: string): Promise<Session[]> {
  const data = JSON.parse(content);
  if (data?.version !== 1 || !Array.isArray(data.sessions) || !data.sessions.every(validSession) ||
      new Set(data.sessions.map((item: Session) => item.id)).size !== data.sessions.length) {
    throw new Error('Этот файл не похож на резервную копию приложения');
  }
  const decode = (data: string) =>
    new Blob([Uint8Array.from(atob(data.split(',')[1]), char => char.charCodeAt(0))], { type: 'image/jpeg' });
  return data.sessions.map((session: Omit<Session, 'blocks' | 'band'> & {
    band?: Omit<NonNullable<Session['band']>, 'photo'> & { photo: { id: string; data: string } | null };
    blocks: (Omit<Session['blocks'][number], 'photos'> & { photos: { id: string; data: string }[] })[];
  }) => ({
    ...session,
    ...(session.band ? { band: { ...session.band,
      photo: session.band.photo ? { id: session.band.photo.id, blob: decode(session.band.photo.data) } : null } } : {}),
    blocks: session.blocks.map(block => ({
      ...block,
      photos: block.photos.map(photo => ({
        id: photo.id,
        blob: new Blob([Uint8Array.from(atob(photo.data.split(',')[1]), char => char.charCodeAt(0))], { type: 'image/jpeg' }),
      })),
    })),
  }));
}
