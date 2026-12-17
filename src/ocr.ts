import type { BandMetric, Metric } from './types.js';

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

// Калории гребного тренажёра Matrix считаются из работы: на метр уходит тем больше, чем быстрее темп.
// По прошлым экранам: 2:22 → 0,0586 ккал/м, 2:07 → 0,0624. Если дистанция с этим не сходится
// больше чем на 8%, её цифры распознаны неверно (2386 → 2206): берём согласованную из другого прохода или оставляем пустой.
export function rowerKcalFits(distance: number, durationSec: number, kcal: number) {
  const pace = durationSec * 500 / distance;
  const perMeter = 0.0586 + (142 - pace) * 0.00025;
  return Math.abs(distance * perMeter - kcal) / kcal <= 0.08;
}
export function checkRowerDistance(result: Partial<Record<Metric, string>>, passes: Partial<Record<Metric, string>>[] = []) {
  const kcal = Number(result.kcal), duration = result.duration_min ? seconds(result.duration_min) : 0;
  // Темпа на экране не нашлось — считаем его из дистанции и времени.
  if (!result.pace_500m && duration && Number(result.distance_m) > 0) {
    const pace = duration * 500 / Number(result.distance_m);
    if (pace >= 70 && pace <= 240) result = { ...result, pace_500m: time(Math.round(pace)) };
  }
  if (!kcal || !duration || !result.distance_m) return result;
  if (rowerKcalFits(Number(result.distance_m), duration, kcal)) return result;
  const other = passes.map(pass => pass.distance_m).find(d => d && rowerKcalFits(Number(d), duration, kcal));
  const out = { ...result };
  delete out.distance_m; delete out.pace_500m;
  if (other) {
    out.distance_m = other;
    out.pace_500m = time(Math.round(duration * 500 / Number(other)));
  }
  return out;
}

export function parseMatrix(exerciseId: string, raw: string): Partial<Record<Metric, string>> {
  return plausible(parseRaw(exerciseId, raw));
}

