-- Milestones (zero-duration activities) whose stored baseline date has passed
-- at the status date, and how many of them were finished on or before it.
SELECT
  COUNT(*) AS milestones_due,
  COALESCE(SUM(ap.status = 'Finished' AND ap.actual_finish_h <= a.bl_finish_h + 1e-6), 0) AS hit,
  ROUND(1.0 * SUM(ap.status = 'Finished' AND ap.actual_finish_h <= a.bl_finish_h + 1e-6) / NULLIF(COUNT(*), 0), 3) AS hit_rate
FROM activity a
JOIN activity_period ap ON ap.code = a.code AND ap.id = a.id
JOIN period p ON p.code = ap.code AND p.period_no = ap.period_no
WHERE a.code = :code AND ap.period_no = :period
  AND a.duration_h = 0
  AND a.bl_finish_h <= p.status_h;
