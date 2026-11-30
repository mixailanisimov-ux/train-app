import { bandMetrics, createSession, metrics } from './types.js';
import type { BandMetric, Exercise, Metric, Plan, Session } from './types.js';
import { openDatabase, readSessions, saveSession, deleteSession, readSetting, saveSetting, mergeSessions } from './db.js';
import { importBackup, exportBackup } from './backup.js';
import { recognizePhoto, recognizeMiFitness, compressPhoto } from './ocr.js';
import { amount, exerciseMedia, figure, formattedDate, html, list, muscles, ru, summary } from './presentation.js';
import { BodyMap, planMuscles } from './body-map.js';
import { icon } from './icons.js';
import { dateLabel, progressPage, progressState, weekdays } from './progress.js';
import { completed, dayKey, daysOfWeek, progression, weekSessions, weekStart } from './statistics.js';

const app = document.querySelector<HTMLElement>('#app')!;
const state = document.querySelector<HTMLElement>('#save-state')!;
const toast = document.querySelector<HTMLElement>('#toast')!;
const timer = document.querySelector<HTMLElement>('#timer')!;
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
function workoutCard(plan: Plan) {
  const levels = planMuscles(plan.exercises.map(block => item(block.exercise_id)));
  const date = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' })
    .format(new Date(plan.date + 'T12:00:00'));
  return `<section class="lead">
    <p class="lead-caption">Ближайшая тренировка</p>
    <div class="lead-content"><div>
      <h1>${html(plan.title)}</h1>
      <p class="lead-meta">${date} · ${plan.duration_min} мин</p>
      <p class="lead-meta">${plan.type === 'strength' ? 'Силовая' : 'Кардио'}</p>
    </div>${BodyMap(levels, 'plan-map')}</div>
    ${button('start', 'Начать тренировку', 'primary', plan.id)}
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
    return `<div class="week-day"><small>${weekdays[i]}</small><span class="${done ? 'done' : ''}"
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
    ${next ? workoutCard(next) : `<div class="card"><p>${loadingCatalogue ? 'Загружаю планы…' : catalogueLoaded ? 'Новых тренировок пока нет.' : 'Планы ещё не загружены. Подключись к интернету и обнови страницу.'}</p></div>`}
    <section class="section"><div class="section-heading"><h2>Эта неделя</h2><span class="week">${count} из 3</span></div><div class="week-grid">${dayCircles}</div></section>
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
function workout(session: Session) {
  return `<div class="workout-header"><h1>${html(session.plan.title)}</h1>
    <div class="progress-label"><span>Выполнено</span><strong id="progress-label"></strong></div>
    <progress id="progress" aria-label="Выполненные подходы и блоки"></progress></div>
    ${session.plan.warmup.length ? `<details class="card warmup"><summary>Разминка</summary>${list(session.plan.warmup)}</details>` : ''}
    ${session.plan.exercises.map((block, i) => {
      const log = session.blocks[i];
      const info = item(block.exercise_id);
      const last = sessions.filter(s => s.id !== session.id && s.finished !== null).sort((a,b) => b.finished! - a.finished!)
        .flatMap(s => s.plan.exercises.flatMap((exercise,j) => exercise.exercise_id === block.exercise_id ? [s.blocks[j]] : []))
        .find(previous => previous.done || previous.sets.some(set => set.done));
      const lastSets = last?.sets.filter(set => set.done).map(set => set.weight ? `${ru(set.weight)}×${set.reps}` : set.reps);
      const lastCardio = last && 'log_fields' in block ? block.log_fields.filter(key => last.cardio[key]).map(key =>
        `${metrics[key]}: ${ru(last.cardio[key] ?? '')}`) : [];
      const previous = lastSets?.length ? lastSets : lastCardio;
      const boost = 'sets' in block ? progression(block, last, info, steps) : null;
      const cueList = block.cues?.length ? block.cues : info?.technique ?? [];
      const editing = busy.has(session.id + '/' + i);
      return `<section class="block" data-block="${i}">
        <div class="block-heading"><h2>${html(name(block.exercise_id))}</h2>
        ${previous.length ? `<p class="last">В прошлый раз · ${html(previous.join(', '))}</p>` : ''}</div>
        <div class="block-overview">${exerciseMedia(info, 'block-' + i)}
        <div class="block-info">${'sets' in block
          ? `<div class="exercise-target"><strong>${block.sets} ${block.sets % 10 === 1 && block.sets % 100 !== 11 ? 'подход' : [2,3,4].includes(block.sets % 10) && ![12,13,14].includes(block.sets % 100) ? 'подхода' : 'подходов'} · ${html(block.reps)} повт.</strong>
          <span>${html(block.weight_note ?? (block.target_weight === null ? 'Собственный вес' : ru(block.target_weight) + ' кг'))} · отдых ${block.rest_sec} с</span></div>`
          : `<p><strong>${block.duration_min} мин</strong> · ${html(block.target)}</p>`}
        ${boost ? `<p class="progression">Можно +${ru(boost)} кг</p>` : ''}
        ${cueList.length || info ? `<details><summary>Техника и мышцы</summary>${list(cueList)}${info?.illustration ? figure(info, 'technique-' + i) : ''}${info ? BodyMap(planMuscles([info]), 'detail-map') : ''}</details>` : ''}
        ${block.alternative ? `<p class="muted">Замена · ${html(name(block.alternative.exercise_id))} · ${html(block.alternative.note)}</p>` : ''}
        </div></div>
        ${'sets' in block ? `<div class="set-list"><div class="set-columns" aria-hidden="true"><span>Подход</span><span>Вес, кг</span><span>Повторы</span><span></span></div>${log.sets.map((set,j) => `<div class="set-row"><span class="set-label">${j+1}</span>
          ${field('Вес, кг', 'weight', set.weight, String(j), 'decimal')}${field('Повторы', 'reps', set.reps, String(j), 'numeric')}
          <button type="button" class="check" data-action="set" data-id="${j}" aria-label="Подход ${j+1} выполнен" aria-pressed="${set.done}"><span class="set-mark">${icon('check')}</span></button></div>`).join('')}</div>`
          : `<div class="cardio-fields">${block.log_fields.map(key => field(metrics[key] + (log.detected.includes(key) ? ' · проверь' : ''),
            'cardio', log.cardio[key] ?? '', key, ['pace_500m', 'duration_min'].includes(key) ? 'text' : 'decimal')).join('')}</div>
            <button type="button" data-action="cardio" aria-pressed="${log.done}" class="check cardio-check">${log.done ? 'Выполнено' : 'Готово'}</button>`}
        <label class="field note"><span>Заметка к упражнению</span><textarea data-field="block-note" rows="2">${html(log.note)}</textarea></label>
        <div class="actions photos">
          <label class="file-button">Фото<input type="file" accept="image/*" capture="environment" data-photo aria-label="Снять фото"${editing ? ' disabled' : ''}></label>
          <label class="file-button">Галерея<input type="file" accept="image/*" data-photo aria-label="Выбрать фото из галереи"${editing ? ' disabled' : ''}></label>
          ${editing ? '<span class="muted" role="status">Обрабатываю фото…</span>' : ''}
        </div>
        ${log.photos.length ? `<div class="photo-grid">${log.photos.map(photo => {
          const url = photoUrl(photo.blob);
          return `<div><a href="${url}" target="_blank" rel="noopener" aria-label="Открыть фото"><img src="${url}" alt="Фото упражнения"></a>
          ${button('remove-photo', 'Удалить фото', 'quiet', photo.id)}</div>`;
        }).join('')}</div>` : ''}
        </section>`;
    }).join('')}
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
function report(session: Session) {
  const info = summary(session, sessions, name);
  const photos = session.blocks.flatMap(block => block.photos);
  return `<h1>${html(session.plan.title)}</h1><p class="muted">${dateLabel(session.finished!)}</p>
    <div class="tiles report-tiles"><div><small>Длительность</small><strong>${info.duration} мин</strong></div>
    <div><small>Подходы</small><strong>${info.sets}</strong></div><div><small>Тоннаж</small><strong>${ru(info.tonnage)} кг</strong></div></div>
    ${session.band?.values.hr_avg || session.band?.values.kcal_active ? `<div class="tiles report-tiles">
      <div><small>Пульс ср. / макс.</small><strong>${html(session.band.values.hr_avg ?? '—')} / ${html(session.band.values.hr_max ?? '—')}</strong></div>
      <div><small>Активные ккал</small><strong>${html(session.band.values.kcal_active ?? '—')}</strong></div>
      <div><small>Нагрузка</small><strong>${html(session.band.values.load ?? '—')}</strong></div></div>` : ''}
    ${info.records.length ? `<div class="card new-records"><h2>Новые рекорды</h2>${list(info.records)}</div>` : ''}
    <div class="card"><h2>Отчёт</h2><pre>${html(info.report)}</pre>
    ${photos.length ? `${typeof navigator.share === 'function' ? '<label class="checkbox"><input type="checkbox" id="share-photos"> Добавить фото при отправке</label>' : ''}
      <div class="photo-grid">${photos.map(photo => {
        const url = photoUrl(photo.blob);
        return `<a href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="Фото из тренировки"></a>`;
      }).join('')}</div>` : ''}
    <div class="actions">${button('copy', 'Скопировать отчёт для Claude', 'primary', session.id)}
    ${typeof navigator.share === 'function' ? button('share', 'Поделиться отчётом', '', session.id) : ''}</div></div>
    ${bandCard(session)}
    <div class="actions">${button('delete', 'Удалить из истории', 'quiet', session.id)}</div>`;
}
function exerciseCatalogue() {
  return `<h1>Упражнения</h1><div class="card filters"><label class="field"><span>Поиск</span><input id="query" type="search" placeholder="Название или оборудование"></label>
    <label class="field"><span>Группа мышц</span><select id="muscle"><option value="">Все мышцы</option>
    ${Object.entries(muscles).map(([key, label]) => `<option value="${key}">${label}</option>`).join('')}</select></label></div>
    <div id="catalogue" class="card"></div>`;
}
function filterCatalogue() {
  const query = document.querySelector<HTMLInputElement>('#query')?.value.trim().toLowerCase() ?? '';
  const muscle = document.querySelector<HTMLSelectElement>('#muscle')?.value ?? '';
  const result = document.querySelector('#catalogue');
  if (result) result.innerHTML = exercises.filter(ex => (!muscle || [...ex.muscles_primary, ...ex.muscles_secondary].includes(muscle)) &&
    (ex.name + ' ' + ex.equipment).toLowerCase().includes(query)).map(ex =>
    `<a class="record" href="#exercise/${html(ex.id)}"><span><strong>${html(ex.name)}</strong><small>${html(ex.equipment)}</small></span>${icon('next')}</a>`).join('')
    || '<p class="muted">Упражнения не найдены.</p>';
}
function exercisePage(ex: Exercise) {
  const logs = sessions.filter(session => session.finished !== null).sort((a,b) => b.finished! - a.finished!)
    .flatMap(session => session.plan.exercises.flatMap((block,i) => {
      if (block.exercise_id !== ex.id) return [];
      const row = session.blocks[i];
      const results = row.sets.length
        ? row.sets.filter(set => set.done).map(set => set.weight ? `${ru(set.weight)}×${set.reps}` : set.reps).join(', ')
        : (Object.keys(row.cardio) as Metric[]).filter(key => row.cardio[key]).map(key => `${metrics[key]}: ${ru(row.cardio[key] ?? '')}`).join(', ');
      return results ? [`<a class="record" href="#report/${html(session.id)}"><span>${formattedDate(session.plan.date)}</span><strong>${html(results)}</strong></a>`] : [];
    }));
  return `<a class="return" href="#exercises">${icon('prev')} Все упражнения</a><h1>${html(ex.name)}</h1><p class="muted">${html(ex.equipment)}</p>
    <div class="card">${exerciseMedia(ex, 'detail')}${BodyMap(planMuscles([ex]), 'detail-map')}<h2>Техника</h2>${list(ex.technique)}</div>
    <h2>Личная история</h2><div class="card">${logs.join('') || '<p class="muted">Записей пока нет.</p>'}</div>`;
}
function settings() {
  const remind = backupDue();
  return `<h1>Настройки</h1><div class="card"><h2>Резервная копия</h2>
    <p>${remind ? 'Прошло две недели. Пора сохранить резервную копию.' : 'Сохрани историю и незавершённые тренировки в JSON.'}</p>
    <label class="checkbox"><input type="checkbox" id="backup-photos" checked> Включить фото</label>
    <div class="actions">${button('export', 'Скачать копию', 'primary')}${unsaved.size ? button('retry', 'Повторить сохранение') : ''}
    <label class="file-button">Импортировать<input id="import" type="file" accept=".json,application/json"></label></div></div>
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
  else if (page === 'history') content = `<h1>История</h1><div class="card">${historyRows()}</div>`;
  else if (page === 'report' && session?.finished != null) content = report(session);
  else if (page === 'exercises') content = exerciseCatalogue();
  else if (page === 'exercise' && item(id)) content = exercisePage(item(id)!);
  else if (page === 'settings') content = settings();
  else if (page === 'progress') content = progressPage(sessions, item, name);
  else content = home();
  const canUpdate = readyUpdate && !sessions.some(s => s.finished === null);
  app.classList.toggle('workout-page', Boolean(active));
  app.innerHTML = (readyUpdate ? `<div class="card update">${canUpdate
    ? button('update', 'Обновить приложение') : 'Доступно обновление. Установи его после тренировки.'}</div>` : '') + content;
  for (const image of app.querySelectorAll<HTMLImageElement>('.exercise-media img')) {
    const showDiagram = () => image.closest('.exercise-media')?.classList.add('image-missing');
    if (image.complete && !image.naturalWidth) showDiagram();
    else image.addEventListener('error', showDiagram, { once: true });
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
  filterCatalogue();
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
  const key = session.id + '/' + index;
  if (busy.has(key)) return;
  busy.add(key);
  render();
  const block = session.plan.exercises[index];
  const log = session.blocks[index];
  try {
    const blob = await compressPhoto(file);
    if (!sessions.includes(session)) return;
    log.photos.push({ id: crypto.randomUUID(), blob });
    await persist(session);
    render();
    if (!('log_fields' in block)) return;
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
  const target = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-action]');
  if (!target) return;
  const { action, id } = target.dataset;
  if (action?.startsWith('progress-')) {
    if (action === 'progress-week') progressState.weekOffset += Number(id);
    if (action === 'progress-month') { progressState.monthOffset += Number(id); progressState.day = ''; }
    if (action === 'progress-period' && id) progressState.period = id;
    if (action === 'progress-day' && id) progressState.day = progressState.day === id ? '' : id;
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
  else if (action === 'finish' && session?.finished === null) {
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
  } else if (action === 'export') {
    const withPhotos = document.querySelector<HTMLInputElement>('#backup-photos')?.checked ?? true;
    const content = await exportBackup(sessions, withPhotos);
    const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'moi-trenirovki-' + new Date().toISOString().slice(0, 10) + '.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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
  if (target.id === 'progress-exercise') {
    progressState.exercise = target.value;
    render();
    document.querySelector<HTMLElement>('#progress-exercise')?.focus({ preventScroll: true });
  } else if (target.id === 'muscle') filterCatalogue();
  else if (target.id === 'barbell' || target.id === 'dumbbell') {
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
      if (target.id === 'query') filterCatalogue();
      else setInput(target);
    }
  });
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
  if (!editing) render();
}
void boot().catch(() => {
  app.innerHTML = '<div class="card"><h1>Хранилище недоступно</h1><p>Обнови страницу, чтобы повторить попытку.</p></div>';
});
