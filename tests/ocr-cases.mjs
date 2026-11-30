export const treadmill = {
  raw: 'Результаты\n23:23 3.48 9.0 0.9 270\nминуты км км/ч % ккал',
  output: { duration_min: '23:23', distance_km: '3.48', avg_speed_kmh: '9.0', avg_incline_pct: '0.9', kcal: '270' },
};
export const rower = {
  raw: '01:43\nPause\n2316m 10:10\n170w 25spm\n272 141 cal',
  output: { duration_min: '10:10', distance_m: '2316', pace_500m: '2:12', watts: '170', stroke_rate_spm: '25', kcal: '141' },
};
