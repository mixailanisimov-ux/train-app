import { BodyMap } from './body-map.js';
import { icon } from './icons.js';
import { formattedDate, html, muscles } from './presentation.js';
import { addDays, blockVolume, clockLabel, completed, dayKey, exerciseHistory, exerciseRecords, measured,
  muscleLoad, numberFrom, recordLabels, timeSeconds, tonnage, weekSessions, weekStart, weeklyStreak } from './statistics.js';
import type { Completed, Records } from './statistics.js';
import type { Exercise, Session } from './types.js';

export const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const dateShort = new Intl.DateTimeFormat('ru', { day:'numeric', month:'short' });
const monthLabel = new Intl.DateTimeFormat('ru', { month:'long', year:'numeric' });
const format = new Intl.NumberFormat('ru', { maximumFractionDigits: 1 });
export const digits = (n: number) => format.format(n);
export const dateLabel = (timestamp: number) => formattedDate(dayKey(new Date(timestamp)));
export const recordValue = (key: keyof Records, value: NonNullable<Records[keyof Records]>) =>
  key === 'reps' ? `${digits(value.weight)} кг × ${value.reps}` : `${digits(value[key])} кг`;

export const progressState = { exercise: '', period: 'month', weekOffset: 0, monthOffset: 0, day: '' };
const periodOptions = [['month','Месяц'],['quarter','3 месяца'],['all','Всё']];
const dateAt = (date: Date, offset: number) => new Date(date.getFullYear(), date.getMonth() + offset, 1);

function stepper(action: 'week' | 'month', text: string) {
  const unit = action === 'week' ? 'неделя' : 'месяц';
  return `<div class="stepper"><button type="button" data-action="progress-${action}" data-id="-1" aria-label="Назад · ${unit}">${icon('prev')}</button>
    <strong>${html(text)}</strong><button type="button" data-action="progress-${action}" data-id="1" aria-label="Вперёд · ${unit}">${icon('next')}</button></div>`;
}

