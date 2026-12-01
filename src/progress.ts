import { zoneLabels } from './insights.js';
import { BodyMap } from './body-map.js';
import { icon } from './icons.js';
import { formattedDate, html, muscles } from './presentation.js';
import { addDays, clockLabel, completed, dayKey, exerciseHistory, exerciseRecords, muscleLoad, recordLabels } from './statistics.js';
import type { Records } from './statistics.js';
import type { Exercise, Session } from './types.js';
import { baseExercises, cardioProgress, muscleGuide, periods, progressCalendar, progressFindings, progressPeriod,
  progressStrength, progressWeeks, recordEvents, rollingLoad, totals, weeklyGoal, workedMuscles } from './progress-insights.js';
import type { Datum, Period, ProgressFinding, ProgressWeek, RecordEvent, StrengthProgress } from './progress-insights.js';

export const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const dateShort = new Intl.DateTimeFormat('ru', { day:'numeric', month:'short' });
const format = new Intl.NumberFormat('ru', { maximumFractionDigits: 1 });
export const digits = (n: number) => format.format(n);
export const dateLabel = (timestamp: number) => formattedDate(dayKey(new Date(timestamp)));
export const recordValue = (key: keyof Records, value: NonNullable<Records[keyof Records]>) =>
  key === 'reps' ? `${digits(value.weight)} кг × ${value.reps}` : `${digits(value[key])} кг`;


type Point = { at: number; value: number };
type Series = { name: string; points: Point[] };
export function chart(label: string, series: Series[], formatValue = digits, invert = false) {
  const all = series.flatMap(line => line.points);
  if (!all.length) return `<p class="muted">${html(label)} · пока нет записей.</p>`;
  const minDate = Math.min(...all.map(p => p.at));
  const maxDate = Math.max(...all.map(p => p.at));
  const low = Math.min(...all.map(p => p.value)), high = Math.max(...all.map(p => p.value));
  const span = high - low;
  const min = Math.max(0, low - (span || low || 1) * .13);
  const max = high + (span || high || 1) * .13;
  const x = (point: Point) => maxDate === minDate ? 144 : 42 + (point.at - minDate) / (maxDate - minDate) * 211;
  const y = (value: number) => invert ? 30 + (value - min) / (max - min) * 104 : 134 - (value - min) / (max - min) * 104;
  const ticks = [min, (min + max) / 2, max];
  const dates = minDate === maxDate ? [minDate] : [minDate,maxDate];
  const ending = series.flatMap(({ points }) => points.slice(-1)).map(p => y(p.value));
  return `<figure class="chart"><figcaption>${html(label)}</figcaption>
    ${series.length > 1 ? `<div class="chart-key">${series.map(line => `<span>${html(line.name)}</span>`).join('')}</div>` : ''}
    <svg viewBox="0 0 336 166" role="img" aria-label="${html(label)}">
      ${ticks.map(tick => `<path class="chart-rule" d="M42 ${y(tick)}H253"/><text x="36" text-anchor="end" y="${y(tick) + 4}">${html(formatValue(tick))}</text>`).join('')}
      ${series.map((line, index) => {
        const last = line.points.at(-1);
        if (!last) return '';
        const endY = y(last.value);
        const otherY = ending[1-index];
        const adjust = series.length === 2 && otherY != null && Math.abs(otherY-endY) < 14 ? (index ? 8 : -8) : 0;
        return `<g class="series series-${index}"><polyline points="${line.points.map(p => `${x(p)},${y(p.value)}`).join(' ')}"/>
          ${line.points.map(p => `<circle cx="${x(p)}" cy="${y(p.value)}" r="2.6"><title>${dateShort.format(p.at)} · ${html(formatValue(p.value))}</title></circle>`).join('')}
          <text class="end-value" x="${x(last)+8}" y="${endY+4+adjust}">${html(formatValue(last.value))}</text></g>`;
      }).join('')}
      ${dates.map(at => `<text text-anchor="${at === maxDate && minDate !== maxDate ? 'end' : 'start'}" x="${x({ at,value:0 })}" y="158">${dateShort.format(at)}</text>`).join('')}
    </svg></figure>`;
}

