-- Forecast finish against the baseline at every status date up to this one.
SELECT
  p.period_no,
  date(julianday('1899-12-30') + p.status_date) AS status_date,
  date(julianday('1899-12-30') + p.forecast_finish_date) AS forecast_finish,
  p.slip_days,
  p.critical_changed
FROM period p
WHERE p.code = :code AND p.period_no <= :period
ORDER BY p.period_no;
