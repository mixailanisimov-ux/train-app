import { BodyMap, planMuscles } from './body-map.js';
import { setBars } from './history.js';
import { icon } from './icons.js';
import { bestSet } from './insights.js';
import { exerciseMedia, figure, formattedDate, html, list, muscles } from './presentation.js';
import { chart, dateLabel, digits } from './progress.js';
import { clockLabel, completed, dayKey, exerciseHistory, measured, numberFrom, timeSeconds } from './statistics.js';
import type { Exercise, Metric, Plan, Session } from './types.js';

const groups = [
  ['chest', 'Грудь', ['chest', 'upper_chest']],
  ['back', 'Спина', ['lats', 'mid_back', 'lower_back']],
  ['shoulders', 'Плечи', ['front_delts', 'side_delts', 'rear_delts']],
  ['arms', 'Руки', ['biceps', 'triceps', 'forearms']],
  ['legs', 'Ноги', ['quads', 'hamstrings', 'glutes', 'calves']],
  ['core', 'Пресс', ['abs']],
] as const;
const sections = [...groups.map(([id, label]) => ({ id, label })), { id: 'cardio', label: 'Кардио' }];
type Kind = 'strength' | 'cardio';
export const catalogueState = { query: '', muscle: '', kind: '' as '' | Kind };

const groupByMuscle = new Map<string, string>(groups.flatMap(([group, , codes]) => codes.map(code => [code, group])));
const cardioEquipment = /беговая|дорожка|гребн|лыжн|эллип|вело|air bike/i;
const normalized = (query: string) => query.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
const kindOf = (exercise: Exercise) => exercise.kind ?? (cardioEquipment.test(exercise.equipment) ? 'cardio' : 'strength');
const exerciseGroup = (exercise: Exercise) => kindOf(exercise) === 'cardio' ? 'cardio' : groupByMuscle.get(exercise.muscles_primary[0]) ?? '';
const currentPlan = (plans: Plan[], sessions: Session[]) => {
  const draft = sessions.find(session => session.finished === null);
  if (draft) return draft.plan;
  const used = new Set(sessions.map(session => session.id));
  const remaining = plans.filter(plan => !used.has(plan.id));
  const day = dayKey(new Date());
  return remaining.find(plan => plan.date >= day) ?? remaining.at(-1);
};

type Catalogue = { exercises: Exercise[]; sessions: Session[]; plans: Plan[] };
type Point = { at: number; value: number };
type Performance = NonNullable<ReturnType<typeof bestSet>>;
const addedWeight = new Set(['pull_up', 'dip']);
const approach = (set: Performance, id: string) => set.weight
  ? `${addedWeight.has(id) ? '+' : ''}${digits(set.weight)} кг × ${set.reps}${id === 'assisted_pull_up' ? ' с помощью' : ''}` : `${set.reps} повт.`;
const workoutCount = (n: number) => `${n} ${n % 100 >= 11 && n % 100 <= 14 || n % 10 === 0 || n % 10 >= 5
  ? 'тренировок' : n % 10 === 1 ? 'тренировка' : 'тренировки'}`;

