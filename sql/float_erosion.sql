-- Unfinished activities that have used up float since the baseline,
-- largest loss first. Days are working days.
SELECT
  a.id,
  a.name,
  ROUND(a.bl_float_h / pr.hours_per_day, 2) AS baseline_float_days,
  ROUND(ap.float_h / pr.hours_per_day, 2) AS float_days,
  ROUND((a.bl_float_h - ap.float_h) / pr.hours_per_day, 2) AS float_used_days,
  ap.critical
FROM activity a
JOIN activity_period ap ON ap.code = a.code AND ap.id = a.id
JOIN project pr ON pr.code = a.code
WHERE a.code = :code AND ap.period_no = :period
  AND ap.status <> 'Finished'
  AND a.bl_float_h - ap.float_h > 1e-6
ORDER BY float_used_days DESC, a.id
LIMIT 15;