function recentTable(rows: ReturnType<typeof exerciseHistory>) {
  const recent = rows.slice(-6).reverse();
  return `<table class="stats-table"><thead><tr><th scope="col">Тренировка</th><th scope="col">Подходы</th></tr></thead><tbody>
    ${recent.map(({session,blocks}) => {
      const sets = blocks.flatMap(b => b.sets.filter(set => set.done));
      return `<tr><td><a href="#report/${html(session.id)}">${dateShort.format(session.finished)}</a></td>
        <td>${sets.map(set => set.weight ? `${html(set.weight.replace('.', ','))}×${html(set.reps)}` : html(set.reps)).join(' · ')}</td></tr>`;
    }).join('')}</tbody></table>`;
}


export const progressState = { period: 'month' as Period, weekOffset: 0, selectedWeek: '', day: '', muscles: false, records: false };
const empty = (ending: string) => `<p class="muted progress-empty">Появится после ${ending}.</p>`;
const section = (title: string, body: string) => `<section class="progress-section"><h2>${title}</h2>${body}</section>`;
const periodText = (date: Date) => `${dateShort.format(date)} – ${dateShort.format(addDays(date, 6))}`;
const signed = (value: number, format = digits) => (value > 0 ? '+' : value < 0 ? '−' : '') + format(Math.abs(value));
const unitLabel = (label: string, unit: string) => html(label) + (unit ? ` <i>${html(unit)}</i>` : '');
function badge(diff: number, unit = '', lower = false, neutral = false, format = digits) {
  const better = lower ? diff < 0 : diff > 0;
  const direction = !diff || neutral ? '' : better ? 'up' : 'down';
  if (!diff) return '<span class="delta">без изменений</span>';
  return `<span class="delta ${direction}">${direction === 'up' ? '↑ ' : direction ? '↓ ' : ''}${signed(diff, format)}${unit}</span>`;
}

function spark(lines: Datum[][], invert = false) {
  const all = lines.flat();
  if (!all.length) return '';
  const low = Math.min(...all.map(p => p.value));
  const high = Math.max(...all.map(p => p.value));
  const from = Math.min(...all.map(p => p.at));
  const until = Math.max(...all.map(p => p.at));
  const x = (p: Datum) => from === until ? 50 : 4 + 92 * (p.at - from) / (until - from);
  const y = (p: Datum) => high === low ? 15 : invert ? 4 + 22 * (p.value - low) / (high - low) : 26 - 22 * (p.value - low) / (high - low);
  return `<svg class="progress-spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
    ${lines.map((line, i) => line.length > 1
      ? `<polyline class="trend-${i}" points="${line.map(p => `${x(p)},${y(p)}`).join(' ')}"/>`
      : line.length ? `<circle class="trend-${i}" cx="${x(line[0])}" cy="${y(line[0])}" r="2"/>` : '').join('')}</svg>`;
}

function overview(weeks: ProgressWeek[], period: ReturnType<typeof progressPeriod>) {
  if (!period.current.length) return empty('первой завершённой тренировки');
  const current = totals(period.current);
  const previous = period.previous?.length ? totals(period.previous) : null;
  const stats = [['count', 'Тренировки', ''], ['weight', 'Тоннаж', 'кг'], ['load', 'Нагрузка', 'TL'], ['kcal', 'Активные калории', 'ккал']] as const;
  return `<div class="metrics big progress-grid">${stats.flatMap(([field, label, unit]) => {
    const value = current[field], before = previous?.[field] ?? null;
    if (value === null) return [];
    const points = weeks.flatMap(week => {
      const value = week.total[field] ?? (week.entries.length ? null : 0);
      return value === null ? [] : [{ at: +week.date, value }];
    });
    const change = before === null ? `<small>${period.previous === null ? 'Вся история' : 'Первый период'}</small>`
      : badge(before ? (value - before) / before * 100 : value - before, before ? '%' : unit ? ' ' + unit : '',
        false, field === 'load' || field === 'kcal');
    return [`<article class="card metric progress-tile"><small>${label}</small><strong>${unitLabel(digits(value), unit)}</strong>
      ${field === 'count' ? `<small>из ${period.duration * weeklyGoal} по ориентиру</small>` : ''}
      ${spark([points])}<div class="progress-tile-note">${change}</div></article>`];
  }).join('')}</div>`;
}

