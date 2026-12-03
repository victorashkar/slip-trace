// Shared data shapes. Dates are Excel serial numbers (days since 1899-12-30,
// fraction = time of day) exactly as stored in the DSLIB files, so no time zone
// is ever involved. Scheduling maths happens in working hours (see calendar.ts).

export type LinkType = 'FS' | 'SS' | 'FF' | 'SF';

export interface Link {
  pred: string;
  succ: string;
  type: LinkType;
  /** Lag in working hours; negative means lead. */
  lagH: number;
}

export interface CalendarSpec {
  /** 24 flags: is the hour starting at h:00 a working hour? */
  workHours: boolean[];
  /** 7 flags, Monday first. */
  workDays: boolean[];
  /** Whole-day Excel serials that are not worked. */
  holidays: number[];
}

export interface Activity {
  id: string;
  name: string;
  wbs: string;
  /** Planned duration in working hours. */
  durationH: number;
  /** Baseline start and finish as stored in the source file (Excel serial). */
  baselineStart: number;
  baselineFinish: number;
  /** Baseline total cost (budget at completion of this activity). */
  cost: number;
  /** The part of `cost` charged when the activity starts ("Fixed Cost"); the rest accrues evenly over its duration. */
  fixedCost: number;
}

export type Progress = 'Not Started' | 'Started' | 'Finished';

export interface ActivityStatus {
  id: string;
  status: Progress;
  /** Excel serial, null when not started. */
  actualStart: number | null;
  /** Working hours already spent. */
  actualDurH: number;
  /** Working hours still to go, as reported at the status date. */
  remainingH: number;
  /** 0..1 */
  pctComplete: number;
  pv: number;
  ev: number;
  ac: number;
}

export interface TrackingPeriod {
  index: number;
  name: string;
  /** Excel serial of the status date. */
  statusDate: number;
  rows: ActivityStatus[];
}

export interface Rejection {
  where: string;
  reason: string;
}

export interface Project {
  code: string;
  name: string;
  calendar: CalendarSpec;
  /** Excel serial of the project start as stored in the file. */
  start: number;
  /** Excel serial of the baseline project finish as stored in the file. */
  baselineFinish: number;
  activities: Activity[];
  links: Link[];
  periods: TrackingPeriod[];
  /** Rows or tokens that were skipped while reading, with the reason. */
  rejected: Rejection[];
}
