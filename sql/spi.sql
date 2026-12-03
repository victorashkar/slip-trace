-- Schedule performance index: earned value / planned value.
-- 1.0 = on plan, below 1.0 = behind. NULL when nothing was planned yet.
SELECT
  ROUND(SUM(ap.ev) / NULLIF(SUM(ap.pv), 0), 3) AS spi,
  ROUND(SUM(ap.ev) / NULLIF(SUM(ap.ac), 0), 3) AS cpi
FROM activity_period ap
WHERE ap.code = :code AND ap.period_no = :period;