const recordText = ({ key, next }: RecordEvent) => recordValue(key, next);
function findingText(finding: ProgressFinding, name: (id: string) => string) {
  switch (finding.kind) {
    case 'strength': return `${name(finding.id)} · +${digits(finding.gain)} кг за период`;
    case 'records': return `Рекорды · ${finding.count} · последний: ${name(finding.latest.exercise)}, ${recordText(finding.latest)}`;
    case 'muscles': return `Добавь подходы: ${finding.codes.map(code => muscles[code] ?? code).join(', ')} · меньше ${muscleGuide.low} на силовой неделе`;
    case 'cardio': return `Кардио · ${digits(Math.round(finding.share * 100))}% нагрузки за неделю, ${finding.count} из ${finding.total} тренировок`;
    case 'streak': return `Серия · ${finding.count} нед. подряд по ${weeklyGoal} тренировки`;
  }
}

function weekChart(weeks: ProgressWeek[], previousWeeks: ProgressWeek[]) {
  if (!weeks.some(week => week.entries.length)) return empty('первой завершённой тренировки');
  const field = weeks.some(w => w.total.load !== null) ? 'load' : 'weight';
  const unit = field === 'load' ? 'TL' : 'кг';
  const rolling = rollingLoad([...previousWeeks, ...weeks], field).slice(-weeks.length);
  const max = Math.max(1, ...weeks.map(week => week.total[field] ?? 0), ...rolling.map(value => value ?? 0));
  const selected = weeks.find(week => dayKey(week.date) === progressState.selectedWeek) ?? weeks.at(-1)!;
  const points = rolling.flatMap((v, i) => v === null ? [] : [`${i * 48 + 24},${92 - v / max * 82}`]).join(' ');
  return `<div class="card"><p class="progress-legend"><span><i class="legend-strength"></i> Силовая</span>
      <span><i class="legend-cardio"></i> Кардио</span><span><i class="legend-line"></i> Среднее за 4 недели</span></p>
    <div class="progress-scroll progress-week-scroll" data-progress-scroll="week-${weeks.length}" tabindex="0" aria-label="График недель, прокрути для просмотра">
      <div class="week-bars progress-weeks" style="--weeks:${weeks.length}">
      ${weeks.map(week => {
        const active = week === selected;
        const key = dayKey(week.date);
        const value = week.total[field];
        return `<button class="day" type="button" data-action="progress-select-week" data-id="${key}" aria-pressed="${active}"
          aria-label="${periodText(week.date)}: ${value === null && week.entries.length ? 'без замера' : `${digits(value ?? 0)} ${unit}`}, ${week.total.count} из ${weeklyGoal}">
          <span class="progress-week-stack">
            <i class="legend-cardio" style="height:${(week.cardio[field] ?? 0) / max * 90}%"></i>
            <i class="legend-strength" style="height:${(week.strength[field] ?? 0) / max * 90}%"></i></span>
          <small>${week.date.getDate()}.${String(week.date.getMonth() + 1).padStart(2, '0')}</small>
          <span class="progress-dots" aria-hidden="true">${Array.from({ length: weeklyGoal }, (_, i) => `<i class="${i < week.total.count ? 'filled' : ''}"></i>`).join('')}</span>
          <b>${week.total.count}/${weeklyGoal}</b></button>`;
      }).join('')}
      <svg class="progress-average" viewBox="0 0 ${weeks.length * 48} 92" preserveAspectRatio="none" aria-hidden="true"><polyline points="${points}"/></svg>
      </div></div>
    <p class="progress-week-label" aria-live="polite"><strong>${periodText(selected.date)}</strong><small>${selected.total.count} из ${weeklyGoal} · ${selected.total[field] === null
      ? selected.entries.length ? 'без замера' : `0 ${unit}` : `${digits(selected.total[field]!)} ${unit}`}${field === 'load' && selected.total.load !== null
      ? ` · силовая ${digits(selected.strength.load ?? 0)} / кардио ${digits(selected.cardio.load ?? 0)} TL` : ''}</small></p></div>`;
}

