import { bandMetrics, blockRoleLabels, createSession, metrics } from './types.js';
import type { BandMetric, Block, BlockRole, Cardio, Exercise, Metric, Plan, Session } from './types.js';
import { openDatabase, readSessions, saveSession, deleteSession, readSetting, saveSetting, mergeSessions } from './db.js';
import { importBackup, exportBackup, exportSession } from './backup.js';
import { downloadFile, shareFile } from './share.js';
import { recognizePhoto, recognizeMiFitness, compressPhoto } from './ocr.js';
import { amount, exerciseMedia, figure, formattedDate, html, list, ru, summary } from './presentation.js';
import { cataloguePage, catalogueResults, catalogueState, exercisePage } from './catalogue.js';
import { BodyMap, planMuscles } from './body-map.js';
import { icon } from './icons.js';
import { dateLabel, progressPage, progressState, weekdays } from './progress.js';
import { historyPage, historyState, reportPage, sessionIdsWithRecords } from './history.js';
import { completed, dayKey, daysOfWeek, progression, sessionRecords, weekSessions, weekStart } from './statistics.js';

import { addCardioBlock, cardioMachines, removeCardioBlock } from './workout-blocks.js';
import type { CardioMachine } from './workout-blocks.js';

const app = document.querySelector<HTMLElement>('#app')!;
const state = document.querySelector<HTMLElement>('#save-state')!;
const toast = document.querySelector<HTMLElement>('#toast')!;
const timer = document.querySelector<HTMLElement>('#timer')!;
// Упражнения на удержание: в поле «Повторы» пишутся секунды, у подхода есть секундомер.
const timedExercises = new Set(['plank', 'reverse_plank']);
const HOLD_LEAD_MS = 5000;
// Идущее удержание держим только в памяти: после перезагрузки страницы его проще начать заново.
let hold: { session: string; block: number; set: number; start: number; target: number; signalled: boolean } | null = null;
const links = [['home','plan','План'],['history','history','История'],['progress','progress','Прогресс'],
  ['exercises','exercises','Упражнения'],['settings','settings','Настройки']] as const;
document.querySelector('nav')!.innerHTML = links.map(([page, glyph, label]) =>
  `<a href="#${page}">${icon(glyph)}<span>${label}</span></a>`).join('');
