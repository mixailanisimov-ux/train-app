import { describe, expect, test } from 'vitest';
import { parseMatrix, parseMiFitness, parseZones, votePasses } from '../src/ocr';

// Распознанный текст реальных экранов 5 декабря (имя убрано).
const rowerLcd = '| a\n|\n01:58\nи | |\n. И Pause\n\\ 1104m 05:10\n: 190 27pm\n128 Б4 cal\n';
const miHeader = `Произвольная
активность
05.12.2026, 14:00
Mi Fitness
1012 :
KKan
01 :49:08 118 ккал 131вРм
Время Всего ккал С) Средн. пульс
@ Пульс, ВРМ
131 161
ВРМ Макс. пульс
© Тренировочный эффект ©
3.4 0.3
Улучшение “RT нагрузк:
Аэробный Анаэробный
124+. 23.
Тренировочная нагрузка Большой Восстановление`;
const miZones = '210\n\n150\n\n90\n\n30\n\n01:49:08\n\n00:03:54\n\n01:06:09\n\n00:35:32\n\n00:03:18\n\n00:00:00\n';

describe('Matrix rower console (small LCD)', () => {
  test('time is not glued to the watts on the next line', () => {
    expect(parseMatrix('rower', rowerLcd)).toEqual({
      distance_m: '1104', duration_min: '05:10', pace_500m: '2:20', stroke_rate_spm: '27',
    });
  });
  test('kcal glued to a letter is skipped, a clean one is kept', () => {
    expect(parseMatrix('rower', '1104m 05:10\n128 64 cal').kcal).toBe('64');
  });
});

describe('Mi Fitness «Произвольная активность»', () => {
  test('active kcal with «ккал» read as latin, load with junk after it', () => {
    const out = parseMiFitness(miHeader);
    expect(out).toMatchObject({ duration: '01:49:08', kcal_active: '1012', hr_avg: '131', hr_max: '161',
      te_aerobic: '3.4', te_anaerobic: '0.3', load: '124', recovery_h: '23' });
    // «1183ккал» потеряло цифру — меньше активных, поэтому поле пустое.
    expect(out.kcal_total).toBeUndefined();
  });
  test('active kcal with a stray letter from the icon next to it', () => {
    const text = 'Произвольная\nактивность\n07.12.2026, 13:57\nMi Fitness\n843 ы\nккал\n01:28:05 985 ккал 1368prM\nВремя Всего ккал С) Средн. пульс';
    expect(parseMiFitness(text)).toMatchObject({ kcal_active: '843', kcal_total: '985', duration: '01:28:05' });
  });
  test('zone with zero time still counts', () => {
    expect(parseZones(miZones, '01:49:08')).toEqual({ zone_light: '00:03:54', zone_fatburn: '01:06:09',
      zone_aerobic: '00:35:32', zone_anaerobic: '00:03:18', zone_vo2max: '00:00:00' });
  });
  test('majority vote across scales', () => {
    expect(votePasses([{ hr_avg: '151', kcal_total: '939' }, { hr_avg: '131', kcal_total: '959' }, { hr_avg: '131', kcal_total: '939' }]))
      .toEqual({ hr_avg: '131', kcal_total: '939' });
    expect(votePasses([{ hr_avg: '140' }, { hr_avg: '145' }])).toEqual({ hr_avg: '140' });
  });
});
