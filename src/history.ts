// «История» и отчёт о тренировке в виде инфографики.
import { BodyMap } from './body-map.js';
import { icon } from './icons.js';
import { bandValue, bestSet, cardioChange, change, effectLabel, fmt, headline, loadVsAverage, previousBlock,
  previousOfKind, sessionStats, strengthChange, weekSummary, zoneShares } from './insights.js';
import type { Change, SessionStats } from './insights.js';
import { html, list, muscles, ru } from './presentation.js';
import { addDays, clockLabel, completed, weekStart } from './statistics.js';
import type { Completed } from './statistics.js';
import { blockRoleLabels, metrics } from './types.js';
import type { Exercise, Photo, Session } from './types.js';

export interface Context {
  sessions: Session[];
  item: (id: string) => Exercise | undefined;
  name: (id: string) => string;
  photoUrl: (blob: Blob) => string;
  button: (action: string, label: string, type?: string, payload?: string) => string;
}

export const historyState = { weekOffset: 0, filter: 'all' as 'all' | 'strength' | 'cardio' };

const weekdayShort = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const dayMonth = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });
const dayShort = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'short' });
const weekdayLong = new Intl.DateTimeFormat('ru', { weekday: 'long' });
const time = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const minutes = (m: number) => m >= 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${m} мин`;
const kindLabel = (kind: string) => kind === 'strength' ? 'Силовая' : 'Кардио';
const kindIcon = (kind: string) => icon(kind === 'strength' ? 'exercises' : 'pulse');

function weekRange(start: Date) {
  const end = addDays(start, 6);
  return start.getMonth() === end.getMonth()
    ? `${start.getDate()}–${dayMonth.format(end)}` : `${dayShort.format(start)} – ${dayShort.format(end)}`;
}

function changeBadge(c: Change | null, label: string, unit = '%') {
  if (!c || Math.abs(c.pct) < 0.5) return '';
  const arrow = c.better ? '↑' : '↓';
  return `<span class="delta ${c.better ? 'up' : 'down'}" title="${html(label)}">${arrow} ${fmt(Math.abs(c.pct))}${unit} <small>${html(label)}</small></span>`;
}

export function zoneBar(session: Session, large = false) {
  const zones = zoneShares(session.band);
  if (!zones) return '';
  return `<div class="zone-bar${large ? ' large' : ''}" role="img" aria-label="Пульсовые зоны: ${zones.map(z =>
    `${z.label} ${Math.round(z.share * 100)}%`).join(', ')}">${zones.map((z, i) => z.share > 0
    ? `<span class="z${i + 1}" style="flex-grow:${z.seconds}"></span>` : '').join('')}</div>`;
}

function muscleChips(stats: SessionStats, limit = 4) {
  const top = Object.entries(stats.muscles).filter(([code]) => muscles[code]).sort((a, b) => b[1] - a[1]).slice(0, limit);
  return top.length ? `<p class="chips">${top.map(([code]) => `<span>${html(muscles[code])}</span>`).join('')}</p>` : '';
}

function metric(value: string, label: string) {
  return `<div class="metric"><strong>${value}</strong><small>${html(label)}</small></div>`;
}

function cardMetrics(stats: SessionStats) {
  const items: string[] = [];
  if (stats.kind === 'strength') {
    if (stats.tonnage) items.push(metric(`${fmt(stats.tonnage)}<i>кг</i>`, 'тоннаж'));
    items.push(metric(String(stats.sets), 'подходов'));
  } else {
    if (stats.distance) items.push(metric(`${fmt(stats.distance)}<i>км</i>`, 'дистанция'));
    if (stats.pace) items.push(metric(clockLabel(stats.pace), 'гребля /500 м'));
    else if (stats.speed) items.push(metric(`${fmt(stats.speed)}<i>км/ч</i>`, 'скорость'));
  }
  if (stats.hrAvg) items.push(metric(`${stats.hrAvg}<i>уд</i>`, 'ср. пульс'));
  if (stats.load) items.push(metric(String(stats.load), 'нагрузка TL'));
  return `<div class="metrics">${items.slice(0, 4).join('')}</div>`;
}

function weekPanel(history: Completed[]) {
  const start = addDays(weekStart(new Date()), historyState.weekOffset * 7);
  const week = weekSummary(history, start);
  const peak = Math.max(200, ...week.days.map(d => d.load));
  const today = new Date().toDateString();
  return `<section class="week-panel">
    <div class="stepper"><button type="button" data-action="history-week" data-id="-1" aria-label="Предыдущая неделя">${icon('prev')}</button>
      <strong>${html(weekRange(start))}</strong>
      <button type="button" data-action="history-week" data-id="1" aria-label="Следующая неделя"${historyState.weekOffset >= 0 ? ' disabled' : ''}>${icon('next')}</button></div>
    <div class="week-bars">${week.days.map((day, i) => `<a class="day ${day.kind ?? 'rest'}${day.date.toDateString() === today ? ' today' : ''}"
      ${day.sessions[0] ? `href="#report/${html(day.sessions[0].id)}"` : 'aria-disabled="true"'}
      aria-label="${weekdayShort[i]} ${day.date.getDate()}: ${day.kind ? kindLabel(day.kind) : 'отдых'}${day.load ? ', ' + day.load + ' TL' : ''}">
      <span class="bar"><span style="height:${day.kind ? Math.max(14, Math.round(day.load / peak * 100)) : 0}%"></span></span>
      <span class="mark">${day.kind ? kindIcon(day.kind) : ''}</span>
      <small>${weekdayShort[i]}</small><b>${day.date.getDate()}</b></a>`).join('')}</div>
    <div class="week-kpi">
      ${metric(`${week.count}<i>из 3</i>`, 'тренировок')}
      ${week.hasBand ? metric(fmt(week.load), 'нагрузка TL') : ''}
      ${metric(`${fmt(week.tonnage)}<i>кг</i>`, 'тоннаж')}
      ${week.kcal ? metric(fmt(week.kcal), 'активных ккал') : ''}
    </div>
    <p class="legend"><span><i class="dot strength"></i>Силовая</span><span><i class="dot cardio"></i>Кардио</span><span>Высота столбика — нагрузка TL</span></p>
  </section>`;
}

export function historyPage(ctx: Context) {
  const history = completed(ctx.sessions);
  if (!history.length) return '<h1>История</h1><p class="muted">Завершённых тренировок пока нет.</p>';
  const stats = new Map(history.map(s => [s.id, sessionStats(s, ctx.item)]));
  const shown = history.filter(s => historyState.filter === 'all' || s.plan.type === historyState.filter).reverse();
  const groups = new Map<number, Completed[]>();
  for (const s of shown) {
    const key = +weekStart(new Date(s.finished));
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const filters = [['all', 'Все'], ['strength', 'Силовые'], ['cardio', 'Кардио']];
  const feed = [...groups].map(([key, list]) => {
    const all = history.filter(s => +weekStart(new Date(s.finished)) === key);
    const load = all.reduce((sum, s) => sum + (bandValue(s.band, 'load') ?? 0), 0);
    return `<section class="week-group"><h2 class="week-title">${html(weekRange(new Date(key)))}
      <small>${all.length} ${all.length === 1 ? 'тренировка' : all.length < 5 ? 'тренировки' : 'тренировок'}${load ? ` · ${fmt(load)} TL` : ''}</small></h2>
      ${list.map(s => {
        const st = stats.get(s.id)!;
        const prev = previousOfKind(s, history);
        const head = headline(st, prev && stats.get(prev.id));
        const date = new Date(s.finished - st.minutes * 60_000);
        return `<a class="h-card ${st.kind}" href="#report/${html(s.id)}">
          <div class="h-top"><span class="kind">${kindIcon(st.kind)}${kindLabel(st.kind)}</span>
            <small>${weekdayShort[(date.getDay() + 6) % 7]}, ${dayMonth.format(date)} · ${time.format(date)} · ${minutes(st.minutes)}</small></div>
          <div class="h-title"><h3>${html(capital(s.plan.title.replace(/^Тренировка \d+ · /, '')))}</h3>${head ? changeBadge(head.change, head.label) : ''}</div>
          ${cardMetrics(st)}${zoneBar(s)}${muscleChips(st)}
          ${s.sharedAt !== undefined ? '<small class="muted">на Диске</small>' : ''}</a>`;
      }).join('')}</section>`;
  }).join('');
  return `<h1>История</h1>${weekPanel(history)}
    <div class="period filter" role="group" aria-label="Тип тренировок">${filters.map(([value, label]) =>
      `<button type="button" data-action="history-filter" data-id="${value}" aria-pressed="${historyState.filter === value}">${label}</button>`).join('')}</div>
    ${feed || '<p class="muted">Таких тренировок пока нет.</p>'}`;
}

// ---------- Отчёт ----------

function gauge(value: number | null, title: string) {
  if (value === null) return '';
  const v = Math.max(0, Math.min(5, value));
  const r = 40, len = Math.PI * r, filled = len * v / 5;
  return `<figure class="gauge"><svg viewBox="0 0 100 58" aria-hidden="true">
    <path class="track" d="M10 50 A40 40 0 0 1 90 50"/>
    <path class="fill" d="M10 50 A40 40 0 0 1 90 50" stroke-dasharray="${filled.toFixed(1)} ${len.toFixed(1)}"/></svg>
    <strong>${fmt(value)}</strong><figcaption><b>${html(title)}</b><small>${effectLabel(value)}</small></figcaption></figure>`;
}

function pulseSection(session: Completed, history: Completed[], ctx: Context) {
  const band = session.band;
  if (!band || !Object.values(band.values).some(Boolean)) return '';
  const v = (key: Parameters<typeof bandValue>[1]) => bandValue(band, key);
  const zones = zoneShares(band);
  const avg = loadVsAverage(session, history);
  const shot = band.photo ? ctx.photoUrl(band.photo.blob) : '';
  return `<section class="r-section"><h2>Пульс и нагрузка</h2>
    <div class="metrics big">
      ${v('hr_avg') ? metric(`${v('hr_avg')}<i>уд/мин</i>`, 'средний пульс') : ''}
      ${v('hr_max') ? metric(`${v('hr_max')}<i>уд/мин</i>`, 'максимальный') : ''}
      ${v('kcal_active') ? metric(`${v('kcal_active')}<i>ккал</i>`, v('kcal_total') ? `активных · всего ${v('kcal_total')}` : 'активных') : ''}
    </div>
    ${zones ? `<h3>Время в пульсовых зонах</h3>${zoneBar(session, true)}
      <ul class="zone-list">${zones.map((z, i) => `<li><i class="z${i + 1}"></i><span>${z.label}</span>
        <b>${clockLabel(z.seconds)}</b><small>${Math.round(z.share * 100)}%</small></li>`).join('')}</ul>` : ''}
    ${v('te_aerobic') !== null || v('te_anaerobic') !== null ? `<h3>Тренировочный эффект</h3>
      <div class="gauges">${gauge(v('te_aerobic'), 'Аэробный')}${gauge(v('te_anaerobic'), 'Анаэробный')}</div>` : ''}
    ${v('load') !== null || v('recovery_h') !== null ? `<div class="metrics">
      ${v('load') !== null ? metric(String(v('load')), 'нагрузка TL') : ''}
      ${v('recovery_h') !== null ? metric(`${v('recovery_h')}<i>ч</i>`, 'восстановление') : ''}
      ${avg ? metric(`${avg.pct > 0 ? '+' : '−'}${fmt(Math.abs(Math.round(avg.pct)))}<i>%</i>`, `к средней TL за 4 недели (${fmt(Math.round(avg.average))})`) : ''}
    </div>` : ''}
    ${shot ? `<a class="shot" href="${shot}" target="_blank" rel="noopener"><img src="${shot}" alt="Скриншот Mi Fitness"><span>Скриншот Mi Fitness</span></a>` : ''}
  </section>`;
}

export function setBars(block: { sets: number; target_weight: number | null }, log: Session['blocks'][number]) {
  const values = log.sets.map(set => ({ w: Number(set.weight.replace(',', '.')) || 0, r: Number(set.reps) || 0, done: set.done }));
  const byWeight = values.some(x => x.w > 0);
  const top = Math.max(1, ...values.map(x => byWeight ? x.w : x.r), byWeight ? block.target_weight ?? 0 : 0);
  const target = byWeight && block.target_weight ? block.target_weight / top * 100 : null;
  return `<div class="set-bars" role="img" aria-label="Подходы: ${values.map(x => x.done ? (x.w ? `${ru(x.w)} кг × ${x.r}` : `${x.r} повт.`) : 'не выполнен').join(', ')}">
    ${target ? `<i class="target" style="bottom:calc((100% - 30px) * ${(target / 100).toFixed(3)})" title="Цель ${ru(block.target_weight!)} кг"></i>` : ''}
    ${values.map((x, i) => `<div class="col${x.done ? '' : ' missed'}">
      <small>${x.done ? (x.w ? `${ru(x.w)}<br>×${x.r}` : `${x.r}`) : '—'}</small>
      <span style="height:${x.done ? Math.max(8, (byWeight ? x.w : x.r) / top * 100) : 100}%"></span><b>${i + 1}</b></div>`).join('')}
  </div>`;
}

function reportPhotos(photos: Photo[], ctx: Context) {
  return photos.length ? `<div class="photo-grid">${photos.map(photo => {
    const url = ctx.photoUrl(photo.blob);
    return `<a href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="Фото"></a>`;
  }).join('')}</div>` : '';
}

function roleBlocks(session: Completed, ctx: Context) {
  const rows = session.plan.exercises.flatMap((block, i) => {
    if (!block.role) return [];
    const log = session.blocks[i];
    const fields = [['duration_min', 'мин'], ['distance_km', 'км'], ['distance_m', 'м'], ['kcal', 'ккал']] as const;
    const values = fields.flatMap(([field, unit]) => {
      const value = log.cardio[field]?.trim();
      return value ? [`${ru(value)} ${unit}`] : [];
    });
    return [`<div class="role-block"><strong>${blockRoleLabels[block.role]} · ${html(ctx.name(block.exercise_id))}</strong>
      <p class="muted small">${values.length ? html(values.join(' · ')) : 'Нет данных'}</p>
      ${log.note ? `<p class="note">${html(log.note)}</p>` : ''}${reportPhotos(log.photos, ctx)}</div>`];
  });
  return rows.length ? `<section class="r-section"><h2>Разминка и заминка</h2><div class="card">${rows.join('')}</div></section>` : '';
}

function exerciseCards(session: Completed, history: Completed[], ctx: Context, recordIds: Set<string>) {
  return session.plan.exercises.map((block, i) => {
    if (block.role) return '';
    const log = session.blocks[i];
    const info = ctx.item(block.exercise_id);
    const prev = previousBlock(session, i, history);
    let body = '';
    if ('sets' in block) {
      const done = log.sets.filter(set => set.done);
      const delta = strengthChange(log, prev);
      const prevBest = prev && bestSet(prev);
      body = done.length ? `${setBars(block, log)}<p class="ex-foot">
        <span>Цель ${block.sets} × ${html(block.reps)}${block.target_weight ? ` · ${ru(block.target_weight)} кг` : ''}</span>
        ${prevBest ? `<span>Прошлый раз: ${prevBest.weight ? `${ru(prevBest.weight)} × ${prevBest.reps}` : `${prevBest.reps} повт.`}</span>` : ''}
        ${delta ? `<span class="delta ${delta.better === null ? '' : delta.better ? 'up' : 'down'}">${html(delta.text)}</span>` : ''}</p>`
        : '<p class="muted">Подходы не отмечены.</p>';
    } else {
      const fields = block.log_fields.filter(key => log.cardio[key]);
      body = fields.length ? `<div class="metrics">${fields.map(key => {
        const c = cardioChange(key, log.cardio[key], prev?.cardio[key]);
        const unit = metrics[key].split(', ')[1] ?? '';
        return `<div class="metric"><strong>${html(ru(log.cardio[key]!))}${unit && !unit.includes('мм') ? `<i>${html(unit)}</i>` : ''}</strong>
          <small>${html(metrics[key].split(', ')[0])}</small>${c && Math.abs(c.pct) >= 0.5 ? `<span class="delta ${c.better ? 'up' : 'down'}">${c.better ? '↑' : '↓'} ${fmt(Math.abs(c.pct))}%</span>` : ''}</div>`;
      }).join('')}</div>` : `<p class="muted">${log.done ? 'Выполнено' : 'Нет данных'}</p>`;
    }
    return `<article class="ex-card"><header><h3>${html(ctx.name(block.exercise_id))}</h3>
      ${recordIds.has(block.exercise_id) ? '<span class="pr">Рекорд</span>' : ''}</header>
      ${info ? `<p class="muted small">${html(info.muscles_primary.map(code => muscles[code] ?? code).join(' · '))}</p>` : ''}
      ${body}${log.note ? `<p class="note">${html(log.note)}</p>` : ''}${reportPhotos(log.photos, ctx)}</article>`;
  }).join('');
}

export function reportPage(session: Completed, ctx: Context, extras: { records: string[]; recordIds: Set<string>; text: string; band: string }) {
  const history = completed(ctx.sessions);
  const st = sessionStats(session, ctx.item);
  const prev = previousOfKind(session, history);
  const prevStats = prev && sessionStats(prev, ctx.item);
  const hasRoleBlocks = session.plan.exercises.some(block => block.role);
  const start = new Date(session.finished - st.minutes * 60_000);
  const hero: string[] = [];
  if (st.kind === 'strength') {
    hero.push(metric(`${fmt(st.tonnage)}<i>кг</i>`, 'тоннаж') + changeBadge(change(st.tonnage || null, prevStats?.tonnage || null), 'к прошлой'));
    hero.push(metric(String(st.sets), 'подходов'));
  } else {
    if (st.distance) hero.push(metric(`${fmt(st.distance)}<i>км</i>`, 'дистанция') +
      changeBadge(change(st.mainDistance, prevStats?.mainDistance ?? null), hasRoleBlocks ? 'основная часть' : 'к прошлой'));
    if (st.pace) hero.push(metric(clockLabel(st.pace), 'гребля /500 м') + changeBadge(change(st.pace, prevStats?.pace ?? null, true), 'к прошлой'));
    else if (st.speed) hero.push(metric(`${fmt(st.speed)}<i>км/ч</i>`, 'скорость'));
  }
  hero.push(metric(minutes(st.minutes).replace(/ (ч|мин)/g, '<i>$1</i>'), 'длительность'));
  if (hasRoleBlocks && st.kind === 'strength' && st.distance !== null) hero.push(metric(`${fmt(st.distance)}<i>км</i>`, 'дистанция'));
  if (hasRoleBlocks && st.kcal !== null) hero.push(metric(`${fmt(st.kcal)}<i>ккал</i>`, 'активные калории'));
  const levels = Object.fromEntries(Object.entries(st.muscles).map(([code, sets]) => [code, Math.min(1, sets / 6)]));
  const muscleRows = Object.entries(st.muscles).filter(([code]) => muscles[code]).sort((a, b) => b[1] - a[1]).slice(0, 6);
  return `<a class="return" href="#history">${icon('prev')} История</a>
    <header class="r-hero ${st.kind}"><p class="kind">${kindIcon(st.kind)}${kindLabel(st.kind)}</p>
      <h1>${html(session.plan.title)}</h1>
      <p class="muted">${capital(weekdayLong.format(start))}, ${dayMonth.format(start)} · ${time.format(start)}</p>
      <div class="metrics big">${hero.map(h => `<div class="hero-item">${h}</div>`).join('')}</div></header>
    <div class="actions">
      ${ctx.button('share-session', 'Сохранить на Диск', 'primary', session.id)}
      ${ctx.button('copy', 'Скопировать отчёт для Claude', '', session.id)}
    </div>
    ${session.sharedAt !== undefined ? `<p class="muted small">Сохранено на Диск · ${dayShort.format(session.sharedAt).replace(/\.$/, '')}, ${time.format(session.sharedAt)}</p>` : ''}
    ${pulseSection(session, history, ctx)}
    ${muscleRows.length ? `<section class="r-section"><h2>Мышцы</h2><div class="r-muscles">${BodyMap(levels, 'report-map')}
      <ul class="muscle-sets">${muscleRows.map(([code, sets]) => `<li><span>${html(muscles[code])}</span><b>${fmt(sets)}</b>
        <meter min="0" max="6" value="${Math.min(sets, 6)}"></meter></li>`).join('')}</ul></div>
      <p class="muted small">Рабочие подходы: основная мышца — 1, вспомогательная — 0,5.</p></section>` : ''}
    ${session.plan.exercises.some(block => !block.role) ? `<section class="r-section"><h2>Упражнения</h2>${exerciseCards(session, history, ctx, extras.recordIds)}</section>` : ''}
    ${roleBlocks(session, ctx)}
    ${extras.records.length ? `<section class="r-section card new-records"><h2>Новые рекорды</h2>${list(extras.records)}</section>` : ''}
    ${session.note ? `<section class="r-section"><h2>Заметка</h2><p>${html(session.note)}</p></section>` : ''}
    ${extras.band}
    <section class="r-section r-send"><h2>Отчёт для Claude</h2>
      <p class="muted small">Текстовая версия — по ней Claude планирует следующую тренировку.</p>
      ${typeof navigator.share === 'function' ? `
        ${session.blocks.some(b => b.photos.length) || session.band?.photo
          ? '<label class="checkbox"><input type="checkbox" id="share-photos"> Добавить фото при отправке</label>' : ''}
        <div class="actions">${ctx.button('share', 'Поделиться', '', session.id)}</div>` : ''}
      <details class="r-text"><summary>Показать текст</summary><pre>${html(extras.text)}</pre></details></section>
    <div class="actions">${ctx.button('delete', 'Удалить из истории', 'quiet', session.id)}</div>`;
}

export const sessionIdsWithRecords = (records: Map<string, object>) =>
  new Set([...records].filter(([, value]) => Object.keys(value).length).map(([id]) => id));
