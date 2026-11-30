import { html, muscles } from './presentation.js';
import type { Exercise } from './types.js';

const arm = 'M29 34Q20 35 18 45L10 72Q9 77 13 78Q17 78 19 74L31 53Z';
const leg = 'M30 75L45 77L43 99L40 125Q40 129 35 129H30Q27 128 29 124L29 103Z';
const middle = 'M26 37Q30 30 39 28V24H51V28Q60 30 64 37L59 62L61 76Q59 85 45 87Q31 85 29 76L31 62Z';

type Zone = [code: string, path: string, mirror?: boolean];
const front: Zone[] = [
  ['upper_chest','M31 37L44 35V40H30Z',true],
  ['chest','M30 42H44V53Q37 55 31 50Z',true],
  ['front_delts','M24 38L30 37L29 45L24 48L22 45Z',true],
  ['side_delts','M22 39L24 38L22 47L19 49L19 44Z',true],
  ['biceps','M19 51L26 48L23 57L17 61Z',true],
  ['forearms','M16 62L22 59L18 72Q15 76 12 74Z',true],
  ['abs','M33 54Q45 60 57 54L56 72L45 78L34 72Z'],
  ['quads','M32 79L44 83L41 101L31 100Z',true],
  ['calves','M31 104L40 105L38 122L31 123Z',true],
];
const back: Zone[] = [
  ['rear_delts','M23 39L30 37L28 48L21 49Z',true],
  ['side_delts','M22 39L24 38L22 47L19 49L19 44Z',true],
  ['mid_back','M31 37Q38 32 45 32Q52 32 59 37L54 44L45 55L36 44Z'],
  ['lats','M31 42L43 56L40 64L33 60Z',true],
  ['lower_back','M44 57H46L55 68L45 74L35 68Z'],
  ['triceps','M20 51L27 48L23 57L17 61Z',true],
  ['forearms','M16 62L22 59L18 72Q15 76 12 74Z',true],
  ['glutes','M32 71L44 75V84Q34 83 31 77Z',true],
  ['hamstrings','M32 83L44 86L41 101L31 100Z',true],
  ['calves','M31 104L40 105L38 122L31 123Z',true],
];

export function planMuscles(exercises: (Exercise | undefined)[]) {
  const levels: Record<string, number> = {};
  for (const ex of exercises) {
    for (const code of ex?.muscles_secondary ?? []) levels[code] = Math.max(.4, levels[code] ?? 0);
    for (const code of ex?.muscles_primary ?? []) levels[code] = 1;
  }
  return levels;
}

export function BodyMap(levels: Record<string, number>, size = '') {
  const labels = Object.keys(levels).filter(code => levels[code] > 0 && Object.hasOwn(muscles, code))
    .sort((a,b) => levels[b] - levels[a]).map(code => muscles[code]);
  const side = (zones: Zone[], x: number) => `<g transform="translate(${x} 0)">
    <g class="body-base"><circle cx="45" cy="15" r="10"/><path d="${middle}"/><path d="${arm}"/><path d="${arm}" transform="translate(90 0) scale(-1 1)"/><path d="${leg}"/><path d="${leg}" transform="translate(90 0) scale(-1 1)"/></g>
    ${zones.map(([code, path, mirror]) => {
      const opacity = Math.min(1, Math.max(0, levels[code] ?? 0));
      if (!opacity) return '';
      const region = `<path d="${path}"><title>${html(muscles[code])}</title></path>`;
      return `<g class="body-zone" opacity="${opacity}">${region}${mirror ? `<g transform="translate(90 0) scale(-1 1)">${region}</g>` : ''}</g>`;
    }).join('')}</g>`;
  return `<figure class="body-map ${size}">
    <svg viewBox="0 0 184 145" role="img" aria-label="Группы мышц спереди и сзади">${side(front, 0)}${side(back, 94)}
    <text x="45" y="142" text-anchor="middle">Спереди</text><text x="139" y="142" text-anchor="middle">Сзади</text></svg>
    ${labels.length ? `<figcaption>${html(labels.join(' · '))}</figcaption>` : ''}
  </figure>`;
}