const cardioFields: { key: Metric; name: string; unit: string; inverse?: boolean; clock?: boolean }[] = [
  { key: 'pace_500m', name: 'Темп на 500 м', unit: '', inverse: true, clock: true },
  { key: 'avg_speed_kmh', name: 'Скорость', unit: 'км/ч' },
  { key: 'avg_watts', name: 'Средняя мощность', unit: 'Вт' },
  { key: 'watts', name: 'Мощность на экране', unit: 'Вт' },
  { key: 'distance_km', name: 'Дистанция', unit: 'км' },
  { key: 'distance_m', name: 'Дистанция', unit: 'м' },
  { key: 'duration_min', name: 'Длительность', unit: '', clock: true },
  { key: 'rounds', name: 'Раунды', unit: '' },
  { key: 'kcal', name: 'Калории', unit: 'ккал' },
];
function performance(exercise: Exercise, history: ReturnType<typeof completed>) {
  const all = exerciseHistory(history, exercise.id);
  if (kindOf(exercise) === 'cardio') {
    const rows = all.filter(({ blocks }) => blocks.some(log => Object.values(log.cardio).some(Boolean)));
    const fields = cardioFields.flatMap(field => {
      const points: Point[] = rows.flatMap(({ session, blocks }) => {
        const values = blocks.map(log => {
          const value = log.cardio[field.key];
          const minutes = field.key === 'duration_min' ? numberFrom(value) : null;
          return minutes !== null ? minutes * 60 : field.clock ? timeSeconds(value) : numberFrom(value);
        }).filter((value): value is number => value !== null && value > 0);
        return values.length ? [{ at: session.finished, value: field.inverse ? Math.min(...values) : Math.max(...values) }] : [];
      });
      return points.length ? [{ ...field, points, best: field.inverse ? Math.min(...points.map(p => p.value)) : Math.max(...points.map(p => p.value)) }] : [];
    });
    return { kind: 'cardio' as const, rows, fields };
  }
  const assistance = exercise.id === 'assisted_pull_up';
  const rows = all.flatMap(row => {
    const sets = row.blocks.flatMap(log => log.sets);
    const lightest = assistance ? measured(sets).sort((a, b) => a.weight - b.weight || b.reps - a.reps)[0] : undefined;
    const best = lightest ?? bestSet({ ...row.blocks[0], sets });
    if (!best) return [];
    const reps = sets.filter(set => set.done && !numberFrom(set.weight)).reduce((max, set) => Math.max(max, numberFrom(set.reps) ?? 0), 0);
    const epley = Math.max(0, ...measured(sets).map(set => set.estimated));
    return [{ ...row, best, reps, epley }];
  });
  const latest = rows.at(-1)?.best;
  const weighted = Boolean(latest?.weight);
  const points = rows.flatMap(row => {
    const value = weighted ? row.best.weight : row.reps;
    return value ? [{ at: row.session.finished, value }] : [];
  });
  const best = rows.filter(row => Boolean(row.best.weight) === weighted || !weighted && row.reps > 0)
    .map(row => weighted ? row.best : { weight: 0, reps: row.reps, estimated: 0 })
    .sort((a, b) => (assistance ? a.weight - b.weight : b.weight - a.weight) || b.reps - a.reps)[0];
  const estimated = Math.max(0, ...rows.map(row => row.epley));
  return { kind: 'strength' as const, rows, latest, best, points, weighted, estimated, assistance };
}

const valueText = (value: number, field: { clock?: boolean; unit: string }) =>
  (field.clock ? clockLabel(value) : digits(value)) + (field.unit ? ' ' + field.unit : '');

function spark(points: Point[], inverse = false) {
  if (points.length < 2) return '';
  const low = Math.min(...points.map(p => p.value)), high = Math.max(...points.map(p => p.value));
  const from = points[0].at, range = points.at(-1)!.at - from;
  const path = points.map((p, i) => {
    const x = 4 + 92 * (range ? (p.at - from) / range : i / (points.length - 1));
    const value = high === low ? .5 : (p.value - low) / (high - low);
    const y = 3 + 22 * (inverse ? value : 1 - value);
    return `${x},${y}`;
  }).join(' ');
  return `<svg class="progress-spark catalogue-spark" viewBox="0 0 100 28" aria-hidden="true" preserveAspectRatio="none"><polyline points="${path}"/></svg>`;
}

function equipment(ex: Exercise) {
  const source = ex.equipment.toLocaleLowerCase('ru');
  if (kindOf(ex) === 'cardio') return 'Кардио';
  if (/штанг|гриф/.test(source) && !/тренаж/.test(source)) return 'Штанга';
  if (source.includes('гантел')) return 'Гантели';
  if (/блок|блоч/.test(source)) return 'Блок';
  if (/тренаж|гиперэкстенз/.test(source)) return 'Тренажёр';
  if (source.includes('турник')) return 'Турник';
  return 'Свой вес';
}
function equipmentIcon(label: string) {
  const paths: Record<string, string> = {
    Штанга: 'M3 9v6m4-8v10m0-5h10m0-5v10m4-8v6', Гантели: 'M8 5v14m8-14v14M8 12h8', Блок: 'M4 20V4h15v16M7 8h7l3 5M7 20h12',
    Тренажёр: 'M4 20h16M8 20V9h8l2 11M8 5h4', Турник: 'M4 20V5h16v15M4 8h16', Кардио: 'M2 12h5l3-6 4 12 3-6h5',
    'Свой вес': 'M12 9v6m-5-3 5-2 5 2m-5 3-3 5m3-5 3 5',
  };
  return `<svg viewBox="0 0 24 24" class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[label]}"/></svg>`;
}
const muscleChips = (codes: string[], secondary = false) =>
  codes.filter(code => muscles[code]).map(code => `<span${secondary ? ' class="secondary"' : ''}>${html(muscles[code])}</span>`).join('');