function exerciseCards(exercises: StrengthProgress[], records: RecordEvent[], name: (id: string) => string) {
  if (!exercises.length) return empty('первого выполненного силового подхода');
  const ids = new Set(records.map(e => e.exercise));
  const trophy = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M7 3h10v6a5 5 0 0 1-10 0V3zm10 2h3v2a4 4 0 0 1-3 4M7 5H4v2a4 4 0 0 0 3 4m5 3v6m-4 0h8"/></svg>';
  return `<div class="progress-grid progress-lifts">${exercises.map(({ id, rows, latest, body, series, estimates }) => {
    const value = body ? digits(latest.best.reps) : `${['pull_up', 'dip'].includes(id) ? '+' : ''}${digits(latest.best.weight)}`;
    const unit = body ? 'повт.' : `кг${['pull_up', 'dip'].includes(id) ? ` × ${digits(latest.best.reps)}` : ''}`;
    const change = series.length > 1 ? badge(series.at(-1)!.value - series[0].value, body ? ' повт.' : ' кг') : '<small>Одна запись</small>';
    const charts: Series[] = body ? [{ name: 'Повторы', points: series }]
      : [{ name: 'Лучший вес', points: series }, { name: 'Максимум по Эпли', points: estimates }];
    return `<details class="card progress-lift" name="progress-lift"><summary aria-label="${html(name(id))} · подробный график">
      <div class="metric"><span class="progress-lift-name">${html(name(id))}</span><strong>${unitLabel(value, unit)}</strong>
      ${spark([series, estimates])}<div class="progress-tile-note">${change}${ids.has(id) ? `<span class="progress-trophy" role="img" aria-label="Рекорд за период">${trophy}</span>` : ''}</div></div></summary>
      <div class="progress-lift-details">${chart(body ? 'Повторы с собственным весом' : 'Рабочий вес и максимум, кг', charts)}${recentTable(rows)}</div></details>`;
  }).join('')}</div>`;
}

function balances(week: Date, load: Record<string, number>, active: string[], earliest: Date) {
  const map = Object.entries(load).filter(([code]) => muscles[code]).sort((a, b) => b[1] - a[1]);
  const all = Object.keys(muscles).sort((a, b) => (load[b] ?? 0) - (load[a] ?? 0));
  const top = progressState.muscles ? all : map.slice(0, 8).map(([code]) => code);
  const below = active.filter(code => (load[code] ?? 0) < muscleGuide.low);
  const above = all.filter(code => load[code] > muscleGuide.to);
  const scale = Math.max(25, ...Object.values(load));
  const limit = progressState.weekOffset === 0;
  return `<div class="stepper"><button type="button" data-action="progress-week" data-id="-1" aria-label="Назад · неделя"${week <= earliest ? ' disabled' : ''}>${icon('prev')}</button>
      <strong>${periodText(week)}</strong><button type="button" data-action="progress-week" data-id="1" aria-label="Вперёд · неделя"${limit ? ' disabled' : ''}>${icon('next')}</button></div>
    ${map.length ? `<div class="card progress-muscles">${BodyMap(Object.fromEntries(map.map(([key, n]) => [key, Math.min(1, n / muscleGuide.to)])))}
      <p class="muted"><small>Ориентир · ${muscleGuide.from}–${muscleGuide.to} подходов за неделю</small></p>
      ${top.map(code => `<div class="muscle-row"><span>${html(muscles[code])}</span><strong>${digits(load[code] ?? 0)}</strong>
        <span class="progress-muscle-track" aria-hidden="true"><i class="guide" style="left:${muscleGuide.from / scale * 100}%;width:${(muscleGuide.to - muscleGuide.from) / scale * 100}%"></i>
        <i class="observed" style="width:${(load[code] ?? 0) / scale * 100}%"></i></span></div>`).join('')}
      ${above.length ? `<p class="chips"><strong>Перебор</strong>${above.map(code => `<span>${html(muscles[code])}</span>`).join('')}</p>` : ''}
      ${below.length ? `<p class="chips"><strong>Недобор</strong>${below.map(code => `<span>${html(muscles[code])}</span>`).join('')}</p>` : ''}
      ${all.length > 8 ? `<button type="button" class="progress-more" data-action="progress-muscles" aria-expanded="${progressState.muscles}">${progressState.muscles ? 'Первые 8' : 'Все мышцы'}</button>` : ''}
      </div>` : empty('силовой тренировки на этой неделе')}`;
}

