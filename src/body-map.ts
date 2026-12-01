import { html, muscles } from './presentation.js';
import type { Exercise } from './types.js';

// Схема тела в стиле фитнес-приложений: силуэт и отдельные мышцы с зазорами.
// Каждая фигура рисуется в своей системе 0..120 × 0..256; правая половина
// описана путями, левая получается зеркалом относительно x = 60.

const silhouette = [
  // голова и шея
  'M60 4C68 4 72 10 72 18C72 26 67 32 60 32C53 32 48 26 48 18C48 10 52 4 60 4Z',
  'M53 29H67L69 39H51Z',
  // туловище и нога (правая половина)
  'M60 37C68 37 76 40 84 42C89 44 90 50 88 58C86 68 83 82 82 96C82 106 83 114 85 122C88 140 89 158 86 174C85 183 83 190 81 197C83 213 82 229 79 242C78 249 74 252 70 250C67 246 66 237 66 226C65 214 65 204 66 196C64 186 62 172 61 160L60 158Z',
  // рука
  'M86 43C93 44 98 50 98 58C99 66 98 74 97 80C99 88 99 96 98 101C101 110 102 122 100 133C99 139 98 143 96 147C94 149 90 149 89 147C88 139 88 128 89 118C89 109 89 102 90 98C86 90 84 80 84 70Z',
];

type Shape = [code: string, path: string];
const front: Shape[] = [
  ['upper_chest', 'M62 45C68 43 76 44 82 48L81 54C75 52 68 52 62 53Z'],
  ['chest', 'M62 56C68 55 75 55 81 57C81 64 77 70 70 72C66 72 63 71 62 69Z'],
  ['front_delts', 'M83 48C86 46 89 47 90 50C91 56 89 62 86 66C85 61 84 56 82 52Z'],
  ['side_delts', 'M87 44C93 46 96 51 96 58C96 62 94 66 92 68C92 61 91 55 89 49Z'],
  ['biceps', 'M85 70C90 68 94 71 95 77C96 85 94 92 91 97C87 93 84 85 84 77Z'],
  ['forearms', 'M91 102C95 101 99 105 99 111C100 121 98 131 96 139C93 140 91 139 90 137C89 127 89 114 91 102Z'],
  ['abs', 'M62.5 75H69Q71 75 71 77V84Q71 86 69 86H62.5Z'],
  ['abs', 'M62.5 88H69Q71 88 71 90V97Q71 99 69 99H62.5Z'],
  ['abs', 'M62.5 101H69Q71 101 71 103V108Q70 114 63 117H62.5Z'],
  ['abs', 'M74 76C78 78 80 84 80 92C80 100 77 106 73 110C74 100 74 88 74 76Z'],
  ['quads', 'M64 128C70 124 78 124 83 128C86 140 86 158 83 172C80 180 75 184 70 184C66 176 63 160 63 145Z'],
  ['calves', 'M68 197C72 195 77 196 79 199C80 211 79 225 76 238C73 240 70 239 68 237C67 224 67 210 68 197Z'],
];
const back: Shape[] = [
  ['mid_back', 'M61 34C67 36 73 40 81 44C76 48 70 53 66 60C64 66 62 72 61 76Z'],
  ['rear_delts', 'M82 46C87 45 92 48 94 53C95 58 93 62 91 64C88 58 84 53 80 50Z'],
  ['side_delts', 'M87 44C93 46 96 51 96 58C96 62 94 66 92 68C92 61 91 55 89 49Z'],
  ['lats', 'M66 63C72 55 79 53 84 57C84 67 82 79 78 89C74 96 68 100 64 102C63 90 64 74 66 63Z'],
  ['lower_back', 'M61 80C64 85 66 93 66 104C66 110 64 116 61 118Z'],
  ['triceps', 'M85 67C90 65 94 67 95 73C96 81 95 89 92 96C88 92 85 84 84 76Z'],
  ['forearms', 'M91 102C95 101 99 105 99 111C100 121 98 131 96 139C93 140 91 139 90 137C89 127 89 114 91 102Z'],
  ['glutes', 'M61 122C68 118 78 118 83 124C86 132 85 142 80 147C74 150 66 150 61 146Z'],
  ['hamstrings', 'M63 152C70 150 78 150 83 153C85 164 84 176 81 186C77 190 72 190 68 188C65 178 63 164 63 152Z'],
  ['calves', 'M67 197C72 193 78 195 80 201C82 211 80 223 77 233C74 237 70 237 68 235C66 225 65 211 67 197Z'],
];

export function planMuscles(exercises: (Exercise | undefined)[]) {
  const levels: Record<string, number> = {};
  for (const ex of exercises) {
    for (const code of ex?.muscles_secondary ?? []) levels[code] = Math.max(.4, levels[code] ?? 0);
    for (const code of ex?.muscles_primary ?? []) levels[code] = 1;
  }
  return levels;
}

const mirror = (d: string) => `<path d="${d}" transform="translate(120 0) scale(-1 1)"/>`;

function figure(shapes: Shape[], levels: Record<string, number>, x: number, group?: (code: string) => string | undefined) {
  const base = silhouette.map(d => `<path d="${d}"/>${mirror(d)}`).join('');
  const parts = shapes.map(([code, d]) => {
    const level = Math.min(1, Math.max(0, levels[code] ?? 0));
    const cls = level >= 1 ? 'on' : level > 0 ? 'half' : '';
    const title = `<title>${html(muscles[code] ?? code)}</title>`;
    const filter = group?.(code);
    return `<g class="muscle ${cls}"${filter ? ` data-action="catalogue-muscle" data-id="${html(filter)}"` : ''}><path d="${d}">${title}</path><g transform="translate(120 0) scale(-1 1)"><path d="${d}">${title}</path></g></g>`;
  }).join('');
  return `<g transform="translate(${x} 0)"><g class="body-base">${base}</g>${parts}</g>`;
}

export function BodyMap(levels: Record<string, number>, size = '', group?: (code: string) => string | undefined) {
  const labels = Object.keys(levels).filter(code => levels[code] > 0 && Object.hasOwn(muscles, code))
    .sort((a, b) => levels[b] - levels[a]).map(code => muscles[code]);
  return `<figure class="body-map ${size}">
    <svg viewBox="0 0 250 270" role="img" aria-label="${group ? 'Выбор группы мышц спереди и сзади' : 'Группы мышц спереди и сзади'}">
    ${figure(front, levels, 0, group)}${figure(back, levels, 130, group)}
    <text x="60" y="267" text-anchor="middle">Спереди</text><text x="190" y="267" text-anchor="middle">Сзади</text></svg>
    ${!group && labels.length ? `<figcaption>${html(labels.join(' · '))}</figcaption>` : ''}
  </figure>`;
}
