-- Why the forecast finish is where it is: the driving path at this status date,
-- from its first activity to the one that finishes last. Each row says what
-- fixed that activity's start; finish_var is against the baseline, working days.
SELECT
  d.seq,
  d.id,
  a.name,
  ap.status,
  date(julianday('1899-12-30') + ap.start_date) AS start,
  date(julianday('1899-12-30') + ap.finish_date) AS finish,
  ROUND((ap.ef_h - a.bl_ef_h) / pr.hours_per_day, 1) AS finish_var,
  d.reason
FROM driving_step d
JOIN activity a ON a.code = d.code AND a.id = d.id
JOIN project pr ON pr.code = d.code
JOIN activity_period ap ON ap.code = d.code AND ap.period_no = d.period_no AND ap.id = d.id
WHERE d.code = :code AND d.period_no = :period
ORDER BY d.seq;
