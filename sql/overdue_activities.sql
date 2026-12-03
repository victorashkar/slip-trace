-- Unfinished work that is past its stored baseline finish, or not started
-- although its stored baseline start has passed. Days are working days.
SELECT
  a.id,
  a.name,
  ap.status,
  CASE WHEN a.bl_finish_h < p.status_h THEN 'past baseline finish' ELSE 'late start' END AS issue,
  ROUND((p.status_h - CASE WHEN a.bl_finish_h < p.status_h THEN a.bl_finish_h ELSE a.bl_start_h END) / pr.hours_per_day, 2) AS days_late,
  ROUND(ap.pct_complete * 100, 1) AS pct_complete
FROM activity a
JOIN activity_period ap ON ap.code = a.code AND ap.id = a.id
JOIN period p ON p.code = ap.code AND p.period_no = ap.period_no
JOIN project pr ON pr.code = a.code
WHERE a.code = :code AND ap.period_no = :period
  AND ap.status <> 'Finished'
  AND (a.bl_finish_h < p.status_h OR (ap.status = 'Not Started' AND a.bl_start_h < p.status_h))
ORDER BY days_late DESC, a.id;
