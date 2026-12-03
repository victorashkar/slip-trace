-- slip-trace database. One row per project, activity, link, status period and
-- activity-in-period. Dates are Excel serials (days since 1899-12-30); *_h
-- columns are working hours on the project's own calendar, so differences
-- divided by hours_per_day are working days.
CREATE TABLE project (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mode TEXT NOT NULL,              -- 'levelled' or 'logic'
  hours_per_day REAL NOT NULL,
  start_date REAL NOT NULL,
  start_h REAL NOT NULL,
  baseline_finish_date REAL NOT NULL,
  baseline_finish_h REAL NOT NULL  -- computed baseline finish
);

CREATE TABLE activity (
  code TEXT NOT NULL REFERENCES project(code),
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  wbs TEXT,
  duration_h REAL NOT NULL,
  cost REAL NOT NULL,
  bl_start_date REAL NOT NULL,     -- stored baseline start (serial)
  bl_finish_date REAL NOT NULL,
  bl_start_h REAL NOT NULL,        -- stored baseline start
  bl_finish_h REAL NOT NULL,       -- stored baseline finish
  bl_es_h REAL NOT NULL,           -- computed baseline early start
  bl_ef_h REAL NOT NULL,
  bl_float_h REAL NOT NULL,
  bl_critical INTEGER NOT NULL,
  PRIMARY KEY (code, id)
);

CREATE TABLE link (
  code TEXT NOT NULL,
  pred TEXT NOT NULL,
  succ TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('FS', 'SS', 'FF', 'SF')),
  lag_h REAL NOT NULL
);

CREATE TABLE period (
  code TEXT NOT NULL,
  period_no INTEGER NOT NULL,
  name TEXT,
  status_date REAL NOT NULL,
  status_h REAL NOT NULL,
  forecast_finish_h REAL NOT NULL,
  forecast_finish_date REAL NOT NULL,
  slip_days REAL NOT NULL,
  critical_changed INTEGER NOT NULL,
  PRIMARY KEY (code, period_no)
);

CREATE TABLE activity_period (
  code TEXT NOT NULL,
  period_no INTEGER NOT NULL,
  id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Not Started', 'Started', 'Finished')),
  actual_start_h REAL,
  actual_finish_h REAL,
  remaining_h REAL NOT NULL,
  pct_complete REAL NOT NULL,
  pv REAL NOT NULL,
  ev REAL NOT NULL,
  ac REAL NOT NULL,
  es_h REAL NOT NULL,              -- replayed start (actual or forecast)
  ef_h REAL NOT NULL,              -- replayed finish (actual or forecast)
  start_date REAL NOT NULL,        -- es_h and ef_h as serials, for drawing
  finish_date REAL NOT NULL,
  float_h REAL NOT NULL,           -- 0 for finished work
  critical INTEGER NOT NULL,
  PRIMARY KEY (code, period_no, id)
);

-- Critical-path changes per period: 'entered' / 'left' the critical set since
-- the previous status date, or 'driver' = on the driving path and later than
-- at the previous status date (it moved the finish).
CREATE TABLE period_change (
  code TEXT NOT NULL,
  period_no INTEGER NOT NULL,
  id TEXT NOT NULL,
  change TEXT NOT NULL CHECK (change IN ('entered', 'left', 'driver'))
);

-- The driving path at each status date, first activity first (seq 1), with the
-- reason each step starts when it does (see src/explain.ts).
CREATE TABLE driving_step (
  code TEXT NOT NULL,
  period_no INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  id TEXT NOT NULL,
  driver TEXT NOT NULL CHECK (driver IN ('actual', 'link', 'earliest', 'statusDate', 'projectStart')),
  pred TEXT,                       -- the driving predecessor when driver = 'link'
  reason TEXT NOT NULL,
  PRIMARY KEY (code, period_no, seq)
);