function exerciseCard(exercise: Exercise, data: ReturnType<typeof performance>, planned: boolean, prefix: string) {
  const label = equipment(exercise);
  const field = data.kind === 'cardio' ? data.fields[0] : null;
  const result = data.kind === 'strength' && data.best ? approach(data.best, exercise.id) : field ? valueText(field.best, field) : '';
  const trend = data.kind === 'strength' ? spark(data.points, data.assistance) : field ? spark(field.points, field.inverse) : '';
  const art = exerciseMedia(exercise, prefix + exercise.id);
  return `<a class="catalogue-card ${kindOf(exercise)}" href="#exercise/${html(exercise.id)}">
    ${art ? `<div class="catalogue-art">${art}</div>` : ''}
    <div class="catalogue-copy">
      <strong>${html(exercise.name)}</strong><small class="catalogue-equip">${equipmentIcon(label)}${label}</small>
      <div class="chips">${muscleChips(exercise.muscles_primary.slice(0, 2))}${planned ? '<span class="catalogue-planned">В плане</span>' : ''}</div>
      ${data.rows.length ? `<small class="catalogue-result">${workoutCount(data.rows.length)}${result ? ` · лучший: ${result}` : ''}</small>${trend}` : ''}
    </div></a>`;
}

export function catalogueResults({ exercises, sessions, plans }: Catalogue) {
  const history = completed(sessions);
  const planned = new Set(currentPlan(plans, sessions)?.exercises.map(block => block.exercise_id));
  const query = normalized(catalogueState.query).split(/\s+/).filter(Boolean);
  // Фильтр по группе мышц: сначала упражнения, где эта группа — основная;
  // те, где она только помогает, — отдельным разделом в конце, а не вперемешку.
  const inGroup = (codes: string[]) => codes.some(code => groupByMuscle.get(code) === catalogueState.muscle);
  const list = exercises.filter(ex =>
    (!catalogueState.kind || catalogueState.kind === kindOf(ex))
    && (!catalogueState.muscle || inGroup([...ex.muscles_primary, ...ex.muscles_secondary]))
    && query.every(token => normalized(ex.name + ' ' + ex.equipment + ' ' + equipment(ex)).includes(token)))
    .map(ex => ({ ex, planned: planned.has(ex.id), data: performance(ex, history), group: exerciseGroup(ex),
      // Основной раздел — только упражнения, чья главная мышца из выбранной группы (жим лёжа
      // нагружает трицепс, но это упражнение на грудь — оно уходит во «вспомогательную нагрузку»).
      helper: Boolean(catalogueState.muscle) && exerciseGroup(ex) !== catalogueState.muscle }))
    .sort((a, b) => Number(b.planned) - Number(a.planned) || b.data.rows.length - a.data.rows.length || a.ex.name.localeCompare(b.ex.name, 'ru'));
  const main = list.filter(entry => !entry.helper), helpers = list.filter(entry => entry.helper);
  const allSections = main.some(item => !item.group) ? [...sections, { id: '', label: 'Другие упражнения' }] : sections;
  const grid = (entries: typeof list) =>
    `<div class="catalogue-grid">${entries.map(({ ex, data, planned }) => exerciseCard(ex, data, planned, 'catalogue-')).join('')}</div>`;
  const label = groups.find(([id]) => id === catalogueState.muscle)?.[1] ?? '';
  return list.length ? allSections.map(({ id, label: title }) => {
    const entries = main.filter(entry => entry.group === id);
    return entries.length ? `<section class="catalogue-group" data-group="${id || 'other'}"><h2>${title} <small>${entries.length}</small></h2>${grid(entries)}</section>` : '';
  }).join('') + (helpers.length ? `<section class="catalogue-group catalogue-helpers" data-group="helpers">
      <h2>${html(label)}: вспомогательная нагрузка <small>${helpers.length}</small></h2>
      <p class="muted small">Здесь эта группа мышц работает как вспомогательная.</p>${grid(helpers)}</section>` : '')
    : '<p class="muted catalogue-empty">Упражнения не найдены.</p>';
}

