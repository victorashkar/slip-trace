-- Rows for the Gantt chart at one status date, in baseline order.
SELECT
  a.id, a.name, a.duration_h,
  a.bl_start_date, a.bl_finish_date,
  ap.start_date, ap.finish_date,
  ap.status, ap.pct_complete, ap.critical, a.bl_critical,
  ROUND(ap.float_h / pr.hours_per_day, 1) AS float_days
FROM activity a
JOIN project pr ON pr.code = a.code
JOIN activity_period ap ON ap.code = a.code AND ap.id = a.id AND ap.period_no = :period
WHERE a.code = :code
ORDER BY a.bl_start_date, a.bl_finish_date, CAST(a.id AS INTEGER);
