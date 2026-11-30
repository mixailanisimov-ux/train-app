import type { Metric } from './types.js';

const seconds = (time: string) => time.split(':').reduce((sum, unit) => sum * 60 + Number(unit), 0);
const time = (value: number) => `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
const decimal = (value?: string) => value?.replace(',', '.');
const clock = '(\\d{1,3}(?::[0-5]\\d){1,2})';
const number = '(\\d+(?:[.,]\\d+)?)';

export function parseMatrix(exerciseId: string, raw: string): Partial<Record<Metric, string>> {
  const text = raw.toLowerCase().replace(/\r/g, '').replace(/(\d)\s*:\s*(\d)/g, '$1:$2');
  const capture = (pattern: string, content = text) => content.match(new RegExp(pattern, 'iu'))?.[1];
  const put = (entries: Partial<Record<Metric, string | undefined>>) =>
    Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== undefined));
  if (exerciseId === 'rower') {
    const rows = text.split('\n').map(line => line.trim()).filter(Boolean);
    const distancePattern = '(\\d[\\d ]*)[ \t]*[mм](?![a-zа-я/])';
    const index = rows.findIndex(line => capture(distancePattern, line) !== undefined);
    const row = rows[index];
    const distance = row && capture(distancePattern, row)?.replace(/ /g, '');
    const duration = row && (capture(clock, row) ??
      (new RegExp('^' + clock + '$').test(rows[index + 1] ?? '') ? rows[index + 1] : undefined));
    const split = distance && Number(distance) > 0 && duration && seconds(duration) > 0
      ? time(Math.round(seconds(duration) * 500 / Number(distance))) : undefined;
    return put({
      distance_m: distance, duration_min: duration || undefined, pace_500m: split,
      watts: capture(number + '\\s*(?:w|вт)(?![a-zа-я])'),
      stroke_rate_spm: capture(number + '\\s*(?:spm|греб)'),
      kcal: capture(number + '\\s*(?:kcal|cal|ккал)'),
    });
  }
  if (exerciseId === 'treadmill') {
    const line = text.split('\n').find(value => new RegExp(`^${clock}\\s+${number}\\s+${number}\\s+${number}\\s+(\\d+)$`).test(value.trim()));
    const columns = line?.trim().match(new RegExp(`^${clock}\\s+${number}\\s+${number}\\s+${number}\\s+(\\d+)$`));
    return put({
      duration_min: capture(clock + '\\s*(?:мин|minutes)') ?? capture(clock) ?? columns?.[1],
      distance_km: decimal(capture(number + '\\s*(?:км|km)(?!\\s*/)') ?? columns?.[2]),
      avg_speed_kmh: decimal(capture(number + '\\s*(?:км|km)\\s*/\\s*(?:ч|h)') ?? columns?.[3]),
      avg_incline_pct: decimal(capture(number + '\\s*%') ?? columns?.[4]),
      kcal: capture(number + '\\s*(?:ккал|kcal|cal)') ?? columns?.[5],
    });
  }
  return {};
}

interface Worker {
  setParameters(parameters: { tessedit_pageseg_mode: string }): Promise<unknown>;
  recognize(image: Blob): Promise<{ data: { text: string } }>;
  terminate(): Promise<unknown>;
}
declare global {
  interface Window {
    Tesseract?: {
      createWorker(lang: string[], mode: number, paths: Record<string, string | boolean>): Promise<Worker>;
    };
  }
}
let loader: Promise<void> | undefined;
function loadOcr(root: string) {
  loader ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = root + 'tesseract.min.js';
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      loader = undefined;
      reject(new Error('Модуль распознавания недоступен'));
    };
    document.head.append(script);
  });
  return loader;
}

export async function recognizePhoto(blob: Blob, exerciseId: string) {
  const root = new URL('./ocr/', window.location.href).href;
  await loadOcr(root);
  if (!window.Tesseract) throw new Error('Модуль распознавания недоступен');
  const worker = await window.Tesseract.createWorker(['rus', 'eng'], 1, {
    workerPath: root + 'worker.min.js',
    corePath: root,
    langPath: root,
    workerBlobURL: false,
  });
  try {
    const first = parseMatrix(exerciseId, (await worker.recognize(blob)).data.text);
    if (Object.keys(first).length >= 5) return first;
    await worker.setParameters({ tessedit_pageseg_mode: '11' });
    const second = parseMatrix(exerciseId, (await worker.recognize(blob)).data.text);
    // Rower distance and time must come from one recognition pass to calculate the split.
    const stronger = exerciseId === 'rower' && (!first.pace_500m && second.pace_500m ||
      !first.pace_500m && !second.pace_500m && Object.keys(second).length > Object.keys(first).length);
    return exerciseId === 'rower' ? (stronger ? second : first) : { ...second, ...first };
  } finally {
    await worker.terminate();
  }
}

export async function compressPhoto(file: File): Promise<Blob> {
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Не удалось обработать фото');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      blob => blob ? resolve(blob) : reject(new Error('Не удалось сжать фото')), 'image/jpeg', 0.8,
    ));
  } finally {
    image.close();
  }
}