export function cataloguePage(context: Catalogue) {
  const selection = groups.find(([id]) => id === catalogueState.muscle);
  const selectedCodes = Object.fromEntries((selection?.[2] ?? []).map(code => [code, 1]));
  const chip = (action: string, value: string, name: string, current: string) =>
    `<button type="button" class="catalogue-filter-chip" data-action="catalogue-${action}" data-id="${value}" aria-pressed="${value === current}">${name}</button>`;
  return `<div class="catalogue-page"><h1>Упражнения</h1>
    <label class="field catalogue-search"><span>Поиск</span><input id="query" type="search" value="${html(catalogueState.query)}" placeholder="Название или оборудование" autocomplete="off"></label>
    <div class="card catalogue-filters">
      <div class="period" role="group" aria-label="Тип упражнений">
        ${chip('kind', 'strength', 'Силовые', catalogueState.kind)}${chip('kind', 'cardio', 'Кардио', catalogueState.kind)}
      </div>
      <div class="catalogue-muscles">${BodyMap(selectedCodes, 'catalogue-filter-map', code => groupByMuscle.get(code))}
        <div class="catalogue-filter-buttons" role="group" aria-label="Группа мышц">${groups.map(([id, label]) => chip('muscle', id, label, catalogueState.muscle)).join('')}</div></div>
    </div><div id="catalogue">${catalogueResults(context)}</div></div>`;
}

