-- Early warning that the critical path may move to new work by the next status
-- date: unfinished, non-critical activities with float at or below 5 working
-- days whose float shrank since the previous status date (since the baseline
-- at the first one). In the study about 4 in 10 of these warnings came true
-- (see README, "Can the schedule warn that the path is about to move?").
WITH now AS (
  SELECT ap.id, ap.status, ap.critical, ROUND(ap.float_h / pr.hours_per_day, 2) AS float_days
  FROM activity_period ap JOIN project pr ON pr.code = ap.code
  WHERE ap.code = :code AND ap.period_no = :period
),
before AS (
  SELECT ap.id, ROUND(ap.float_h / pr.hours_per_day, 2) AS float_days
  FROM activity_period ap JOIN project pr ON pr.code = ap.code
  WHERE ap.code = :code
    AND ap.period_no = (SELECT MAX(period_no) FROM period WHERE code = :code AND period_no < :period)
)
SELECT
  a.id,
  a.name,
  now.status,
  COALESCE(before.float_days, ROUND(a.bl_float_h / pr.hours_per_day, 2)) AS float_before_days,
  now.float_days,
  COALESCE(before.float_days, ROUND(a.bl_float_h / pr.hours_per_day, 2)) - now.float_days AS float_lost_days
FROM now
JOIN activity a ON a.code = :code AND a.id = now.id
JOIN project pr ON pr.code = :code
LEFT JOIN before ON before.id = now.id
WHERE now.status <> 'Finished'
  AND now.critical = 0
  AND now.float_days <= 5
  AND now.float_days < COALESCE(before.float_days, ROUND(a.bl_float_h / pr.hours_per_day, 2))
ORDER BY now.float_days, a.id;