function parseRaw(exerciseId: string, raw: string): Partial<Record<Metric, string>> {
  const text = raw.toLowerCase().replace(/\r/g, '').replace(/(\d)[ \t]*:[ \t]*(\d)/g, '$1:$2');
  const capture = (pattern: string, content = text) => content.match(new RegExp(pattern, 'iu'))?.[1];
  const put = (entries: Partial<Record<Metric, string | undefined>>) =>
    Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== undefined));
  if (exerciseId === 'rower') {
    const rows = text.split('\n').map(line => line.trim()).filter(Boolean);
    // «1181m» OCR иногда читает как «1181г» или «1181rn».
    const distancePattern = '(\\d[\\d ]*)[ \t]*(?:[mмг]|rn)(?![a-zа-я/])';
    let index = rows.findIndex(line => capture(distancePattern, line) !== undefined);
    // Буква «m» потерялась: «1202 05:09» — строка дистанции и времени узнаётся по форме.
    const bare = /^\W{0,3}(\d{3,5})\s+\d{1,2}:\d{2}\b/;
    if (index < 0) index = rows.findIndex(line => bare.test(line));
    const row = rows[index];
    const distance = row && (capture(distancePattern, row) ?? row.match(bare)?.[1])?.replace(/ /g, '');
    const duration = row && (capture(clock, row) ??
      (new RegExp('^' + clock + '$').test(rows[index + 1] ?? '') ? rows[index + 1] : undefined));
    // Гребля дольше трёх часов или темп вне 1:10–4:00 на 500 м — ошибка распознавания.
    const split = distance && Number(distance) > 0 && duration && seconds(duration) > 0 && seconds(duration) < 3 * 3600 &&
      seconds(duration) * 500 / Number(distance) >= 70 && seconds(duration) * 500 / Number(distance) <= 240
      ? time(Math.round(seconds(duration) * 500 / Number(distance))) : undefined;
    return put({
      distance_m: distance, duration_min: duration || undefined, pace_500m: split,
      watts: capture(number + '\\s*(?:w|вт)(?![a-zа-я])') ??
        capture('^(\\d{2,4})\\s+\\d{1,2}\\s*[$s5z]?\\s*p\\s*m', rows[index + 1] ?? ''),
      stroke_rate_spm: capture('(\\d{1,2})\\s*(?:[$s5z]?\\s*p\\s*m|греб)'),
      // «Б4 cal» — это 64 с испорченной первой цифрой: число, приклеенное к букве, не берём.
      kcal: capture('(?<![\\da-zа-я])' + number + '\\s*(?:kcal|cal|ккал|са[l!1i|]|ca[l!1i|])'),
    });
  }
  if (exerciseId === 'treadmill') {
    // Итоговый экран Matrix: в одной строке идут время, км, км/ч, % и ккал. OCR часто добавляет мусор в начало строки.
    // Новый экран («Результаты»): «5.03 Г 0.45 5.4 0.9 23» — точка вместо двоеточия и мусор после времени.
    const rowClock = '(\\d{1,3}[:.\\-][0-5]\\d(?::[0-5]\\d)?)';
    const row = new RegExp(`${rowClock}\\s+(?:[^\\d\\s]{1,2}\\s+)?${number}\\s+${number}(?:\\s+${number})?(?:\\s+(\\d{2,4}))?`);
    const columns = text.split('\n').map(line => line.match(row)).find(Boolean);
    return put({
      duration_min: columns?.[1]?.replace(/[.-]/, ':') ?? capture(clock + '\\s*(?:мин|minutes)') ?? capture(clock),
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
function voteMetrics(passes: Partial<Record<Metric, string>>[]) {
  const out: Partial<Record<Metric, string>> = {};
  for (const key of new Set(passes.flatMap(pass => Object.keys(pass) as Metric[]))) {
    const counts = new Map<string, number>();
    for (const pass of passes) if (pass[key]) counts.set(pass[key]!, (counts.get(pass[key]!) ?? 0) + 1);
    out[key] = [...counts.entries()].reduce((best, e) => e[1] > best[1] ? e : best)[0];
  }
  return out;
}

// Находит самый крупный светлый прямоугольник (ЖК-экран) и бинаризует его адаптивным порогом:
// пиксель чёрный, если темнее среднего по окну на 10 единиц. window — доля ширины экрана (1/window).
async function lcdText(blob: Blob, window: number): Promise<Blob | null> {
  const image = await createImageBitmap(blob);
  try {
    const step = 8;
    const sw = Math.ceil(image.width / step), sh = Math.ceil(image.height / step);
    const small = document.createElement('canvas');
    small.width = sw; small.height = sh;
    const sc = small.getContext('2d', { willReadFrequently: true });
    if (!sc) return null;
    sc.drawImage(image, 0, 0, sw, sh);
    const sp = sc.getImageData(0, 0, sw, sh).data;
    const bright = new Uint8Array(sw * sh);
    for (let i = 0; i < sw * sh; i++) bright[i] = 0.299 * sp[i * 4] + 0.587 * sp[i * 4 + 1] + 0.114 * sp[i * 4 + 2] > 140 ? 1 : 0;
    // Закрываем цифры внутри экрана: расширение на 3 клетки.
    const grown = new Uint8Array(sw * sh);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) if (bright[y * sw + x])
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const yy = y + dy, xx = x + dx;
        if (yy >= 0 && yy < sh && xx >= 0 && xx < sw) grown[yy * sw + xx] = 1;
      }
    const seen = new Int32Array(sw * sh).fill(-1);
    let best = { area: 0, x0: 0, y0: 0, x1: 0, y1: 0 };
    for (let start = 0; start < sw * sh; start++) {
      if (!grown[start] || seen[start] >= 0) continue;
      const stack = [start]; seen[start] = start;
      let area = 0, x0 = sw, y0 = sh, x1 = 0, y1 = 0;
      while (stack.length) {
        const i = stack.pop()!; const x = i % sw, y = (i - x) / sw;
        area++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        for (const j of [i - 1, i + 1, i - sw, i + sw]) {
          if (j < 0 || j >= sw * sh || seen[j] >= 0 || !grown[j]) continue;
          if ((j === i - 1 && x === 0) || (j === i + 1 && x === sw - 1)) continue;
          seen[j] = start; stack.push(j);
        }
      }
      if (area > best.area) best = { area, x0, y0, x1, y1 };
    }
    if (best.area < sw * sh * 0.05) return null;
    const cx = best.x0 * step, cy = best.y0 * step;
    const cw = Math.min(image.width - cx, (best.x1 - best.x0 + 1) * step), ch = Math.min(image.height - cy, (best.y1 - best.y0 + 1) * step);
    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(image, cx, cy, cw, ch, 0, 0, cw, ch);
    const frame = context.getImageData(0, 0, cw, ch);
    const px = frame.data;
    const gray = new Float64Array(cw * ch);
    for (let i = 0; i < cw * ch; i++) gray[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    // Интегральное изображение для среднего по окну.
    const sum = new Float64Array((cw + 1) * (ch + 1));
    for (let y = 0; y < ch; y++) {
      let row = 0;
      for (let x = 0; x < cw; x++) { row += gray[y * cw + x]; sum[(y + 1) * (cw + 1) + x + 1] = sum[y * (cw + 1) + x + 1] + row; }
    }
    const r = Math.max(5, Math.round(cw / window / 2));
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const xa = Math.max(0, x - r), xb = Math.min(cw, x + r + 1), ya = Math.max(0, y - r), yb = Math.min(ch, y + r + 1);
      const mean = (sum[yb * (cw + 1) + xb] - sum[ya * (cw + 1) + xb] - sum[yb * (cw + 1) + xa] + sum[ya * (cw + 1) + xa]) / ((xb - xa) * (yb - ya));
      const v = gray[y * cw + x] < mean - 10 ? 0 : 255;
      const i = (y * cw + x) * 4; px[i] = px[i + 1] = px[i + 2] = v;
    }
    context.putImageData(frame, 0, 0);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('canvas')), 'image/png'));
  } finally {
    image.close();
  }
}