const asset = (path: string) => new URL(path, document.baseURI).href;
const read = async <T>(path: string): Promise<T> => {
  const response = await fetch(asset(path), { cache: 'no-cache', signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('Не удалось загрузить ' + path);
  return response.json();
};
let db: IDBDatabase;
let plans: Plan[] = [];
let exercises: Exercise[] = [];
let sessions: Session[] = [];
let active: Session | undefined;
let readyUpdate: ServiceWorker | undefined;
let updating = false;
let wake: WakeLockSentinel | undefined;
let saveTick = 0;
let saves = new Map<string, Promise<unknown>>();
const unsaved = new Set<string>();
const busy = new Set<string>();
let photoUrls: string[] = [];
let toastTimeout = 0;
let backupDate = 0;
let persistent = false;
let persistentSupported = false;
let steps = { barbell: '2.5', dumbbell: '2' };
let catalogueLoaded = false;
let loadingCatalogue = true;

const item = (id: string) => exercises.find(exercise => exercise.id === id);
const name = (id: string) => item(id)?.name ?? id.replace(/_/g, ' ');
const current = () => location.hash.slice(1).split('/');
const go = (hash: string) => { if (location.hash === '#' + hash) render(); else location.hash = hash; };
const button = (action: string, label: string, type = '', payload = '') =>
  `<button type="button" class="${type}" data-action="${action}"${payload ? ` data-id="${html(payload)}"` : ''}>${html(label)}</button>`;
function notify(message: string) {
  toast.textContent = message;
  toast.hidden = false;
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => { toast.hidden = true; }, 3800);
}

function persist(session: Session) {
  const sequence = ++saveTick;
  unsaved.add(session.id);
  state.textContent = 'Сохраняю…';
  const operation = saveSession(db, session);
  saves.set(session.id, operation);
  operation.then(() => {
    if (saves.get(session.id) === operation) {
      unsaved.delete(session.id);
      saves.delete(session.id);
    }
    if (sequence === saveTick) state.textContent = 'Сохранено';
  }, () => {
    if (sequence === saveTick) state.textContent = 'Ошибка сохранения';
    notify('Ошибка сохранения. Можно повторить запись или скачать копию в настройках.');
  });
  return operation;
}
function flush() {
  for (const session of sessions) if (unsaved.has(session.id)) void persist(session);
}
function photoUrl(blob: Blob) {
  const url = URL.createObjectURL(blob);
  photoUrls.push(url);
  return url;
}
const workoutCovers = {
  strength: ['strength', 'strength-2', 'strength-squat', 'strength-deadlift', 'strength-cable-row'],
  cardio: ['cardio', 'cardio-2', 'cardio-airbike', 'cardio-skierg', 'cardio-elliptical'],
};
function workoutCard(plan: Plan, today: string) {
  const date = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' })
    .format(new Date(plan.date + 'T12:00:00'));
  const cover = plan.type === 'cardio' ? 'cardio' : 'strength';
  const dayIndex = Date.parse(today) / 86_400_000;
  const covers = workoutCovers[cover];
  const coverFile = covers[dayIndex % covers.length];
  return `<section class="lead">
    <div class="lead-cover lead-cover-${cover}">
      <img src="./covers/${coverFile}.jpg" alt="" width="840" height="1050" fetchpriority="high">
      <div class="lead-content">
        <p class="lead-caption">Ближайшая тренировка</p>
        <h1>${html(plan.title)}</h1>
        <p class="lead-meta">${date} · ${plan.duration_min} мин · ${cover === 'strength' ? 'Силовая' : 'Кардио'}</p>
      </div>
    </div>
    <button type="button" class="primary lead-start" data-action="start" data-id="${html(plan.id)}">
      <span>Начать тренировку</span>${icon('next')}
    </button>
  </section>`;
}
function historyRows(limit?: number) {
  const previous = completed(sessions).reverse().slice(0, limit);
  return previous.length ? previous.map(session =>
    `<a class="record" href="#report/${html(session.id)}"><span><strong>${html(session.plan.title)}</strong>
    <small>${dateLabel(session.finished)}</small></span>${icon('next')}</a>`).join('') :
    '<p class="muted">Завершённых тренировок пока нет.</p>';
}
function backupDue() {
  return sessions.length > 0 && Date.now() - (backupDate || Math.min(...sessions.map(s => s.started))) >= 14 * 86_400_000;
}
function home() {
  const now = new Date();
  const week = weekSessions(completed(sessions), weekStart(now));
  const count = week.length;
  const doneDays = new Set(week.map(session => dayKey(new Date(session.finished))));
  const dayCircles = daysOfWeek(now).map((day, i) => {
    const done = doneDays.has(dayKey(day));
    const isToday = dayKey(day) === dayKey(now);
    return `<div class="week-day${isToday ? ' today' : ''}"><small>${weekdays[i]}</small><span class="${done ? 'done' : ''}"
      ${isToday ? 'aria-current="date"' : ''}
      aria-label="${dateLabel(+day)}${done ? ' · тренировка выполнена' : ''}">${done ? icon('check') : day.getDate()}</span></div>`;
  }).join('');
  const inProgress = sessions.filter(session => session.finished === null);
  const remaining = plans.filter(plan => !sessions.some(session => session.id === plan.id));
  const today = dayKey(now);
  const next = remaining.find(plan => plan.date >= today) ?? remaining.at(-1);
  return `${inProgress.map(session => `<section class="card draft"><strong>Незавершённая тренировка · ${formattedDate(session.plan.date)}</strong>
    <p>${html(session.plan.title)}</p><div class="actions">
    ${button('resume', 'Продолжить', 'primary', session.id)}${button('finish', 'Завершить', '', session.id)}
    ${button('delete', 'Удалить', 'quiet', session.id)}</div></section>`).join('')}
    ${backupDue() ? '<div class="card"><a href="#settings">Сделать резервную копию · прошло две недели</a></div>' : ''}
    ${next ? workoutCard(next, today) : `<div class="card"><p>${loadingCatalogue ? 'Загружаю планы…' : catalogueLoaded ? 'Новых тренировок пока нет.' : 'Планы ещё не загружены. Подключись к интернету и обнови страницу.'}</p></div>`}
    <section class="section"><div class="section-heading"><h2>Эта неделя</h2><span class="week">${count} из 3</span></div><div class="week-grid">${dayCircles}</div></section>
    ${next ? `<details class="section home-muscles"><summary>Мышцы тренировки</summary>
      ${BodyMap(planMuscles(next.exercises.map(block => item(block.exercise_id))))}</details>` : ''}
    ${remaining.length > 1 ? `<section class="section"><h2>Другие планы</h2><div class="card">${remaining.filter(p => p.id !== next?.id).map(p =>
      `<div class="record"><span><strong>${html(p.title)}</strong><small>${formattedDate(p.date)}</small></span>${button('start', 'Начать', '', p.id)}</div>`).join('')}</div></section>` : ''}
    <section class="section"><div class="section-heading"><h2>Прошлые тренировки</h2><a class="section-link" href="#history">История ${icon('next')}</a></div><div class="history-list">${historyRows(3)}</div></section>`;
}
function field(label: string, kind: string, value: string, index = '', inputmode = 'text') {
  return `<label class="field"><span>${html(label)}</span><input data-field="${kind}" data-index="${index}"
    type="text" inputmode="${inputmode}" value="${html(value)}"></label>`;
}
function updateProgress() {
  if (!active) return;
  const total = active.blocks.reduce((sum, block) => sum + (block.sets.length || 1), 0);
  const done = active.blocks.reduce((sum, block) => sum + (block.sets.length ? block.sets.filter(set => set.done).length : Number(block.done)), 0);
  const progress = document.querySelector<HTMLProgressElement>('#progress');
  const label = document.querySelector('#progress-label');
  if (progress && label) { progress.max = total; progress.value = done; label.textContent = `${done} из ${total}`; }
  for (const group of app.querySelectorAll('.set-list')) {
    const next = group.querySelector('.check[aria-pressed="false"]')?.closest('.set-row');
    for (const row of group.querySelectorAll('.set-row')) row.classList.toggle('set-current', row === next);
  }
}
function canAttachDisplayPhoto(block: Block | undefined): block is Cardio {
  return block !== undefined && 'log_fields' in block && Object.hasOwn(cardioMachines, block.exercise_id);
}

function cardioPicker(role: BlockRole) {
  return `<details class="cardio-picker" data-role="${role}">
    <summary>+ ${blockRoleLabels[role]} на тренажёре</summary>
    <div class="actions">${Object.entries(cardioMachines).map(([id, machine]) =>
      button('add-cardio-block', machine.label, '', id)).join('')}</div>
  </details>`;
}

function workout(session: Session) {
  return `<div class="workout-header"><h1>${html(session.plan.title)}</h1>
    <div class="progress-label"><span>Выполнено</span><strong id="progress-label"></strong></div>
    <progress id="progress" aria-label="Выполненные подходы и блоки"></progress></div>
    ${session.plan.warmup.length ? `<details class="card warmup"><summary>Разминка</summary>${list(session.plan.warmup)}</details>` : ''}
    ${cardioPicker('warmup')}
    ${session.plan.exercises.map((block, i) => {
      const log = session.blocks[i];
      const info = item(block.exercise_id);
      const last = sessions.filter(s => s.id !== session.id && s.finished !== null).sort((a,b) => b.finished! - a.finished!)
        .flatMap(s => s.plan.exercises.flatMap((exercise,j) =>
          exercise.exercise_id === block.exercise_id && exercise.role === block.role ? [s.blocks[j]] : []))
        .find(previous => previous.done || previous.sets.some(set => set.done));
      const lastSets = last?.sets.filter(set => set.done).map(set => set.weight ? `${ru(set.weight)}×${set.reps}` : set.reps);
      const lastCardio = last && 'log_fields' in block ? block.log_fields.filter(key => last.cardio[key]).map(key =>
        `${metrics[key]}: ${ru(last.cardio[key] ?? '')}`) : [];
      const previous = lastSets?.length ? lastSets : lastCardio;
      const boost = 'sets' in block ? progression(block, last, info, steps) : null;
      // Советы плана дополняют технику из каталога, а не заменяют её.
      const cueList = block.cues ?? [];
      const technique = info?.steps?.length ? info.steps : info?.technique ?? [];
      const editing = busy.has(session.id + '/' + i);
      return `<section class="block" data-block="${i}">
        <div class="block-heading"><h2 tabindex="-1">${block.role ? blockRoleLabels[block.role] + ' · ' : ''}${html(name(block.exercise_id))}</h2>
        ${previous.length ? `<p class="last">В прошлый раз · ${html(previous.join(', '))}</p>` : ''}</div>
        <div class="block-overview">${exerciseMedia(info, 'block-' + i)}
        <div class="block-info">${'sets' in block
          ? `<div class="exercise-target"><strong>${block.sets} ${block.sets % 10 === 1 && block.sets % 100 !== 11 ? 'подход' : [2,3,4].includes(block.sets % 10) && ![12,13,14].includes(block.sets % 100) ? 'подхода' : 'подходов'} · ${html(block.reps)} ${timedExercises.has(block.exercise_id) ? 'с' : 'повт.'}</strong>
          <span>${html(block.weight_note ?? (block.target_weight === null ? 'Собственный вес' : ru(block.target_weight) + ' кг'))} · отдых ${block.rest_sec} с</span></div>`
          : `<p><strong>${block.duration_min} мин</strong> · ${html(block.target)}</p>`}
        ${boost ? `<p class="progression">Можно +${ru(boost)} кг</p>` : ''}
        ${cueList.length ? `<div class="plan-cues"><strong>На эту тренировку</strong>${list(cueList)}</div>` : ''}
        ${technique.length || info ? `<details><summary>Техника и мышцы</summary>${list(technique)}${info?.mistakes?.length ? `<p class="muted">Ошибки</p>${list(info.mistakes)}` : ''}${info?.illustration ? figure(info, 'technique-' + i) : ''}${info ? BodyMap(planMuscles([info]), 'detail-map') : ''}</details>` : ''}
        ${block.alternative ? `<p class="muted">Замена · ${html(name(block.alternative.exercise_id))} · ${html(block.alternative.note)}</p>` : ''}
        </div></div>
        ${'sets' in block ? `<div class="set-list${timedExercises.has(block.exercise_id) ? ' timed' : ''}"><div class="set-columns" aria-hidden="true"><span>Подход</span><span>Вес, кг</span><span>${timedExercises.has(block.exercise_id) ? 'Секунды' : 'Повторы'}</span>${timedExercises.has(block.exercise_id) ? '<span></span>' : ''}<span></span></div>${log.sets.map((set,j) => `<div class="set-row"><span class="set-label">${j+1}</span>
          ${field('Вес, кг', 'weight', set.weight, String(j), 'decimal')}${field(timedExercises.has(block.exercise_id) ? 'Секунды' : 'Повторы', 'reps', set.reps, String(j), 'numeric')}
          ${timedExercises.has(block.exercise_id) ? `<button type="button" class="hold-start" data-action="hold-start" data-id="${j}" aria-label="Секундомер для подхода ${j+1}"${set.done ? ' disabled' : ''}>▶</button>` : ''}
          <button type="button" class="check" data-action="set" data-id="${j}" aria-label="Подход ${j+1} выполнен" aria-pressed="${set.done}"><span class="set-mark">${icon('check')}</span></button></div>`).join('')}</div>`
          : `<div class="cardio-fields">${block.log_fields.map(key => field(metrics[key] + (log.detected.includes(key) ? ' · проверь' : ''),
            'cardio', log.cardio[key] ?? '', key, ['pace_500m', 'duration_min'].includes(key) ? 'text' : 'decimal')).join('')}</div>
            <button type="button" data-action="cardio" aria-pressed="${log.done}" class="check cardio-check">${log.done ? 'Выполнено' : 'Готово'}</button>`}
        <label class="field note"><span>Заметка к упражнению</span><textarea data-field="block-note" rows="2">${html(log.note)}</textarea></label>
        ${canAttachDisplayPhoto(block) ? `<div class="actions photos">
          <label class="file-button">Фото<input type="file" accept="image/*" capture="environment" data-photo aria-label="Снять фото"${editing ? ' disabled' : ''}></label>
          <label class="file-button">Галерея<input type="file" accept="image/*" data-photo aria-label="Выбрать фото из галереи"${editing ? ' disabled' : ''}></label>
          ${editing ? '<span class="muted" role="status">Обрабатываю фото…</span>' : ''}
        </div>` : ''}
        ${log.photos.length ? `<div class="photo-grid">${log.photos.map(photo => {
          const url = photoUrl(photo.blob);
          return `<div><a href="${url}" target="_blank" rel="noopener" aria-label="Открыть фото"><img src="${url}" alt="Фото упражнения"></a>
          ${button('remove-photo', 'Удалить фото', 'quiet', photo.id)}</div>`;
        }).join('')}</div>` : ''}
        ${'added' in block && block.added ? button('remove-cardio-block', 'Убрать блок', 'quiet') : ''}
        </section>`;
    }).join('')}
    ${cardioPicker('cooldown')}
    ${session.plan.rules.length ? `<details class="card"><summary>Правила тренировки</summary>${list(session.plan.rules)}</details>` : ''}
    ${bandCard(session)}
    <div class="card"><label class="field"><span>Заметка к тренировке</span><textarea data-field="session-note" rows="3">${html(session.note)}</textarea></label>
    <div class="actions">${button('finish', 'Завершить тренировку', 'primary', session.id)}</div></div>`;
}
const bandGroups: [string, BandMetric[]][] = [
  ['Итоги', ['duration', 'kcal_active', 'kcal_total', 'hr_avg', 'hr_max']],
  ['Время в пульсовых зонах', ['zone_light', 'zone_fatburn', 'zone_aerobic', 'zone_anaerobic', 'zone_vo2max']],
  ['Тренировочный эффект', ['te_aerobic', 'te_anaerobic', 'load', 'recovery_h']],
];
function bandCard(session: Session) {
  const band = session.band;
  const values = band?.values ?? {};
  const reading = busy.has(session.id + '/band');
  const photo = band?.photo ? photoUrl(band.photo.blob) : '';
  return `<section class="card band" data-band="${html(session.id)}"><h2>Браслет · Mi Fitness</h2>
    <p class="muted">После тренировки сделай скриншот итогов в Mi Fitness — пульс, калории и зоны подставятся сами.</p>
    <div class="actions photos"><label class="file-button">Скриншот Mi Fitness<input type="file" accept="image/*" data-band-photo
      aria-label="Выбрать скриншот Mi Fitness"${reading ? ' disabled' : ''}></label>
      ${reading ? '<span class="muted" role="status">Читаю скриншот…</span>' : ''}</div>
    ${photo ? `<div class="photo-grid"><div><a href="${photo}" target="_blank" rel="noopener" aria-label="Открыть скриншот"><img src="${photo}" alt="Скриншот Mi Fitness"></a>
      ${button('remove-band-photo', 'Удалить скриншот', 'quiet', session.id)}</div></div>` : ''}
    ${bandGroups.map(([title, keys]) => `<details${keys.some(key => values[key]) || title === 'Итоги' ? ' open' : ''}><summary>${title}</summary>
      <div class="band-fields">${keys.map(key => field(bandMetrics[key] + (band?.detected.includes(key) ? ' · проверь' : ''), 'band',
        values[key] ?? '', key, key.startsWith('zone') || key === 'duration' ? 'text' : 'decimal')).join('')}</div></details>`).join('')}
  </section>`;
}
function context() {
  return { sessions, item, name, photoUrl, button };
}
function report(session: Session) {
  const info = summary(session, sessions, name);
  const band = bandCard(session);
  const filled = session.band && Object.values(session.band.values).some(Boolean);
  return reportPage(session as Session & { finished: number }, context(), {
    records: info.records,
    recordIds: sessionIdsWithRecords(sessionRecords(session, sessions)),
    text: info.report,
    band: filled ? `<details class="band-wrap"><summary>Данные браслета · изменить или загрузить скриншот</summary>${band}</details>` : band,
  });
}
function filterCatalogue() {
  const results = app.querySelector('#catalogue');
  if (results) results.innerHTML = catalogueResults({ exercises, sessions, plans });
}
function settings() {
  const remind = backupDue();
  return `<h1>Настройки</h1><div class="card"><h2>Резервная копия</h2>
    <p>${remind ? 'Прошло две недели. Пора сохранить резервную копию.' : 'Сохрани историю и незавершённые тренировки в JSON.'}</p>
    <label class="checkbox"><input type="checkbox" id="backup-photos" checked> Включить фото</label>
    <div class="actions">${button('share-backup', 'Сохранить копию на Диск', 'primary')}${button('export', 'Скачать копию')}${unsaved.size ? button('retry', 'Повторить сохранение') : ''}
    <label class="file-button">Импортировать<input id="import" type="file" accept=".json,.txt,application/json,text/plain"></label></div>
    <p class="muted small">В первый раз выберите Google Диск → создайте папку «Тренировки». Дальше Диск будет предлагать её сам.</p></div>
    <div class="card"><h2>Хранилище</h2><p>${persistent ? 'Хранилище защищено' : persistentSupported ? 'Хранилище не защищено' : 'Браузер не поддерживает запрос защиты'}</p>
    ${persistentSupported && !persistent ? button('protect', 'Запросить защиту') : ''}</div>
    <div class="card"><h2>Шаг округления веса</h2><div class="filters">
      <label class="field"><span>Штанга</span><select id="barbell"><option value="2.5">2,5 кг</option><option value="5">5 кг</option></select></label>
      <label class="field"><span>Гантели</span><select id="dumbbell"><option value="1">1 кг</option><option value="2">2 кг</option></select></label>
    </div></div>`;
}
function render(shift = false) {
  const y = window.scrollY;
  const [page, id] = current();
  const session = sessions.find(s => s.id === id);
  active = page === 'workout' && session?.finished === null ? session : undefined;
  for (const url of photoUrls) URL.revokeObjectURL(url);
  photoUrls = [];
  let content: string;
  if (active) content = workout(active);
  else if (page === 'history') content = historyPage(context());
  else if (page === 'report' && session?.finished != null) content = report(session);
  else if (page === 'exercises') content = cataloguePage({ exercises, sessions, plans });
  else if (page === 'exercise' && item(id)) content = exercisePage(item(id)!, { exercises, sessions, plans });
  else if (page === 'settings') content = settings();
  else if (page === 'progress') content = progressPage(sessions, item, name);
  else content = home();
  const canUpdate = readyUpdate && !sessions.some(s => s.finished === null);
  app.classList.toggle('workout-page', Boolean(active));
  const scrollOffsets = new Map(Array.from(app.querySelectorAll<HTMLElement>('[data-progress-scroll]'),
    element => [element.dataset.progressScroll, element.scrollLeft]));
  app.innerHTML = (readyUpdate ? `<div class="card update">${canUpdate
    ? button('update', 'Обновить приложение') : 'Доступно обновление. Установи его после тренировки.'}</div>` : '') + content;
  for (const element of app.querySelectorAll<HTMLElement>('[data-progress-scroll]')) {
    element.scrollLeft = scrollOffsets.get(element.dataset.progressScroll) ?? element.scrollWidth;
  }
  for (const image of app.querySelectorAll<HTMLImageElement>('.exercise-media img')) {
    if (image.complete && !image.naturalWidth) image.closest('.exercise-media')?.classList.add('image-missing');
  }
  document.querySelectorAll('nav a').forEach(link => {
    const selected = link.getAttribute('href') === '#' + (page === 'report' ? 'history' : page === 'exercise' ? 'exercises' :
      page === 'workout' || !page ? 'home' : page);
    if (selected) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  });
  if (page === 'settings') {
    document.querySelector<HTMLSelectElement>('#barbell')!.value = steps.barbell;
    document.querySelector<HTMLSelectElement>('#dumbbell')!.value = steps.dumbbell;
  }
  updateProgress();
  updateTimer();
  void wakeLock();
  window.scrollTo(0, shift ? 0 : y);
}
async function wakeLock() {
  if (!active || document.visibilityState !== 'visible') {
    const previous = wake;
    wake = undefined;
    await previous?.release().catch(() => {});
  } else if (!wake && navigator.wakeLock) {
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (wake || !active || document.visibilityState !== 'visible') { await lock.release(); return; }
      wake = lock;
      lock.addEventListener('release', () => { if (wake === lock) wake = undefined; });
    } catch { /* unsupported or blocked by system */ }
  }
}
function updateTimer() {
  if (hold && active?.id === hold.session) {
    const elapsed = Date.now() - hold.start;
    if (timer.dataset.mode !== 'hold' || !timer.querySelector('strong')) {
      timer.innerHTML = `<div><span></span><strong></strong></div><div class="actions">${button('hold-stop', 'Стоп', 'primary')}${button('hold-cancel', 'Отмена', 'quiet')}</div>`;
      timer.dataset.mode = 'hold';
      timer.hidden = false;
    }
    const label = timer.querySelector('span')!;
    const value = timer.querySelector('strong')!;
    if (elapsed < 0) {
      label.textContent = 'Приготовься';
      value.textContent = String(Math.ceil(-elapsed / 1000));
    } else {
      const seconds = Math.floor(elapsed / 1000);
      if (!hold.signalled && seconds === 0) navigator.vibrate?.(80);
      if (!hold.signalled && hold.target > 0 && seconds >= hold.target) {
        hold.signalled = true;
        navigator.vibrate?.([200, 100, 200]);
      }
      label.textContent = `Подход ${hold.set + 1}${hold.target ? ' · цель ' + hold.target + ' с' : ''}`;
      value.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
      timer.classList.toggle('reached', hold.target > 0 && seconds >= hold.target);
    }
    return;
  }
  if (timer.dataset.mode === 'hold') { timer.dataset.mode = ''; timer.classList.remove('reached'); timer.innerHTML = ''; }
  if (!active?.restUntil) { timer.hidden = true; return; }
  const left = Math.ceil((active.restUntil - Date.now()) / 1000);
  if (left <= 0) {
    active.restUntil = null;
    void persist(active);
    navigator.vibrate?.([120, 90, 120]);
    timer.hidden = true;
    return;
  }
  if (timer.hidden || !timer.querySelector('strong')) {
    timer.innerHTML = `<div><span>Отдых</span><strong></strong></div><div class="actions">${button('extend', '+30 с', 'primary')}${button('skip', 'Пропустить', 'quiet')}</div>`;
    timer.hidden = false;
  }
  timer.querySelector('strong')!.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2,'0')}`;
}

function validSetValue(key: 'weight' | 'reps', value: string) {
  return key === 'weight' ? !value || /^\d+(?:[.,]\d+)?$/.test(value.trim()) && Number.isFinite(amount(value)) :
    /^\d+$/.test(value.trim()) && Number.isSafeInteger(amount(value)) && amount(value) > 0;
}
function bandSession(target: Element) {
  const id = target.closest<HTMLElement>('[data-band]')?.dataset.band;
  return sessions.find(session => session.id === id);
}
function setInput(target: HTMLInputElement | HTMLTextAreaElement) {
  if (target.dataset.field === 'band') {
    const session = bandSession(target);
    if (!session) return;
    const key = target.dataset.index as BandMetric;
    session.band ??= { values: {}, detected: [], photo: null };
    session.band.values[key] = target.value;
    if (session.band.detected.includes(key)) {
      session.band.detected = session.band.detected.filter(metric => metric !== key);
      target.previousElementSibling!.textContent = bandMetrics[key];
    }
    void persist(session);
    return;
  }
  if (!active || !target.dataset.field) return;
  const { field, index } = target.dataset;
  const log = active.blocks[Number(target.closest<HTMLElement>('[data-block]')?.dataset.block)];
  if (field === 'session-note') active.note = target.value;
  else if (!log) return;
  else if (field === 'block-note') log.note = target.value;
  else if (field === 'cardio') {
    const key = index as Metric;
    log.cardio[key] = target.value;
    if (log.detected.includes(key)) {
      log.detected = log.detected.filter(metric => metric !== key);
      target.previousElementSibling!.textContent = metrics[key];
    }
  } else if (field === 'reps' || field === 'weight') {
    const set = log.sets[Number(index)];
    set[field] = target.value;
    if (set.done && !validSetValue(field, target.value)) {
      set.done = false;
      target.closest('.set-row')?.querySelector('button')?.setAttribute('aria-pressed', 'false');
      updateProgress();
    }
  }
  void persist(active);
}
async function addPhoto(file: File, session: Session, index: number) {
  const block = session.plan.exercises[index];
  if (!canAttachDisplayPhoto(block)) return;
  const key = session.id + '/' + index;
  if (busy.has(key)) return;
  busy.add(key);
  render();
  const log = session.blocks[index];
  try {
    const blob = await compressPhoto(file);
    if (!sessions.includes(session)) return;
    log.photos.push({ id: crypto.randomUUID(), blob });
    await persist(session);
    render();
    try {
      const recognized = await recognizePhoto(blob, block.exercise_id);
      if (!sessions.includes(session)) return;
      let applied = 0;
      for (const field of block.log_fields) {
        if (!recognized[field] || log.cardio[field]) continue;
        log.cardio[field] = recognized[field];
        if (!log.detected.includes(field)) log.detected.push(field);
        applied += 1;
      }
      if (applied) {
        await persist(session);
        notify('Цифры распознаны. Проверь значения.');
      } else notify(Object.keys(recognized).length ? 'Заполненные поля сохранены' : 'Цифры прочитать не удалось. Впиши их вручную.');
    } catch { notify('Цифры прочитать не удалось. Фото сохранено.'); }
  } catch { notify('Не удалось сохранить фото.'); }
  finally { busy.delete(key); render(); }
}
async function addBandPhoto(file: File, session: Session) {
  const key = session.id + '/band';
  if (busy.has(key)) return;
  busy.add(key);
  render();
  try {
    // Скриншот не сжимаем: мелкие серые цифры зон после сжатия не читаются.
    const blob = file.type === 'image/jpeg' || file.type === 'image/png' ? file : await compressPhoto(file);
    session.band ??= { values: {}, detected: [], photo: null };
    session.band.photo = { id: crypto.randomUUID(), blob };
    await persist(session);
    render();
    try {
      const recognized = await recognizeMiFitness(blob);
      if (!sessions.includes(session)) return;
      let applied = 0;
      for (const [field, value] of Object.entries(recognized) as [BandMetric, string][]) {
        if (!value || session.band.values[field]) continue;
        session.band.values[field] = value;
        if (!session.band.detected.includes(field)) session.band.detected.push(field);
        applied += 1;
      }
      await persist(session);
      notify(applied ? `Распознано значений: ${applied}. Проверь их.` : 'Цифры прочитать не удалось. Впиши их вручную.');
    } catch { notify('Цифры прочитать не удалось. Скриншот сохранён.'); }
  } catch { notify('Не удалось сохранить скриншот.'); }
  finally { busy.delete(key); render(); }
}
async function doAction(event: MouseEvent) {
  const target = (event.target as Element).closest<HTMLElement | SVGElement>('[data-action]');
  if (!target) return;
  const { action, id } = target.dataset;
  if (action === 'history-week' || action === 'history-filter') {
    if (action === 'history-week') historyState.weekOffset = Math.min(0, historyState.weekOffset + Number(id));
    else historyState.filter = id as typeof historyState.filter;
    render();
    return;
  }
  if (action === 'catalogue-muscle' || action === 'catalogue-kind') {
    const fromMap = target.matches('.muscle');
    if (action === 'catalogue-muscle' && id) catalogueState.muscle = catalogueState.muscle === id ? '' : id;
    if (action === 'catalogue-kind' && (id === 'strength' || id === 'cardio')) catalogueState.kind = catalogueState.kind === id ? '' : id;
    render();
    if (!fromMap) Array.from(app.querySelectorAll<HTMLButtonElement>('.catalogue-filter-chip'))
      .find(button => button.dataset.action === action && button.dataset.id === id)?.focus({ preventScroll: true });
    return;
  }
  if (action?.startsWith('progress-')) {
    if (action === 'progress-week') progressState.weekOffset += Number(id);
    if (action === 'progress-select-week' && id) progressState.selectedWeek = id;
    if (action === 'progress-period' && (id === 'month' || id === 'quarter' || id === 'all')) {
      Object.assign(progressState, { period: id, weekOffset: 0, selectedWeek: '', day: '', muscles: false, records: false });
    }
    if (action === 'progress-day' && id) progressState.day = progressState.day === id ? '' : id;
    if (action === 'progress-muscles') progressState.muscles = !progressState.muscles;
    if (action === 'progress-records') progressState.records = !progressState.records;
    render();
    const buttons = app.querySelectorAll<HTMLButtonElement>('button[data-action]');
    Array.from(buttons).find(button => button.dataset.action === action && button.dataset.id === id)?.focus({ preventScroll: true });
    return;
  }
  const session = sessions.find(s => s.id === id);
  const blockIndex = Number(target.closest<HTMLElement>('[data-block]')?.dataset.block);
  const log = active?.blocks[blockIndex];
  if (action === 'start') {
    const plan = plans.find(plan => plan.id === id);
    if (!plan || session) return;
    const created = createSession(plan);
    sessions.push(created);
    go('workout/' + created.id);
    await persist(created);
    void protectStorage();
  } else if (action === 'resume' && session) go('workout/' + id);
  else if ((action === 'add-cardio-block' || action === 'remove-cardio-block') && active) {
    const workout = active;
    if (Array.from(busy).some(key => key.startsWith(workout.id + '/'))) {
      notify('Дождись обработки фото.');
      return;
    }
    let added: number | undefined;
    if (action === 'add-cardio-block') {
      const role = target.closest<HTMLElement>('.cardio-picker')?.dataset.role;
      if ((role !== 'warmup' && role !== 'cooldown') || !id || !Object.hasOwn(cardioMachines, id)) return;
      added = addCardioBlock(workout, role, id as CardioMachine);
      if (added === undefined) return;
    } else {
      const block = workout.plan.exercises[blockIndex];
      if (!block || !('added' in block) || !block.added || !log) return;
      if ((Object.values(log.cardio).some(Boolean) || log.photos.length || log.note.trim() || log.done) &&
          !confirm('Убрать блок и удалить данные и фото?')) return;
      if (!removeCardioBlock(workout, blockIndex)) return;
    }
    void persist(workout);
    render();
    if (added !== undefined) app.querySelector<HTMLElement>(`[data-block="${added}"] h2`)?.focus();
  } else if (action === 'finish' && session?.finished === null) {
    if (Array.from(busy).some(key => key.startsWith(session.id + '/'))) {
      notify('Дождись обработки фото.');
      return;
    }
    const rest = session.restUntil;
    session.finished = Date.now();
    session.restUntil = null;
    try { await persist(session); }
    catch { session.finished = null; session.restUntil = rest; void persist(session); return; }
    go('report/' + id);
  } else if (action === 'delete' && session && confirm('Удалить тренировку и все её фото?')) {
    await deleteSession(db, session.id);
    sessions = sessions.filter(s => s !== session);
    unsaved.delete(session.id);
    saves.delete(session.id);
    go('home');
  } else if (action === 'set' && active && log) {
    const set = log.sets[Number(id)];
    if (!set.done && (!validSetValue('reps', set.reps) || !validSetValue('weight', set.weight))) {
      notify('Проверь вес и количество повторов.');
      return;
    }
    set.done = !set.done;
    const block = active.plan.exercises[blockIndex];
    if (set.done && 'rest_sec' in block && block.rest_sec > 0) active.restUntil = Date.now() + block.rest_sec * 1000;
    target.setAttribute('aria-pressed', String(set.done));
    void persist(active);
    updateProgress();
    updateTimer();
  } else if (action === 'cardio' && active && log) {
    log.done = !log.done;
    target.setAttribute('aria-pressed', String(log.done));
    target.textContent = log.done ? 'Выполнено' : 'Готово';
    void persist(active);
    updateProgress();
  } else if (action === 'hold-start' && active && log) {
    const block = active.plan.exercises[blockIndex];
    const index = Number(id);
    if (!('sets' in block) || !log.sets[index] || log.sets[index].done) return;
    active.restUntil = null;
    const target = Number(log.sets[index].reps) || Number(block.reps.match(/\d+/)?.[0]) || 0;
    hold = { session: active.id, block: blockIndex, set: index, start: Date.now() + HOLD_LEAD_MS, target, signalled: false };
    void wakeLock();
    updateTimer();
  } else if ((action === 'hold-stop' || action === 'hold-cancel') && active && hold?.session === active.id) {
    const done = hold;
    hold = null;
    const seconds = Math.floor((Date.now() - done.start) / 1000);
    if (action === 'hold-stop' && seconds > 0) {
      const set = active.blocks[done.block].sets[done.set];
      const block = active.plan.exercises[done.block];
      set.reps = String(seconds);
      set.done = true;
      if ('rest_sec' in block && block.rest_sec > 0) active.restUntil = Date.now() + block.rest_sec * 1000;
      void persist(active);
      render();
    }
    updateTimer();
  } else if ((action === 'extend' || action === 'skip') && active) {
    active.restUntil = action === 'extend' && active.restUntil ? active.restUntil + 30_000 : null;
    void persist(active);
    updateTimer();
  } else if (action === 'remove-photo' && active && log && confirm('Удалить это фото?')) {
    log.photos = log.photos.filter(photo => photo.id !== id);
    await persist(active);
    render();
  } else if (action === 'remove-band-photo' && session?.band?.photo && confirm('Удалить скриншот? Цифры останутся.')) {
    session.band.photo = null;
    await persist(session);
    render();
  } else if (action === 'share-session' && session && session.finished !== null) {
    const { filename, content } = await exportSession(session, sessions, name);
    if (await shareFile(filename, content, notify) === 'shared' && sessions.includes(session)) {
      session.sharedAt = Date.now();
      await persist(session);
      render();
    }
  } else if ((action === 'copy' || action === 'share') && session) {
    const { report: text } = summary(session, sessions, name);
    const withPhotos = document.querySelector<HTMLInputElement>('#share-photos')?.checked;
    const files = withPhotos ? [...session.blocks.flatMap(block => block.photos), ...(session.band?.photo ? [session.band.photo] : [])].map((photo, index) =>
      new File([photo.blob], `тренировка-${index+1}.jpg`, { type: 'image/jpeg' })) : [];
    if (action === 'share' && navigator.share) {
      const withFiles = files.length > 0 && navigator.canShare?.({ files });
      try { await navigator.share(withFiles ? { text, files } : { text }); }
      catch (error) { if (!(error instanceof DOMException && error.name === 'AbortError')) throw error; }
    } else {
      await navigator.clipboard.writeText(text);
      notify('Отчёт скопирован');
    }
  } else if (action === 'export' || action === 'share-backup') {
    const withPhotos = document.querySelector<HTMLInputElement>('#backup-photos')?.checked ?? true;
    const content = await exportBackup(sessions, withPhotos);
    if (action === 'share-backup') {
      const result = await shareFile('moi-trenirovki-' + dayKey(new Date()) + '.txt', content, notify);
      if (result === 'cancelled') return;
    } else {
      const date = new Date().toISOString().slice(0, 10);
      downloadFile('moi-trenirovki-' + date + '.json', new Blob([content], { type: 'application/json' }));
    }
    backupDate = Date.now();
    await saveSetting(db, 'backup-date', backupDate);
  } else if (action === 'retry') flush();
  else if (action === 'protect') { await protectStorage(); render(); }
  else if (action === 'update' && readyUpdate && !sessions.some(s => s.finished === null)) {
    updating = true;
    readyUpdate.postMessage('activate-update');
  }
}
async function protectStorage() {
  if (persistentSupported && !persistent) {
    try { persistent = await navigator.storage.persist(); } catch { /* unavailable in this context */ }
  }
}
async function onChange(event: Event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
  if (target.id === 'barbell' || target.id === 'dumbbell') {
    steps[target.id] = target.value;
    await saveSetting(db, 'weight-steps', steps);
  } else if (target instanceof HTMLInputElement && target.files?.length) {
    if (target.hasAttribute('data-band-photo')) {
      const session = bandSession(target);
      if (session) await addBandPhoto(target.files[0], session);
    } else if (target.hasAttribute('data-photo') && active) {
      await addPhoto(target.files[0], active, Number(target.closest<HTMLElement>('[data-block]')?.dataset.block));
    } else if (target.id === 'import') {
      try {
        const incoming = await importBackup(await target.files[0].text());
        const replace = new Set<string>();
        for (const session of incoming) {
          if (sessions.some(s => s.id === session.id) && confirm(`«${session.plan.title}» уже есть. Заменить запись данными из копии?`)) {
            replace.add(session.id);
          }
        }
        await Promise.allSettled(saves.values());
        if (unsaved.size) throw new Error('Сначала сохрани текущие изменения или скачай копию.');
        const count = await mergeSessions(db, incoming, replace);
        sessions = await readSessions(db);
        notify(`Импортировано записей: ${count}`);
      } catch (error) {
        notify(error instanceof SyntaxError ? 'Не удалось прочитать JSON.' : error instanceof Error ? error.message : 'Не удалось импортировать копию.');
      }
      render();
    }
  }
}
async function installWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register(asset('sw.js'));
    const watch = () => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          readyUpdate = worker;
          if (!active) render();
        }
      });
    };
    if (registration.waiting && navigator.serviceWorker.controller) { readyUpdate = registration.waiting; if (!active) render(); }
    registration.addEventListener('updatefound', watch);
    watch();
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) location.reload(); });
  } catch { /* the app remains usable without offline installation */ }
}
async function boot() {
  db = await openDatabase();
  [sessions, backupDate, steps] = await Promise.all([
    readSessions(db), readSetting<number>(db, 'backup-date').then(value => value ?? 0),
    readSetting<typeof steps>(db, 'weight-steps').then(value => value ?? steps),
  ]);
  persistentSupported = typeof navigator.storage?.persist === 'function';
  persistent = await navigator.storage?.persisted?.().catch(() => false) ?? false;
  const index = read<{ file: string }[]>('data/index.json').then(async entries => {
    const outcomes = await Promise.allSettled(entries.map(entry => read<Plan>('data/' + entry.file)));
    return outcomes.flatMap(entry => entry.status === 'fulfilled' ? [entry.value] : []).sort((a,b) => a.date.localeCompare(b.date));
  });
  
  document.addEventListener('click', event => void doAction(event).catch(() => notify('Не удалось выполнить действие.')));
  app.addEventListener('input', event => {
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      if (target.id === 'query') {
        catalogueState.query = target.value;
        filterCatalogue();
      }
      else setInput(target);
    }
  });
  app.addEventListener('error', event => {
    if (event.target instanceof HTMLImageElement) event.target.closest('.exercise-media')?.classList.add('image-missing');
  }, true);
  app.addEventListener('change', event => void onChange(event).catch(() => notify('Не удалось сохранить изменение.')));
  app.addEventListener('focusout', () => flush());
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); void wakeLock(); updateTimer(); });
  window.addEventListener('pagehide', flush);
  window.addEventListener('hashchange', () => render(true));
  window.setInterval(updateTimer, 250);
  render();
  void installWorker();
  const [planResult, exerciseResult] = await Promise.allSettled([index, read<Exercise[]>('data/exercises.json')]);
  if (planResult.status === 'fulfilled') { plans = planResult.value; catalogueLoaded = true; }
  if (exerciseResult.status === 'fulfilled') exercises = exerciseResult.value;
  loadingCatalogue = false;
  const editing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;
  if (document.activeElement?.id === 'query') filterCatalogue();
  else if (!editing) render();
}
void boot().catch(() => {
  app.innerHTML = '<div class="card"><h1>Хранилище недоступно</h1><p>Обнови страницу, чтобы повторить попытку.</p></div>';
});
