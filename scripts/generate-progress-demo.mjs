import { readFileSync, writeFileSync } from 'node:fs';

const sample = JSON.parse(readFileSync(new URL('../tests/fixtures/history-sample.json', import.meta.url), 'utf8'));
const templates = ['2026-11-25-t2', '2026-11-23-cardio', '2026-11-28-t3'].map(id => sample.sessions.find(session => session.id === id));
const firstMonday = Date.UTC(2026, 8, 14, 8);
const day = 86_400_000;
const offsets = [0, 2, 5];
const sessions = [];
for (let week = 0; week < 12; week += 1) {
  if (week === 3 || week === 8) continue;
  const gains = [0, 1, 2, 0, 3, 2, 4, 5, 0, 4, 5, 6];
  for (const [slot, template] of templates.entries()) {
    const session = structuredClone(template);
    session.started = firstMonday + (week * 7 + offsets[slot]) * day;
    session.finished = session.started + (template.finished - template.started);
    const date = new Date(session.started).toISOString().slice(0, 10);
    session.id = session.plan.id = `demo-progress-${date}`;
    session.plan.date = date;
    session.plan.title = slot === 1 ? 'Демо · кардио и выносливость' : slot === 0 ? 'Демо · грудь, спина, плечи' : 'Демо · присед, жим, подтягивания';
    session.plan.notes = 'Синтетические демо-данные для проверки экрана «Прогресс».';
    session.note = 'Демо-данные. Эта тренировка сгенерирована.';
    const extra = gains[week];
    session.plan.exercises.forEach((block, i) => {
      const log = session.blocks[i];
      log.photos = [];
      log.note = '';
      if ('sets' in block) {
        const light = /dumbbell|curl|raise/.test(block.exercise_id);
        for (const set of log.sets) {
          if (!set.done) continue;
          const weight = Number(set.weight.replace(',', '.'));
          if (weight > 0) set.weight = String(Math.round((weight + extra * (light ? .5 : 2.5)) * 10) / 10);
          else if (set.reps) set.reps = String(Number(set.reps) + Math.floor(extra / 2));
        }
      } else if (slot === 1 && block.exercise_id === 'rower') {
        const pace = 146 - extra * 3 - (week % 2);
        log.cardio.pace_500m = `${Math.floor(pace / 60)}:${String(pace % 60).padStart(2, '0')}`;
        log.cardio.distance_m = String(2110 + extra * 38);
        log.cardio.watts = String(120 + extra * 9);
      } else if (slot === 1 && block.exercise_id === 'treadmill') {
        log.cardio.avg_speed_kmh = (7.5 + extra * .4).toFixed(1);
        log.cardio.distance_km = (3.2 + extra * .16).toFixed(2);
      }
    });
    const values = session.band.values;
    values.load = String(Number(values.load) + extra * 5 + (slot === 1 ? 35 : 0));
    values.kcal_active = String(Number(values.kcal_active) + extra * 14);
    values.kcal_total = String(Number(values.kcal_total) + extra * 14);
    values.hr_avg = String(Number(values.hr_avg) - Math.floor(extra / 2) + (week % 3));
    const parts = values.zone_fatburn.split(':').map(Number);
    const seconds = parts.reduce((total, part) => total * 60 + part, 0) + extra * 60;
    values.zone_fatburn = `00:${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    session.band.photo = null;
    sessions.push(session);
  }
}
writeFileSync(new URL('../tests/fixtures/progress-demo.json', import.meta.url), JSON.stringify({ version: 1, sessions }) + '\n');