// Чёрный текст на белом из пикселей ярче порога: подписи и отражения тусклее цифр и пропадают.
async function brightText(blob: Blob, threshold = 185, zoom = 2): Promise<Blob> {
  const image = await createImageBitmap(blob);
  try {
    const scale = Math.min(zoom, 3200 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return blob;
    context.imageSmoothingEnabled = false;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const frame = context.getImageData(0, 0, canvas.width, canvas.height);
    const px = frame.data;
    for (let i = 0; i < px.length; i += 4) {
      const v = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2] > threshold ? 0 : 255;
      px[i] = px[i + 1] = px[i + 2] = v;
    }
    context.putImageData(frame, 0, 0);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('canvas')), 'image/png'));
  } finally {
    image.close();
  }
}

async function enhance(blob: Blob, region: [number, number] = [0, 1], zoom = 2,
  columns: [number, number] = [0, 1], border = 0): Promise<Blob> {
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
      const v = Math.max(0, Math.min(255, (gray[i] - low) * 255 / range));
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
    { band: [.668, .751], watts: [.09, .258], rate: [.626, .739], unitEnd: .93 },
    { band: [.596, .641], watts: [.296, .358], rate: [.474, .523], unitEnd: .598 },
  ];
  const readCell = async (band: [number, number], columns: [number, number], zoom: number) =>
    (await worker.recognize(await enhance(blob, band, zoom, columns, 14))).data;
  for (const { band, watts, rate, unitEnd } of layouts) {
    await worker.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789' });
    const power = (await readCell(band, watts, 5)).text.trim();
    if (!/^\d{2,3}$/.test(power) || !plausible({ watts: power }).watts) continue;

    // Обрезаем единицу измерения вплотную: на этом ЖК-экране она почти касается второй цифры.
    const digits = await readCell(band, rate, 4);
    const value = digits.text.trim();
    if (digits.confidence >= 50 && /^\d{2}$/.test(value) && plausible({ stroke_rate_spm: value }).stroke_rate_spm) {
      return { watts: power, stroke_rate_spm: value };
    }

    await worker.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789spmSPM' });
    const withUnit = await readCell(band, [rate[0], unitEnd], 4);
    const cadence = withUnit.text.trim().match(/^(\d{2})\s*spm$/i)?.[1];
    if (withUnit.confidence >= 40 && cadence && plausible({ stroke_rate_spm: cadence }).stroke_rate_spm) {
      return { watts: power, stroke_rate_spm: cadence };
    }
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
      // Экран «Результаты»: белые цифры на тёмном стекле с отражениями. Оставляем только самый яркий текст.
      const bright = parseMatrix(exerciseId, (await worker.recognize(await brightText(blob))).data.text);
      if (Object.keys(bright).length >= 4) return bright;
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
    if (exerciseId === 'rower' && !passes.some(pass => pass.pace_500m)) {
      // Маленький ЖК-экран с бликом по краям: вырезаем светлый экран и бинаризуем его по местной яркости.
      await worker.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' });
      const lcd: Partial<Record<Metric, string>>[] = [];
      for (const window of [11, 22, 7]) {
        const image = await lcdText(blob, window);
        if (!image) break;
        lcd.push(parseMatrix(exerciseId, (await worker.recognize(image)).data.text));
      }
      const voted = voteMetrics(lcd);
      if (voted.distance_m && voted.duration_min) {
        const pace = seconds(voted.duration_min) * 500 / Number(voted.distance_m);
        if (pace >= 70 && pace <= 240) voted.pace_500m = time(Math.round(pace)); else delete voted.pace_500m;
      }
      passes.unshift(voted);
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
    if (exerciseId === 'rower') return checkRowerDistance(merged, passes);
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

// ---------- Mi Fitness: итоговый экран тренировки ----------

const bandLimits: Partial<Record<BandMetric, [number, number]>> = {
  kcal_active: [1, 5000], kcal_total: [1, 6000], hr_avg: [40, 230], hr_max: [40, 240],
  te_aerobic: [0, 5], te_anaerobic: [0, 5], load: [0, 600], recovery_h: [0, 120],
};
const hms = '(\\d{1,2}:\\d{2}:\\d{2})';

export function parseMiFitness(raw: string): Partial<Record<BandMetric, string>> {
  const text = raw.replace(/\r/g, '').replace(/(\d)[ \t]*:[ \t]*(\d)/g, '$1:$2');
  const lower = text.toLowerCase();
  const out: Partial<Record<BandMetric, string>> = {};
  // «01:21:04 939 ккал 140 BPM» — время, всего ккал и средний пульс в одной строке.
  const head = lower.match(new RegExp(hms + '\\s+(\\d{2,4})\\s*к\\S*\\s+(\\d{2,3})'));
  if (head) {
    out.duration = head[1];
    out.kcal_total = head[2];
    out.hr_avg = head[3];
    // Активные калории — крупное число перед этой строкой («810 ккал», OCR иногда пишет «81 0»).
    const before = lower.slice(0, head.index);
    // «ккал» после крупного числа OCR иногда пишет латиницей («KKan»), а между ними
    // попадает мусор от значка рядом: «1012 :», «843 ы», «843 ь».
    const active = [...before.matchAll(/(\d[\d ]{0,4}\d|\d{2,4})[ \t]*[^\d\sкk]{0,2}\s*[кk]/g)].at(-1);
    // Бывает, что «ккал» не распознаётся вовсе («729 „.. ®»): берём число в начале строки сразу после «Mi Fitness».
    const fallback = before.match(/mi\s*fitness\s*\n\s*(\d{2,4})(?!\d)/);
    if (active) out.kcal_active = active[1].replace(/ /g, '');
    else if (fallback) out.kcal_active = fallback[1];
  } else {
    const time = lower.match(new RegExp(hms));
    if (time) out.duration = time[1];
  }
  // «Пульс, BPM» → «140 178»: средний и максимальный.
  const pulse = lower.match(/пульс,?\s*[bв][pр][mм]\s*\n+\s*(\d{2,3})\s+(\d{2,3})/);
  if (pulse) { out.hr_avg ??= pulse[1]; out.hr_max = pulse[2]; }
  // «Тренировочный эффект» → «4.8 1.6».
  const effect = lower.match(/эффект[^\n]*\n(?:[^\n]*\n)??\s*(\d[.,]\d)\s+(\d[.,]\d)/);
  if (effect) { out.te_aerobic = effect[1].replace(',', '.'); out.te_anaerobic = effect[2].replace(',', '.'); }
  // Строка над «Тренировочная нагрузка … Восстановление»: «136 TL 62 ч».
  // «131 TL» бывает разорвано пробелом («1 31 tl»), а «ч» читается как «y».
  const load = lower.match(/(\d(?: ?\d){0,2})\s*(?:tl|т\S?)?[+.,]*\s+(\d{1,3})\s*(?:ч|y|у|\.)?\s*\n[^\n]*нагрузк/);
  if (load) { out.load = load[1].replace(/ /g, ''); out.recovery_h = load[2]; }
  for (const [key, range] of Object.entries(bandLimits) as [BandMetric, [number, number]][]) {
    const value = out[key];
    if (value === undefined) continue;
    const n = Number(value);
    if (!Number.isFinite(n) || n < range[0] || n > range[1]) delete out[key];
  }
  if (out.hr_avg && out.hr_max && Number(out.hr_max) < Number(out.hr_avg)) delete out.hr_max;
  // «1183ккал» иногда теряет последнюю цифру: всего калорий не может быть меньше активных.
  if (out.kcal_total && out.kcal_active && Number(out.kcal_total) < Number(out.kcal_active)) delete out.kcal_total;
  return out;
}

const seconds3 = (value: string) => value.split(':').reduce((sum, unit) => sum * 60 + Number(unit), 0);
// Время в пульсовых зонах — пять значений чч:мм:сс у правого края. Ось графика (тоже время) отсекаем по сумме.
export function parseZones(raw: string, duration?: string): Partial<Record<BandMetric, string>> {
  const total = duration ? seconds3(duration) : Infinity;
  // «00:2 7:34» — пробел внутри времени.
  const text = raw.replace(/(\d{2}:\d) (\d:\d{2})/g, '$1$2').replace(/(\d{2}:\d{2}:\d) (\d)(?!\d)/g, '$1$2');
  const times = [...text.matchAll(/(\d{2})\D?(\d{2})\D(\d{2})/g)]
    .map(m => `${m[1]}:${m[2]}:${m[3]}`)
    .filter(t => { const s = seconds3(t); return Number(t.slice(3, 5)) < 60 && Number(t.slice(6)) < 60 && s < total; });
  if (times.length < 5) return {};
  const zones = times.slice(-5);
  const sum = zones.reduce((acc, t) => acc + seconds3(t), 0);
  if (Number.isFinite(total) && Math.abs(sum - total) > total * 0.1) return {};
  const keys: BandMetric[] = ['zone_light', 'zone_fatburn', 'zone_aerobic', 'zone_anaerobic', 'zone_vo2max'];
  return Object.fromEntries(keys.map((key, i) => [key, zones[i]]));
}

const MI_WIDTHS = [1800, 1450, 1300];
export function pulseCandidates(raw: string): string[] {
  const lower = raw.toLowerCase();
  const out: string[] = [];
  const head = lower.match(new RegExp(hms + '\\s+(\\d{2,4})\\s*к\\S*\\s+(\\d{2,3})'));
  if (head) out.push(head[3]);
  const pulse = lower.match(/пульс,?\s*[bв][pр][mм]\s*\n+\s*(\d{2,3})\s+(\d{2,3})/);
  if (pulse) out.push(pulse[1]);
  return out.filter(v => Number(v) >= 40 && Number(v) <= 230);
}
// Tesseract в этом шрифте читает 3 как 5, обратная ошибка не встречалась (138 → 158, 1183 → 1185).
// Если среди прочтений есть пара, отличающаяся только 5 ↔ 3, верим варианту с тройкой.
export function preferThrees(values: string[]) {
  const set = new Set(values);
  const misread = (v: string) => [...v].some((ch, i) => ch === '5' && set.has(v.slice(0, i) + '3' + v.slice(i + 1)));
  const kept = values.filter(v => !misread(v));
  return kept.length ? kept : values;
}
function majority(values: string[]) {
  values = preferThrees(values);
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].reduce<[string, number] | null>((best, e) => !best || e[1] > best[1] ? e : best, null)?.[0];
}
// Для каждого поля — самое частое значение среди проходов; при равенстве — из более раннего прохода.
export function votePasses(passes: Partial<Record<BandMetric, string>>[]): Partial<Record<BandMetric, string>> {
  const out: Partial<Record<BandMetric, string>> = {};
  const keys = new Set(passes.flatMap(pass => Object.keys(pass) as BandMetric[]));
  for (const key of keys) {
    const counts = new Map<string, number>();
    for (const pass of passes) if (pass[key] !== undefined) counts.set(pass[key]!, (counts.get(pass[key]!) ?? 0) + 1);
    out[key] = [...counts.entries()].reduce((best, entry) => entry[1] > best[1] ? entry : best)[0];
  }
  if (out.kcal_total && out.kcal_active && Number(out.kcal_total) < Number(out.kcal_active)) delete out.kcal_total;
  if (out.hr_avg && out.hr_max && Number(out.hr_max) < Number(out.hr_avg)) delete out.hr_max;
  return out;
}

// Бинаризация под тёмную или светлую тему: текст — чёрный, фон — белый.
async function binarize(blob: Blob, crop: { x: number } | null, maxScale: number, mode: 'main' | 'dim', width = 1800): Promise<Blob> {
  const image = await createImageBitmap(blob);
  try {
    const sx = crop ? Math.round(image.width * crop.x) : 0;
    const sw = image.width - sx;
    // Крупные цифры при сильном увеличении расплываются: «131» читается как «151».
    // Для основного прохода держим ширину около 1100 px, мелкий правый столбец увеличиваем сильнее.
    const scale = Math.min(maxScale, width / sw, 16000 / image.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(sw * scale);
    canvas.height = Math.round(image.height * scale);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return blob;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, sx, 0, sw, image.height, 0, 0, canvas.width, canvas.height);
    const frame = context.getImageData(0, 0, canvas.width, canvas.height);
    const px = frame.data;
    const levels = new Uint8Array(px.length / 4);
    const histogram = new Array<number>(256).fill(0);
    for (let i = 0; i < levels.length; i++) {
      levels[i] = Math.max(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
      histogram[levels[i]] += 1;
    }
    let median = 0;
    for (let v = 0, acc = 0; v < 256; v++) { acc += histogram[v]; if (acc >= levels.length / 2) { median = v; break; } }
    const dark = median < 128;
    const threshold = dark ? (mode === 'main' ? 90 : median + 18) : (mode === 'main' ? 165 : median - 18);
    for (let i = 0; i < levels.length; i++) {
      const ink = dark ? levels[i] > threshold : levels[i] < threshold;
      px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = ink ? 0 : 255;
    }
    context.putImageData(frame, 0, 0);
    return await new Promise<Blob>(resolve => canvas.toBlob(result => resolve(result ?? blob), 'image/png'));
  } finally {
    image.close();
  }
}

export async function recognizeMiFitness(blob: Blob) {
  const root = new URL('./ocr/', window.location.href).href;
  await loadOcr(root);
  if (!window.Tesseract) throw new Error('Модуль распознавания недоступен');
  const worker = await window.Tesseract.createWorker(['rus', 'eng'], 1, {
    workerPath: root + 'worker.min.js', corePath: root, langPath: root, workerBlobURL: false,
  });
  try {
    // Цифры этого шрифта Tesseract путает (3 ↔ 5), и ошибка зависит от масштаба.
    // Читаем экран в трёх масштабах и берём для каждого поля значение, которое встретилось чаще.
    const passes: Partial<Record<BandMetric, string>>[] = [];
    const pulses: string[] = [];
    for (const width of (window as unknown as { __miWidths?: number[] }).__miWidths ?? MI_WIDTHS) {
      const text = (await worker.recognize(await binarize(blob, null, 3, 'main', width))).data.text;
      passes.push(parseMiFitness(text));
      pulses.push(...pulseCandidates(text));
    }
    const main = votePasses(passes);
    // Средний пульс есть и в шапке, и в блоке «Пульс»; 3 и 5 путаются то там, то там.
    // Голосуем по всем шести прочтениям.
    const hr = majority(pulses);
    if (hr) main.hr_avg = hr;
    await worker.setParameters({ tessedit_pageseg_mode: '11' });
    const zones = parseZones((await worker.recognize(await binarize(blob, { x: 0.785 }, 5, 'dim'))).data.text, main.duration);
    return { ...main, ...zones };
  } finally {
    await worker.terminate();
  }
}
