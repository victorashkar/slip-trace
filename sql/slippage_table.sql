-- Slippage table: unfinished activities that moved since the previous status
-- date, are critical, or changed role on the critical path. Days are working days.
-- start_var / finish_var compare with the baseline; moved compares with the previous period.
SELECT
  a.id,
  a.name,
  ap.status,
  ROUND((ap.es_h - a.bl_es_h) / pr.hours_per_day, 1) AS start_var,
  ROUND((ap.ef_h - a.bl_ef_h) / pr.hours_per_day, 1) AS finish_var,
  ROUND((ap.ef_h - COALESCE(prev.ef_h, a.bl_ef_h)) / pr.hours_per_day, 1) AS moved,
  ROUND(ap.float_h / pr.hours_per_day, 1) AS float_now,
  ROUND((a.bl_float_h - ap.float_h) / pr.hours_per_day, 1) AS float_used,
  ap.critical,
  a.bl_critical,
  (SELECT group_concat(c.change, ' ') FROM period_change c
    WHERE c.code = a.code AND c.period_no = ap.period_no AND c.id = a.id) AS path_change
FROM activity a
JOIN project pr ON pr.code = a.code
JOIN activity_period ap ON ap.code = a.code AND ap.id = a.id AND ap.period_no = :period
LEFT JOIN activity_period prev ON prev.code = a.code AND prev.id = a.id
  AND prev.period_no = (SELECT MAX(period_no) FROM period WHERE code = :code AND period_no < :period)
WHERE a.code = :code
  AND (ap.status <> 'Finished' OR ABS(ap.ef_h - COALESCE(prev.ef_h, a.bl_ef_h)) > 1e-6)
  AND (ap.critical = 1
       OR ABS(ap.ef_h - COALESCE(prev.ef_h, a.bl_ef_h)) > 1e-6
       OR EXISTS (SELECT 1 FROM period_change c WHERE c.code = a.code AND c.period_no = ap.period_no AND c.id = a.id))
ORDER BY moved DESC, ap.critical DESC, a.id;
