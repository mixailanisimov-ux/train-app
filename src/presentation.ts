import type { Exercise, FigurePose, Session } from './types.js';
import { blockRoleLabels, metrics } from './types.js';
import { durationMinutes } from './insights.js';
import { blockVolume, dayKey, recordLabels, sessionRecords } from './statistics.js';
import type { Records } from './statistics.js';
export const html = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);

export const muscles: Record<string, string> = {
  chest:'Грудь', upper_chest:'Верх груди', lats:'Широчайшие', mid_back:'Середина спины',
  lower_back:'Поясница', front_delts:'Передние дельты', side_delts:'Средние дельты',
  rear_delts:'Задние дельты', biceps:'Бицепсы', triceps:'Трицепсы', forearms:'Предплечья',
  abs:'Пресс', quads:'Квадрицепсы', hamstrings:'Задняя поверхность бедра', glutes:'Ягодицы', calves:'Икры',
};
export const formattedDate = (date: string) =>
  new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(date + 'T12:00:00'));
export const amount = (value: string) => Number(value.replace(',', '.'));
export const ru = (value: string | number) => String(value).replace('.', ',');
export const list = (values: string[]) => '<ul>' + values.map(value => '<li>' + html(value) + '</li>').join('') + '</ul>';

export function exerciseMedia(exercise: Exercise | undefined, key: string) {
  const diagram = figure(exercise, key);
  if (!exercise?.illustration) return diagram;
  return `<div class="exercise-media">
    <img src="./exercises/${html(exercise.illustration)}" alt="Иллюстрация: ${html(exercise.name)}" loading="lazy" decoding="async">
    ${diagram}
  </div>`;
}

export function figure(exercise: Exercise | undefined, key: string) {
  const fig = exercise?.figure;
  if (!fig) return '';
  const pose = (p: FigurePose, kind: string) => `<g class="${kind}"><circle cx="${p.head[0]}" cy="${p.head[1]}" r="8"/>${p.lines.map(line =>
    `<polyline points="${line.join(' ')}"/>`).join('')}${(p.plates ?? []).map(([x,y]) =>
    `<circle cx="${x}" cy="${y}" r="8"/>`).join('')}${[...(p.dumbbells ?? []).map(x => [...x, 18, 7]),
    ...(p.dumbbells_vertical ?? []).map(x => [...x, 7, 18])].map(([x,y,w,h]) =>
    `<rect x="${x-w/2}" y="${y-h/2}" width="${w}" height="${h}" rx="2"/>`).join('')}${(p.cables ?? []).map(cable =>
    `<polyline class="cable" points="${cable.join(' ')}"/>`).join('')}</g>`;
  return `<figure class="motion">
    <svg viewBox="0 0 200 150" role="img" aria-label="Схема упражнения: ${html(exercise?.name)}">
    <defs><marker id="arrow-${key}" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto"><path d="M0 0 L7 3.5 L0 7 Z" class="arrow-head"/></marker></defs>
    <path class="floor" d="M14 137H186"/>${fig.equipment_svg ?? ''}
    ${fig.start ? pose(fig.start, 'start') : ''}${pose(fig.end, 'end')}
    ${(fig.arrows ?? []).map(([a,b,c,d]) => `<path class="motion-arrow" d="M${a} ${b}L${c} ${d}" marker-end="url(#arrow-${key})"/>`).join('')}
    </svg>${fig.start ? '<figcaption><span class="start-key">Старт</span><span>Финиш</span><span class="arrow-key">Движение</span></figcaption>' : ''}
    </figure>`;
}

export function summary(session: Session, history: Session[], name: (id: string) => string) {
  const duration = session.finished !== null && session.plan.exercises.some(block => block.role)
    ? durationMinutes({ ...session, finished: session.finished })
    : Math.max(0, Math.round(((session.finished ?? Date.now()) - session.started) / 60_000));
  const sets = session.blocks.flatMap(block => block.sets.filter(set => set.done));
  const tonnage = Number(session.blocks.reduce((total, block) => total + blockVolume(block), 0).toFixed(2));
  const best = sessionRecords(session, history);
  const lines = [`${session.plan.title} · ${formattedDate(session.finished === null ? session.plan.date : dayKey(new Date(session.finished)))} · ${duration} мин`];
  const records = [...best].flatMap(([id, values]) => Object.entries(values).map(([raw, value]) => {
    const key = raw as keyof Records;
    const result = key === 'reps' ? `${ru(value.weight)} кг × ${value.reps}` : `${ru(Number(value[key].toFixed(1)))} кг`;
    return `${name(id)} · ${recordLabels[key].toLowerCase()} · ${result}`;
  }));
  session.plan.exercises.forEach((block, index) => {
    const log = session.blocks[index];
    const label = name(block.exercise_id);
    let entry = '';
    if ('sets' in block) {
      const completed = log.sets.filter(set => set.done);
      if (completed.length) {
        entry = completed.map(set => set.weight === '' ? set.reps : `${ru(set.weight)}×${set.reps}`).join(', ');
        if (Object.keys(best.get(block.exercise_id) ?? {}).length) entry += ' · личный рекорд';
      }
      entry = `${entry || '—'} (цель ${block.sets}×${block.reps})`;
    } else {
      entry = block.log_fields.filter(field => log.cardio[field]).map(field =>
        `${metrics[field]}: ${ru(log.cardio[field] ?? '')}`).join(', ') || (log.done ? 'Готово' : '—');
    }
    lines.push(`${block.role ? blockRoleLabels[block.role] + ' — ' : ''}${label}: ${entry}${log.note ? ' · ' + log.note : ''}`);
  });
  const band = session.band?.values;
  if (band && Object.values(band).some(Boolean)) {
    const parts = [
      band.duration && `время ${band.duration}`,
      (band.hr_avg || band.hr_max) && `пульс ср. ${band.hr_avg ?? '—'} / макс. ${band.hr_max ?? '—'}`,
      band.kcal_active && `${band.kcal_active} ккал активных${band.kcal_total ? ` (${band.kcal_total} всего)` : ''}`,
      [band.zone_light, band.zone_fatburn, band.zone_aerobic, band.zone_anaerobic, band.zone_vo2max].some(Boolean) &&
        `зоны: лёгкая ${band.zone_light ?? '—'}, жиросжигание ${band.zone_fatburn ?? '—'}, аэробная ${band.zone_aerobic ?? '—'}, анаэробная ${band.zone_anaerobic ?? '—'}, МПК ${band.zone_vo2max ?? '—'}`,
      (band.te_aerobic || band.te_anaerobic) && `эффект ${band.te_aerobic ?? '—'} / ${band.te_anaerobic ?? '—'}`,
      band.load && `нагрузка ${band.load} TL`,
      band.recovery_h && `восстановление ${band.recovery_h} ч`,
    ].filter(Boolean);
    lines.push('Браслет (Mi Fitness): ' + parts.join(', '));
  }
  if (session.note) lines.push('Заметки: ' + session.note);
  return { duration, sets: sets.length, tonnage, records, report: lines.join('\n') };
}
