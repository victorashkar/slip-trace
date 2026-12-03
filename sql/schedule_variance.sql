-- Schedule variance at the status date: earned value minus planned value.
-- Negative means less work done than the baseline planned by now (in budget units).
SELECT
  ROUND(SUM(ap.pv), 2)           AS planned_value,
  ROUND(SUM(ap.ev), 2)           AS earned_value,
  ROUND(SUM(ap.ev) - SUM(ap.pv), 2) AS schedule_variance
FROM activity_period ap
WHERE ap.code = :code AND ap.period_no = :period;