type Point = { at: number; value: number };
type Series = { name: string; points: Point[] };
function chart(label: string, series: Series[], formatValue = digits, invert = false) {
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

function recordList(sessions: Completed[], name: (id: string) => string) {
  const entries = [...exerciseRecords(sessions)].sort(([a],[b]) => name(a).localeCompare(name(b), 'ru'));
  if (!entries.length) return '<p class="muted">Личных рекордов пока нет.</p>';
  return entries.map(([id, records]) => `<details class="record-group"><summary>${html(name(id))}</summary><dl>
    ${Object.entries(records).map(([raw, value]) => {
      const key = raw as keyof Records;
      return `<div><dt>${recordLabels[key]}</dt><dd><strong>${recordValue(key, value)}</strong><small>${dateLabel(value.date)}</small></dd></div>`;
    }).join('')}</dl></details>`).join('');
}

function calendar(sessions: Completed[], date: Date) {
  const first = dateAt(date, progressState.monthOffset);
  const end = dateAt(date, progressState.monthOffset + 1);
  const lastDay = addDays(end, -1).getDate();
  const offset = (first.getDay() + 6) % 7;
  const byDay = new Map<string, Completed[]>();
  for (const session of sessions) {
    const date = new Date(session.finished);
    if (date >= first && date < end) {
      const key = dayKey(date);
      byDay.set(key, [...(byDay.get(key) ?? []), session]);
    }
  }
  const selected = byDay.get(progressState.day);
  const dots = (records: Completed[]) => `<span class="day-dots" aria-hidden="true">${[...new Set(records.map(s => s.plan.type))].map(type =>
    `<i class="day-dot ${type}"></i>`).join('')}</span>`;
  return `${stepper('month', monthLabel.format(first))}<div class="calendar">
    ${weekdays.map(day => `<span class="calendar-label">${day}</span>`).join('')}${'<span></span>'.repeat(offset)}
    ${Array.from({length:lastDay}, (_,i) => {
      const day = addDays(first,i), key = dayKey(day), records = byDay.get(key);
      const today = key === dayKey(date) ? ' today' : '';
      if (!records?.length) return `<span class="calendar-day${today}">${i+1}</span>`;
      const title = records.map(s => s.plan.type === 'strength' ? 'силовая' : 'кардио').join(', ');
      return records.length === 1
        ? `<a class="calendar-day${today}" href="#report/${html(records[0].id)}" aria-label="${dateLabel(+day)} · ${title}">${i+1}${dots(records)}</a>`
        : `<button type="button" class="calendar-day${today}" data-action="progress-day" data-id="${key}"
            aria-label="${dateLabel(+day)} · ${title}" aria-pressed="${progressState.day === key}">${i+1}${dots(records)}</button>`;
    }).join('')}</div>
    <p class="calendar-legend"><span><i class="day-dot strength"></i> Силовая</span><span><i class="day-dot cardio"></i> Кардио</span></p>
    ${selected?.length ? selected.map(s => `<a class="record" href="#report/${html(s.id)}">${html(s.plan.title)}</a>`).join('') : ''}`;
}

export function progressPage(sessions: Session[], lookup: (id: string) => Exercise | undefined, name: (id: string) => string) {
  const history = completed(sessions);
  const today = new Date();
  const start = weekStart(today);
  const thisWeek = weekSessions(history,start);
  const weekTotal = tonnage(thisWeek), delta = weekTotal - tonnage(weekSessions(history,addDays(start,-7)));
  const monthCount = history.filter(s => s.finished >= +dateAt(today,0) && s.finished < +dateAt(today,1)).length;
  const streak = weeklyStreak(history, today);
  const exerciseIds = [...new Set(history.flatMap(s => s.plan.exercises.flatMap((b,i) =>
    s.blocks[i].sets.some(set => set.done) ? [b.exercise_id] : [])))].sort((a,b) => name(a).localeCompare(name(b),'ru'));
  const id = exerciseIds.includes(progressState.exercise) ? progressState.exercise : (exerciseIds[0] ?? '');
  const cutoff = progressState.period === 'all' ? 0 : +addDays(today, progressState.period === 'quarter' ? -90 : -30);
  const period = history.filter(s => s.finished >= cutoff);
  const exerciseRows = exerciseHistory(period,id).filter(row => row.blocks.some(b => b.sets.some(set => set.done)));
  const measuredRows = exerciseRows.flatMap(({session,blocks}) => {
    const sets = measured(blocks.flatMap(b => b.sets));
    return sets.length ? [{ at:session.finished, weight:Math.max(...sets.map(s => s.weight)),
      estimated:Math.max(...sets.map(s => s.estimated)), volume:blocks.reduce((sum,b) => sum + blockVolume(b),0) }] : [];
  });
  const week = addDays(start, progressState.weekOffset * 7);
  const load = muscleLoad(weekSessions(history,week),lookup);
  const levels = Object.fromEntries(Object.entries(load).map(([code,sets]) => [code, Math.min(sets/20,1)]));
  const cardio = (id: string, get: (fields: Completed['blocks'][number]['cardio']) => number | null, lower = false): Point[] =>
    exerciseHistory(period,id).flatMap(({session,blocks}) => {
      const values = blocks.filter(b => b.done).map(b => get(b.cardio)).filter((v): v is number => v !== null && v > 0);
      return values.length ? [{ at:session.finished,value: lower ? Math.min(...values) : Math.max(...values) }] : [];
    });
  const distance = (b: Completed['blocks'][number]['cardio']) =>
    numberFrom(b.distance_km) ?? (numberFrom(b.distance_m) === null ? null : numberFrom(b.distance_m)! / 1000);
  const records = recordList(history,name);
  const band = (get: (values: NonNullable<Session['band']>['values']) => number | null): Point[] =>
    period.flatMap(session => {
      const value = session.band ? get(session.band.values) : null;
      return value !== null && value > 0 ? [{ at: session.finished, value }] : [];
    });
  return `<h1>Прогресс</h1><div class="stats-overview"><div><small>Тренировок за месяц</small><strong>${monthCount}</strong></div>
    <div><small>Недель подряд · 3 тренировки</small><strong>${streak}</strong></div>
    <div class="wide"><small>Тоннаж за неделю</small><strong>${digits(weekTotal)} кг</strong>
      <small>${delta > 0 ? '+' : delta < 0 ? '−' : ''}${digits(Math.abs(delta))} кг к прошлой неделе</small></div></div>
    <section class="stats-section" id="exercise-progress"><h2>По упражнению</h2>
    <div class="period" role="group" aria-label="Период">${periodOptions.map(([value,label]) =>
      `<button type="button" data-action="progress-period" data-id="${value}" aria-pressed="${value === progressState.period}">${label}</button>`).join('')}</div>
    ${exerciseIds.length ? `<label class="field"><span>Упражнение</span><select id="progress-exercise">
      ${exerciseIds.map(ex => `<option value="${html(ex)}"${ex === id ? ' selected' : ''}>${html(name(ex))}</option>`).join('')}</select></label>`
      : '<p class="muted">Заверши тренировку, чтобы увидеть здесь показатели.</p>'}
    ${exerciseRows.length ? `${chart('Вес и расчётный максимум, кг', [
      {name:'Максимальный вес',points:measuredRows.map(p => ({at:p.at,value:p.weight}))},
      {name:'Расчётный максимум',points:measuredRows.map(p => ({at:p.at,value:p.estimated}))},
    ])}${chart('Тоннаж по тренировкам, кг',[{name:'Тоннаж',points:measuredRows.map(p => ({at:p.at,value:p.volume}))}])}
    ${recentTable(exerciseRows)}` : exerciseIds.length ? '<p class="muted">За этот период подходов пока нет.</p>' : ''}</section>
    <section class="stats-section"><h2>Нагрузка по мышцам</h2>
    ${stepper('week', `${dateShort.format(week)} – ${dateShort.format(addDays(week,6))}`)}
    <div class="muscle-overview">${BodyMap(levels)}
      <div><p class="muted">Ориентир · 10–20 рабочих подходов в неделю.</p>
      ${Object.entries(muscles).map(([key,label]) => `<div class="muscle-row"><span>${html(label)}</span><strong>${digits(load[key] ?? 0)}</strong>
        <meter min="0" max="20" value="${Math.min(load[key] ?? 0,20)}" aria-label="${html(label)}"></meter></div>`).join('')}</div></div></section>
    <section class="stats-section"><h2>Личные рекорды</h2>${records}</section>
    <section class="stats-section"><h2>Календарь</h2>${calendar(history,today)}</section>
    <section class="stats-section"><h2>Кардио</h2><p class="muted">${periodOptions.find(([key]) => key === progressState.period)?.[1]}</p>
    ${chart('Гребля · темп на 500 м',[{name:'Темп',points:cardio('rower', b => timeSeconds(b.pace_500m),true)}],clockLabel,true)}
    ${chart('Дорожка · средняя скорость, км/ч',[{name:'Скорость',points:cardio('treadmill', b => numberFrom(b.avg_speed_kmh))}])}
    ${chart('Дистанция, км',[{name:'Дорожка',points:cardio('treadmill',distance)},{name:'Гребля',points:cardio('rower',distance)}])}
    ${chart('Гребля · средняя мощность, Вт',[{name:'Мощность',points:cardio('rower', b => numberFrom(b.avg_watts))}])}
    ${chart('Гребля · мощность с экрана, Вт',[{name:'Мощность',points:cardio('rower', b => numberFrom(b.watts))}])}</section>
    <section class="stats-section"><h2>Пульс и калории</h2><p class="muted">По скриншотам Mi Fitness</p>
    ${chart('Пульс, уд/мин',[{name:'Средний',points:band(b => numberFrom(b.hr_avg))},{name:'Максимальный',points:band(b => numberFrom(b.hr_max))}])}
    ${chart('Активные калории, ккал',[{name:'Ккал',points:band(b => numberFrom(b.kcal_active))}])}
    ${chart('Тренировочная нагрузка, TL',[{name:'Нагрузка',points:band(b => numberFrom(b.load))}])}</section>`;
}