const addedWeight = ['pull_up', 'dip', 'hanging_knee_raise', 'assisted_pull_up'];
function recordFeed(records: ReturnType<typeof recordEvents>, name: (id: string) => string) {
  if (!records.events.length && !records.current.size) return empty('первого подхода с весом');
  const events = progressState.records ? records.events : records.events.slice(0, 5);
  const best = baseExercises.flatMap(id => {
    const result = records.current.get(id);
    // Для подтягиваний и брусьев вес — добавочный: показываем «+2,5 кг», расчёт по Эпли для него не имеет смысла.
    const added = addedWeight.includes(id);
    return result?.weight ? [`<tr><th scope="row">${html(name(id))}</th><td>${added ? '+' : ''}${recordValue('weight', result.weight)}</td>
      <td>${result.estimated && !added ? recordValue('estimated', result.estimated) : '—'}</td></tr>`] : [];
  });
  return `${events.length ? `<div class="card"><ol class="progress-records">${events.map(event =>
    `<li><time>${dateShort.format(event.next.date)}</time><div><strong>${html(name(event.exercise))}</strong>
      <small>${recordLabels[event.key]} · ${event.old ? `${recordValue(event.key, event.old)} → ` : ''}${recordText(event)}</small></div></li>`).join('')}</ol>
    ${records.events.length > 5 ? `<button class="progress-more" type="button" data-action="progress-records" aria-expanded="${progressState.records}">${progressState.records ? 'Последние 5' : 'Показать все'}</button>` : ''}</div>`
    : '<p class="muted progress-empty">Появится после нового рекорда.</p>'}
    ${best.length ? `<div class="card"><h3>Лучшие в базовых</h3><table class="stats-table"><thead><tr><th>Упражнение</th><th>Вес</th><th>Эпли</th></tr></thead>
      <tbody>${best.join('')}</tbody></table></div>` : ''}`;
}

function pulseChart(weeks: ProgressWeek[]) {
  if (!weeks.some(w => w.zones || w.heart !== null)) return empty('импорта пульса из Mi Fitness');
  const hearts = weeks.flatMap(w => w.heart === null ? [] : [w.heart]);
  const low = Math.floor((Math.min(100, ...hearts) - 5) / 10) * 10;
  const high = Math.ceil((Math.max(150, ...hearts) + 5) / 10) * 10;
  return `<div class="card progress-pulse"><h3>Пульсовые зоны</h3><p class="muted"><small>Доля времени · точки — средний пульс (${low}–${high} уд/мин)</small></p>
  <div class="progress-scroll" data-progress-scroll="pulse-${weeks.length}" tabindex="0" aria-label="Пульс по неделям">
    <div class="progress-pulse-weeks" style="--weeks:${weeks.length}">${weeks.map(w =>
      `<div class="progress-pulse-week" role="img" aria-label="${periodText(w.date)}${w.heart === null ? '' : `, средний пульс ${digits(w.heart)}`}
      ${w.zones?.map((value, i) => `, ${zoneLabels[i]} ${Math.round(value * 100)}%`).join('') ?? ''}">
      <div class="progress-pulse-column">${w.zones ? `<div class="zone-bar">${w.zones.map((v, i) => v ? `<span class="z${i + 1}" style="flex:${v}"></span>` : '').join('')}</div>` : ''}
      ${w.heart === null ? '' : `<i class="progress-heart" style="bottom:${(w.heart - low) / (high - low) * 100}%"></i>`}</div>
      <small>${w.date.getDate()}.${w.date.getMonth() + 1}</small></div>`).join('')}</div></div>
    <p class="progress-legend">${zoneLabels.map((label, i) => `<span><i class="z${i + 1}"></i> ${label}</span>`).join('')}</p></div>`;
}

function cardioCards(entries: ReturnType<typeof cardioProgress>) {
  return entries.length ? `<div class="progress-grid">${entries.map(item => {
    const format = item.inverse ? clockLabel : digits;
    const change = item.series.length > 1
      ? badge(item.latest - item.series[0].value, item.unit ? ' ' + item.unit : '', item.inverse, false, format) : '<small>Одна запись</small>';
    return `<article class="card metric progress-tile"><small>${item.label}</small><strong>${unitLabel(format(item.latest), item.unit)}</strong>
      ${spark([item.series], item.inverse)}<small>Лучшее · ${format(item.best)} ${item.unit}</small>
      <div class="progress-tile-note">${change}</div></article>`;
  }).join('')}</div>` : empty('кардио с записанными показателями');
}