function metric(value: string, label: string) {
  return `<div class="metric"><strong>${html(value)}</strong><small>${html(label)}</small></div>`;
}
function recentDelta(points: Point[], unit: string, inverse = false, format = digits) {
  if (points.length < 2) return '';
  const diff = points.at(-1)!.value - points.at(-2)!.value;
  if (!diff) return '';
  const better = inverse ? diff < 0 : diff > 0;
  return `<span class="delta ${better ? 'up' : 'down'}">${better ? '↑' : '↓'} ${diff > 0 ? '+' : '−'}${format(Math.abs(diff))}${unit ? ' ' + unit : ''}<small>к прошлому разу</small></span>`;
}
function resultSection(exercise: Exercise, history: ReturnType<typeof completed>) {
  const data = performance(exercise, history);
  if (!data.rows.length) return '';
  const recent = data.rows.slice(-5).reverse();
  const latestDate = dateLabel(data.rows.at(-1)!.session.finished);
  let highlights = '', trends = '', sessions = '', trendDelta = '';
  if (data.kind === 'strength') {
    highlights = metric(data.weighted ? `${addedWeight.has(exercise.id) ? '+' : ''}${digits(data.latest!.weight)} кг`
      : `${data.latest!.reps} повт.`, data.assistance ? 'Последняя помощь' : 'Последний рабочий') + metric(approach(data.best!, exercise.id), 'Лучший подход')
      + (data.weighted && data.estimated && !data.assistance ? metric(`${digits(data.estimated)} кг`, 'Максимум по Эпли') : '');
    trends = chart(data.weighted ? data.assistance ? 'Минимальная помощь по датам, кг' : 'Лучший вес по датам, кг' : 'Лучшие повторы по датам',
      [{ name: 'Лучший подход', points: data.points }], digits, data.assistance);
    trendDelta = recentDelta(data.points, data.weighted ? 'кг' : 'повт.', data.assistance);
    sessions = recent.map(({ session }) => {
      const blocks = session.plan.exercises.flatMap((block, i) => 'sets' in block && block.exercise_id === exercise.id
        && session.blocks[i].sets.some(set => set.done) ? [`<div class="catalogue-bars-scroll">${setBars(block, session.blocks[i])}</div>`] : []);
      return `<article><a class="catalogue-session" href="#report/${html(session.id)}">${dateLabel(session.finished)} ${icon('next')}</a>${blocks.join('')}</article>`;
    }).join('');
  } else {
    highlights = data.fields.slice(0, 2).map(field => metric(valueText(field.best, field), field.name)).join('');
    const field = data.fields[0];
    trends = field ? chart(field.name, [{ name: field.name, points: field.points }], field.clock ? clockLabel : digits, field.inverse) : '';
    if (field && field.key !== 'duration_min' && field.key !== 'kcal') {
      trendDelta = recentDelta(field.points, field.unit, field.inverse, field.clock ? clockLabel : digits);
    }
    sessions = recent.map(({ session }) => {
      const value = field?.points.find(point => point.at === session.finished);
      return `<a class="catalogue-session" href="#report/${html(session.id)}">${dateLabel(session.finished)}${value && field ? ` · ${valueText(value.value, field)}` : ''} ${icon('next')}</a>`;
    }).join('');
  }
  return `<section class="card catalogue-detail-section catalogue-history"><h2>Мой результат</h2>
    <div class="metrics big">${highlights}${metric(String(data.rows.length), 'Тренировок')}</div>
    <p class="muted">Последний раз · ${latestDate}</p>${trendDelta}${trends}
    <h3>Последние тренировки</h3><div class="catalogue-recent">${sessions}</div></section>`;
}
function alternatives(ex: Exercise, exercises: Exercise[]) {
  const peers = exercises.filter(item => item.id !== ex.id && kindOf(item) === kindOf(ex));
  const score = (item: Exercise) => item.muscles_primary.filter(code => ex.muscles_primary.includes(code)).length;
  const explicit = (ex.alternatives ?? []).flatMap(id => peers.find(item => item.id === id) ?? []);
  // Дополняем только упражнениями на ту же главную мышцу: трицепс на блоке — не замена жиму лёжа.
  const main = ex.muscles_primary[0];
  const related = peers.filter(item => !explicit.includes(item) && score(item) > 0 && item.muscles_primary.includes(main))
    .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name, 'ru'));
  return [...explicit, ...related].slice(0, 3);
}
export function exercisePage(exercise: Exercise, { exercises, sessions, plans }: Catalogue) {
  const history = completed(sessions);
  const kind = kindOf(exercise);
  const swaps = alternatives(exercise, exercises);
  const programs = plans.filter(p => p.exercises.some(block => block.exercise_id === exercise.id || block.alternative?.exercise_id === exercise.id));
  const type = [kind === 'cardio' ? 'Кардио' : 'Силовое', exercise.pattern === 'compound' ? 'Базовое'
    : exercise.pattern === 'isolation' ? 'Изолирующее' : ''].filter(Boolean).join(' · ');
  const primary = new Set(exercise.muscles_primary);
  const steps = exercise.steps?.length ? exercise.steps : exercise.technique;
  const instructions = steps.length ? `<ol>${steps.map(step => `<li>${html(step)}</li>`).join('')}</ol>` : '';
  return `<div class="catalogue-detail"><a class="return" href="#exercises">${icon('prev')} Все упражнения</a><h1>${html(exercise.name)}</h1>
    <section class="card catalogue-hero">
      ${exercise.illustration ? exerciseMedia(exercise, 'detail-' + exercise.id) : ''}
      ${BodyMap(planMuscles([exercise]), 'catalogue-detail-map')}
      <div class="chips catalogue-detail-chips">${muscleChips(exercise.muscles_primary)}
      ${muscleChips(exercise.muscles_secondary.filter(code => !primary.has(code)), true)}</div>
    </section>
    <section class="card catalogue-detail-section"><h2>Паспорт</h2><p class="catalogue-equip">${equipmentIcon(equipment(exercise))}${html(exercise.equipment)}</p>
      <p class="muted">${type}</p>
      ${exercise.reps_hint || exercise.rest_hint ? `<div class="metrics">
        ${exercise.reps_hint ? metric(exercise.reps_hint, /сек|мин/.test(exercise.reps_hint) ? 'Удержание' : 'Повторы') : ''}
        ${exercise.rest_hint ? metric(exercise.rest_hint, 'Отдых') : ''}</div>` : ''}</section>
    ${resultSection(exercise, history)}
    ${instructions || !exercise.illustration && exercise.figure ? `<section class="card catalogue-detail-section"><h2>Как выполнять</h2>
      ${instructions}${!exercise.illustration ? figure(exercise, 'instructions-' + exercise.id) : ''}</section>` : ''}
    ${exercise.mistakes?.length ? `<section class="card catalogue-detail-section catalogue-mistakes"><h2>Частые ошибки</h2>${list(exercise.mistakes)}</section>` : ''}
    ${exercise.setup || exercise.breathing ? `<section class="card catalogue-detail-section">
      ${exercise.setup ? `<h2>Настройка тренажёра</h2><p>${html(exercise.setup)}</p>` : ''}
      ${exercise.breathing ? `<h2>Дыхание</h2><p>${html(exercise.breathing)}</p>` : ''}</section>` : ''}
    ${swaps.length ? `<section class="catalogue-alternatives"><h2>Чем заменить</h2><div class="catalogue-grid">
      ${swaps.map(ex => exerciseCard(ex, performance(ex, history), false, 'alternative-')).join('')}</div></section>` : ''}
    ${programs.length ? `<section class="card catalogue-detail-section"><h2>Где в программах</h2><ul class="catalogue-programs">
      ${programs.map(plan => `<li><strong>${html(plan.title)}</strong><small>${formattedDate(plan.date)}${plan.exercises.some(block =>
        block.exercise_id === exercise.id) ? '' : ' · как замена'}</small></li>`).join('')}</ul></section>` : ''}
    </div>`;
}
