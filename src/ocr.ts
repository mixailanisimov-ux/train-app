import type { Metric } from './types.js';

const seconds = (time: string) => time.split(':').reduce((sum, unit) => sum * 60 + Number(unit), 0);
const time = (value: number) => `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
const decimal = (value?: string) => value?.replace(',', '.');
const clock = '(\\d{1,3}(?::[0-5]\\d){1,2})';
const number = '(\\d+(?:[.,]\\d+)?)';

// Отбрасываем явно ошибочные распознавания: лучше пустое поле, чем неправильное число.
const limits: Partial<Record<Metric, [number, number]>> = {
  stroke_rate_spm: [12, 45], watts: [20, 800], avg_watts: [20, 800], kcal: [1, 3000],
  distance_km: [0.05, 60], distance_m: [50, 30000], avg_speed_kmh: [2, 25], avg_incline_pct: [0, 20],
};
function plausible(result: Partial<Record<Metric, string>>) {
  for (const [key, range] of Object.entries(limits) as [Metric, [number, number]][]) {
    const value = result[key];
    if (value === undefined) continue;
    const n = Number(value.replace(',', '.'));
    if (!Number.isFinite(n) || n < range[0] || n > range[1]) delete result[key];
  }
  return result;
}

export function parseMatrix(exerciseId: string, raw: string): Partial<Record<Metric, string>> {
  return plausible(parseRaw(exerciseId, raw));
}

function parseRaw(exerciseId: string, raw: string): Partial<Record<Metric, string>> {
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
      watts: capture(number + '\\s*(?:w|вт)(?![a-zа-я])') ??
        capture('^(\\d{2,4})\\s+\\d{1,2}\\s*[$s5z]?\\s*p\\s*m', rows[index + 1] ?? ''),
      stroke_rate_spm: capture('(\\d{1,2})\\s*(?:[$s5z]?\\s*p\\s*m|греб)'),
      kcal: capture(number + '\\s*(?:kcal|cal|ккал|са[l!1i|]|ca[l!1i|])'),
    });
  }
  if (exerciseId === 'treadmill') {
    // Итоговый экран Matrix: в одной строке идут время, км, км/ч, % и ккал. OCR часто добавляет мусор в начало строки.
    const row = new RegExp(`${clock}\\s+${number}\\s+${number}(?:\\s+${number})?(?:\\s+(\\d{2,4}))?`);
    const columns = text.split('\n').map(line => line.match(row)).find(Boolean);
    return put({
      duration_min: columns?.[1] ?? capture(clock + '\\s*(?:мин|minutes)') ?? capture(clock),
      distance_km: decimal(columns?.[2] ?? capture(number + '\\s*(?:км|km)(?!\\s*/)')),
      avg_speed_kmh: decimal(columns?.[3] ?? capture(number + '\\s*(?:км|km)\\s*/\\s*(?:ч|h)')),
      avg_incline_pct: decimal(columns?.[4] ?? capture(number + '\\s*%')),
      kcal: columns?.[5] ?? capture(number + '\\s*(?:ккал|kcal|cal)'),
    });
  }
  return {};
}

interface Worker {
  setParameters(parameters: { tessedit_pageseg_mode: string; tessedit_char_whitelist?: string }): Promise<unknown>;
  recognize(image: Blob): Promise<{ data: { text: string; confidence: number } }>;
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

// Экраны тренажёров снимают с бликами: увеличиваем фото и растягиваем контраст, так Tesseract читает цифры заметно надёжнее.
async function enhance(blob: Blob, region: [number, number] = [0, 1], zoom = 2,
  columns: [number, number] = [0, 1], border = 0, binary = false): Promise<Blob> {
  const image = await createImageBitmap(blob);
  try {
    const top = Math.round(image.height * region[0]);
    const height = Math.max(1, Math.round(image.height * region[1]) - top);
    const left = Math.round(image.width * columns[0]);
    const width = Math.max(1, Math.round(image.width * columns[1]) - left);
    const scale = Math.min(zoom, 2600 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale) + border * 2;
    canvas.height = Math.round(height * scale) + border * 2;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return blob;
    const drawWidth = canvas.width - border * 2, drawHeight = canvas.height - border * 2;
    if (border) {
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(image, left, top, width, height, border, border, drawWidth, drawHeight);
    const frame = context.getImageData(border, border, drawWidth, drawHeight);
    const px = frame.data;
    const gray = new Uint8ClampedArray(px.length / 4);
    const histogram = new Array<number>(256).fill(0);
    for (let i = 0; i < gray.length; i++) {
      gray[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
      histogram[gray[i]] += 1;
    }
    let low = 0, high = 255, sum = 0;
    for (let v = 0; v < 256; v++) {
      sum += histogram[v];
      if (sum < gray.length * 0.02) low = v;
      if (sum < gray.length * 0.98) high = v;
    }
    const range = Math.max(1, high - low);
    for (let i = 0; i < gray.length; i++) {
      const stretched = Math.max(0, Math.min(255, (gray[i] - low) * 255 / range));
      const v = binary ? (stretched > 135 ? 255 : 0) : stretched;
      px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v;
    }
    context.putImageData(frame, border, border);
    return await new Promise<Blob>(resolve => canvas.toBlob(result => resolve(result ?? blob), 'image/png'));
  } finally {
    image.close();
  }
}

// На Matrix у мощности и частоты отдельные ячейки в одной строке.
async function rowerMetrics(worker: Worker, blob: Blob) {
  const layouts: { band: [number, number]; watts: [number, number]; rate: [number, number]; unitEnd: number }[] = [
    { band: [.668, .751], watts: [.09, .258], rate: [.634, .749], unitEnd: .93 },
    { band: [.596, .641], watts: [.296, .358], rate: [.482, .533], unitEnd: .598 },
  ];
  const readCell = async (band: [number, number], columns: [number, number], zoom: number, binary = false) =>
    (await worker.recognize(await enhance(blob, band, zoom, columns, 14, binary))).data;
  for (const { band, watts, rate, unitEnd } of layouts) {
    await worker.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789' });
    const power = (await readCell(band, watts, 5)).text.trim();
    if (!/^\d{2,3}$/.test(power) || !plausible({ watts: power }).watts) continue;

    const candidates: { value: string; confidence: number }[] = [];
    const add = (value: string | undefined, confidence: number) => {
      if (value && plausible({ stroke_rate_spm: value }).stroke_rate_spm) candidates.push({ value, confidence });
    };
    const unitColumns: [number, number] = [rate[0] - .015, unitEnd];
    for (const mode of ['7', '8']) {
      await worker.setParameters({ tessedit_pageseg_mode: mode, tessedit_char_whitelist: '0123456789spmSPM' });
      const readout = await readCell(band, unitColumns, 4, mode === '8');
      add(readout.text.trim().match(/^(\d{2})\s*spm$/i)?.[1], readout.confidence + 12);
    }
    await worker.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789' });
    for (const [columns, zoom, binary] of [
      [rate, 5, false], [rate, 4, true], [[rate[0] - .008, rate[1] - .01], 4, false],
      [[rate[0] - .008, rate[1] + .015], 4, true],
    ] as [[number, number], number, boolean][]) {
      const readout = await readCell(band, columns, zoom, binary);
      add(readout.text.trim().match(/^\d{2}$/)?.[0], readout.confidence);
    }
    const best = candidates.sort((a, b) => b.confidence - a.confidence)[0];
    if (best) return { watts: power, stroke_rate_spm: best.value };
  }
  return {};
}

const expected: Record<string, number> = { treadmill: 5, rower: 6 };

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
    if (exerciseId === 'treadmill') {
      // На итоговом экране цифры идут одной строкой. Отдельный проход без подписей
      // помогает не смешать соседние столбцы и не принять отражение за цифру.
      await worker.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789:., ' });
      const bands: [number, number][] = [[.548,.634], [.493,.565]];
      for (const band of bands) {
        const readout = await enhance(blob, band, 3);
        const result = parseMatrix(exerciseId, (await worker.recognize(readout)).data.text);
        if (Object.keys(result).length === 5) return result;
      }
      await worker.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' });
    }
    const want = expected[exerciseId] ?? 5;
    const passes: Partial<Record<Metric, string>>[] = [];
    const run = async (image: Blob) => {
      const result = parseMatrix(exerciseId, (await worker.recognize(image)).data.text);
      passes.push(result);
      return Object.keys(result).length >= want;
    };
    const enhanced = await enhance(blob);
    if (!(await run(enhanced)) && !(await run(blob))) {
      await worker.setParameters({ tessedit_pageseg_mode: '11' });
      await run(enhanced);
    }
    if (exerciseId === 'rower' &&
        (!passes.some(pass => pass.watts) || !passes.some(pass => pass.stroke_rate_spm))) {
      const lower = await enhance(blob, [.49, 1], 4);
      await worker.setParameters({ tessedit_pageseg_mode: '6' });
      await run(lower);
      if (!passes.some(pass => pass.watts) || !passes.some(pass => pass.stroke_rate_spm)) {
        await worker.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '0123456789:,.mwspcalWMSPCAL ' });
        await run(lower);
      }
    }
    const base = exerciseId === 'rower' ? passes.find(pass => pass.pace_500m) ?? passes[0] : passes[0];
    const merged = { ...base };
    for (const pass of passes) {
      for (const [key, value] of Object.entries(pass) as [Metric, string][]) {
        if (exerciseId === 'rower' && ['distance_m', 'duration_min', 'pace_500m'].includes(key)) continue;
        merged[key] ??= value;
      }
    }
    if (exerciseId === 'rower' && base.pace_500m) Object.assign(merged, await rowerMetrics(worker, blob));
    return merged;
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
