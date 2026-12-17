import { describe, expect, test } from 'vitest';
import { pulseCandidates, preferThrees, checkRowerDistance, parseMatrix, parseMiFitness, parseZones, votePasses } from '../src/ocr';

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
  test('distance without «m»: «1202 05:09»', () => {
    expect(parseMatrix('rower', '| 01:51\n1202 05:09\n| 2224 30spm |\n- | 149 75 cal')).toMatchObject({ distance_m: '1202', duration_min: '05:09', pace_500m: '2:09', stroke_rate_spm: '30', kcal: '75' });
  });
  test('«m» after the distance read as «г»', () => {
    expect(parseMatrix('rower', '|| Pause\nE 1181г 05:10\n| 210 Берг |\n132 73 са! |')).toMatchObject({ distance_m: '1181', duration_min: '05:10', pace_500m: '2:11', kcal: '73' });
  });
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
  test('training load split by a space, «ч» read as «y»', () => {
    expect(parseMiFitness('Аэробный Анаэробный\n1 31 TL 32 y\nТренировочная нагрузка Большой Восстановление')).toMatchObject({ load: '131', recovery_h: '32' });
    expect(parseMiFitness('Аэробный Анаэробный\n124+. 23.\nТренировочная нагрузка Большой Восстановление')).toMatchObject({ load: '124', recovery_h: '23' });
  });
  test('pulse from header and pulse block, zone time with a space inside', () => {
    expect(pulseCandidates('885 :\nккал\n01:30:24 1029 ккал 158вРМ\nВремя Всего ккал\n© Пульс, ВРМ\n138 172\nBPM Макс. пульс')).toEqual(['158', '138']);
    expect(parseZones('01:30:24\n00:06:38\n00:35:18\n00:20:22\n00:2 7:34\n00:00:09\n', '01:30:24')).toEqual({ zone_light: '00:06:38', zone_fatburn: '00:35:18', zone_aerobic: '00:20:22', zone_anaerobic: '00:27:34', zone_vo2max: '00:00:09' });
  });
  test('3 misread as 5: the variant with 3 wins', () => {
    expect(preferThrees(['158', '158', '158', '138', '138'])).toEqual(['138', '138']);
    expect(preferThrees(['136', '156', '156'])).toEqual(['136']);
    expect(preferThrees(['140', '145'])).toEqual(['140', '145']);
  });
  test('active kcal without «ккал» right after «Mi Fitness»', () => {
    expect(parseMiFitness('02.12.2026, 12:44\nMi Fitness\n729 „.. ®\n01:11:42 851 ккал 158 вРМ\nВремя Всего ккал')).toMatchObject({ kcal_active: '729', kcal_total: '851' });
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

describe('Rower distance checked against calories', () => {
  test('pace is computed when the screen gave only distance and time', () => {
    expect(checkRowerDistance({ distance_m: '1202', duration_min: '05:09' }).pace_500m).toBe('2:09');
  });
  test('misread 2206 m with 149 kcal in 10:10 is dropped, real ones pass', () => {
    expect(checkRowerDistance({ distance_m: '2206', duration_min: '10:10', pace_500m: '2:18', kcal: '149' })).toEqual({ duration_min: '10:10', kcal: '149' });
    expect(checkRowerDistance({ distance_m: '2206', duration_min: '10:10', kcal: '149' }, [{ distance_m: '2386' }])).toMatchObject({ distance_m: '2386', pace_500m: '2:08' });
    for (const [d, t, k] of [[2386, '10:10', 149], [2316, '10:10', 141], [1104, '05:10', 64], [1181, '05:10', 73], [2149, '10:10', 126]] as const)
      expect(checkRowerDistance({ distance_m: String(d), duration_min: t, kcal: String(k) }).distance_m).toBe(String(d));
  });
});

describe('Treadmill «Результаты» screen', () => {
  test('one row of values with a dot instead of a colon and junk after the time', () => {
    expect(parseMatrix('treadmill', 'общая длительность общее расстояние\n5.03 Г 0.45 5.4 0.9 23\nминуты км км/ч % ккал'))
      .toEqual({ duration_min: '5:03', distance_km: '0.45', avg_speed_kmh: '5.4', avg_incline_pct: '0.9', kcal: '23' });
  });
});