function heatmap(calendar: ReturnType<typeof progressCalendar>, today: Date) {
  if (!calendar.days.some(day => day.sessions.length)) return empty('первой завершённой тренировки');
  const picked = calendar.days.find(day => day.key === progressState.day);
  return `<div class="card"><p class="muted"><small>12 недель · ${calendar.unit} · листай по горизонтали</small></p>
    <div class="progress-heat-layout"><div class="progress-heat-labels" aria-hidden="true">${weekdays.map(day => `<small>${day}</small>`).join('')}</div>
    <div class="progress-scroll progress-heat-scroll" data-progress-scroll="heat" tabindex="0" aria-label="Календарь на 12 недель">
      <div class="progress-heat-grid">${calendar.days.map(({ date, key, sessions, kind, value }) => {
        const className = `progress-heat-day ${kind}${key === dayKey(today) ? ' today' : ''}`;
        const desc = `${dateLabel(+date)} · ${sessions.length ? sessions.map(s => s.plan.type === 'strength' ? 'силовая' : 'кардио').join(', ') : 'без тренировки'}${value === null || !sessions.length ? '' : ` · ${digits(value)} ${calendar.unit}`}`;
        const label = `class="${className}" aria-label="${desc}" title="${desc}" style="--intensity:${Math.round(45 + 55 * (value ?? 0) / calendar.max)}%"`;
        const cell = `<span>${date.getDate()}</span>`;
        if (!sessions.length) return `<div ${label}>${cell}</div>`;
        if (sessions.length === 1) return `<a ${label} href="#report/${html(sessions[0].id)}">${cell}</a>`;
        return `<button ${label} type="button" data-action="progress-day" data-id="${key}" aria-pressed="${picked?.key === key}">${cell}</button>`;
      }).join('')}</div></div></div>
    <p class="progress-legend"><span><i class="legend-strength"></i> Силовая</span><span><i class="legend-cardio"></i> Кардио</span></p>
    ${picked?.sessions.map(s => `<a class="record" href="#report/${html(s.id)}">${html(s.plan.title)}${icon('next')}</a>`).join('') ?? ''}</div>`;
}

export function progressPage(sessions: Session[], lookup: (id: string) => Exercise | undefined, name: (id: string) => string) {
  const history = completed(sessions);
  const today = new Date();
  const period = progressPeriod(history, today, progressState.period);
  const weeks = progressWeeks(period.current, period.start, period.duration);
  const week = weeks[Math.max(0, weeks.length - 1 + progressState.weekOffset)];
  const exercised = progressStrength(period.current);
  const latestDay = addDays(today, 1);
  latestDay.setHours(0, 0, 0, 0);
  const record = recordEvents(history.filter(s => s.finished < +latestDay), period.start);
  const active = workedMuscles(period.current, lookup).filter(code => muscles[code]);
  const load = muscleLoad(week.entries, lookup);
  const previousWeeks = progressWeeks(history, addDays(period.start, -21), 3)
    .filter(w => history.length && +addDays(w.date, 7) > history[0].finished);
  const recentStrength = Object.keys(load).length ? load : [...weeks].reverse()
    .map(w => muscleLoad(w.entries, lookup)).find(values => Object.keys(values).length);
  const findings = progressFindings(weeks, exercised, record.events, recentStrength ?? {}, recentStrength ? active : []);
  const findingIcons = { strength: '↑', records: '✦', muscles: '!', cardio: '●', streak: '✓' };
  const cardio = cardioProgress(period.current);
  return `<div class="progress-page"><h1>Прогресс</h1>
    <div class="period progress-period" role="group" aria-label="Период">${periods.map(([value, label]) =>
      `<button type="button" data-action="progress-period" data-id="${value}" aria-pressed="${value === progressState.period}">${label}</button>`).join('')}</div>
    ${section('Главное за период', overview(weeks, period))}
    ${section('Выводы', findings.length ? `<ul class="card progress-findings">${findings.map(f => `<li class="${f.kind}"><b aria-hidden="true">${findingIcons[f.kind]}</b><span>${html(findingText(f, name))}</span></li>`).join('')}</ul>` : empty('накопления данных о тренировках'))}
    ${section('Неделя за неделей', weekChart(weeks, previousWeeks))}
    ${section('Силовые упражнения', exerciseCards(exercised, record.events, name))}
    ${section('Баланс мышц', period.current.length ? balances(week.date, load, active, period.start) : empty('первой силовой тренировки'))}
    ${section('Рекорды', recordFeed({ ...record, current: exerciseRecords(period.current) }, name))}
    ${section('Кардио', cardioCards(cardio) + pulseChart(weeks))}
    ${section('Календарь', heatmap(progressCalendar(period.current, today), today))}
  </div>`;
}
