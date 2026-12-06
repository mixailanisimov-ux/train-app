import { blockRoleLabels, createBlockLog } from './types.js';
import type { BlockRole, Cardio, Metric, Session } from './types.js';

export const cardioMachines = {
  treadmill: { label: 'Дорожка', fields: ['duration_min', 'distance_km', 'avg_speed_kmh', 'avg_incline_pct', 'kcal'] },
  rower: { label: 'Гребля', fields: ['duration_min', 'distance_m', 'pace_500m', 'stroke_rate_spm', 'kcal'] },
  elliptical: { label: 'Эллипс', fields: ['duration_min', 'distance_km', 'kcal', 'avg_watts'] },
  ski_erg: { label: 'Лыжный', fields: ['duration_min', 'distance_m', 'kcal'] },
  air_bike: { label: 'Велосипед', fields: ['duration_min', 'kcal', 'avg_watts'] },
} satisfies Record<string, { label: string; fields: Metric[] }>;

export type CardioMachine = keyof typeof cardioMachines;

export function addCardioBlock(session: Session, role: BlockRole, machine: CardioMachine) {
  if (session.finished !== null) return;
  const { exercises } = session.plan;
  let index = exercises.length;
  if (role === 'warmup') {
    index = 0;
    const first = exercises[0];
    if (session.plan.type === 'strength' && first && !first.role && !('sets' in first)) index++;
    while (exercises[index]?.role === 'warmup') index++;
  }
  const block: Cardio = {
    exercise_id: machine, role, added: true, duration_min: 5,
    target: blockRoleLabels[role], log_fields: [...cardioMachines[machine].fields],
  };
  exercises.splice(index, 0, block);
  session.blocks.splice(index, 0, createBlockLog(block));
  return index;
}

export function removeCardioBlock(session: Session, index: number) {
  const block = session.plan.exercises[index];
  if (session.finished !== null || !block || !('added' in block) || !block.added) return false;
  session.plan.exercises.splice(index, 1);
  session.blocks.splice(index, 1);
  return true;
}
