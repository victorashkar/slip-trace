import type { CalendarSpec } from './types.js';

/** Monday = 0 ... Sunday = 6 for an Excel serial (valid after 1900-03-01). */
export function weekdayMon0(serial: number): number {
  return (Math.floor(serial) + 5) % 7;
}

/** Calendar date (YYYY-MM-DD) of an Excel serial. */
export function isoDate(serial: number): string {
  return new Date(Date.UTC(1899, 11, 30) + Math.round(serial * 86400000)).toISOString().slice(0, 10);
}

const EPS = 1e-6;

/**
 * Converts between calendar time (Excel serials) and working-hour offsets.
 *
 * Offset 0 is midnight at the start of `originDay`. An offset counts only
 * working hours, so "+8" from Friday 08:00 on an 8-hour Monday-to-Friday
 * calendar lands on Monday 08:00, not Friday 16:00.
 */
export class WorkCalendar {
  readonly hoursPerDay: number;
  readonly daysPerWeek: number;
  private readonly slots: number[];
  private readonly holidays: Set<number>;
  /** cum[i] = working hours from originDay up to the start of day originDay+i. */
  private readonly cum: number[] = [0];

  constructor(
    readonly spec: CalendarSpec,
    readonly originDay: number,
  ) {
    this.slots = [];
    spec.workHours.forEach((on, h) => on && this.slots.push(h));
    this.hoursPerDay = this.slots.length;
    this.daysPerWeek = spec.workDays.filter(Boolean).length;
    if (this.hoursPerDay === 0 || this.daysPerWeek === 0) {
      throw new Error('calendar has no working time');
    }
    this.holidays = new Set(spec.holidays.map((d) => Math.floor(d)));
    this.originDay = Math.floor(originDay);
  }

  isWorkDay(day: number): boolean {
    return this.spec.workDays[weekdayMon0(day)] && !this.holidays.has(day);
  }

  private dayHours(day: number): number {
    return this.isWorkDay(day) ? this.hoursPerDay : 0;
  }

  /** Make sure cum covers day index i (relative to origin). */
  private extendTo(i: number): void {
    if (i > 200_000) throw new Error('date too far from project origin');
    while (this.cum.length <= i) {
      const k = this.cum.length - 1;
      this.cum.push(this.cum[k] + this.dayHours(this.originDay + k));
    }
  }

  /** Working hours between originDay 00:00 and the given serial. */
  toOffset(serial: number): number {
    const day = Math.floor(serial + EPS);
    const i = day - this.originDay;
    if (i < 0) throw new Error(`date ${serial} is before calendar origin ${this.originDay}`);
    this.extendTo(i);
    let h = this.cum[i];
    if (this.isWorkDay(day)) {
      // times in the files are whole minutes; snapping removes float noise in the serials
      const t = Math.max(0, Math.round((serial - day) * 1440) / 60);
      for (const s of this.slots) h += Math.min(1, Math.max(0, t - s));
    }
    return round6(h);
  }

  /**
   * Serial for a working-hour offset. A start lands at the beginning of the
   * next working hour; a finish lands at the end of the previous one, so an
   * activity finishing after the last hour of a day ends that day at 17:00
   * rather than at 08:00 the next working day.
   */
  toSerial(offset: number, mode: 'start' | 'finish'): number {
    if (offset < -EPS) throw new Error(`negative offset ${offset}`);
    let i = 0;
    // find day i with cum[i] <= offset < cum[i+1] (start) or cum[i] < offset <= cum[i+1] (finish)
    for (;;) {
      this.extendTo(i + 1);
      const lo = this.cum[i];
      const hi = this.cum[i + 1];
      const inside =
        mode === 'start' ? offset >= lo - EPS && offset < hi - EPS : offset > lo + EPS && offset <= hi + EPS;
      if (inside) break;
      if (mode === 'finish' && offset <= EPS && i === 0) {
        // a zero-length finish at the origin is midnight of the origin day
        return this.originDay;
      }
      i++;
    }
    const day = this.originDay + i;
    let r = offset - this.cum[i];
    for (const s of this.slots) {
      if (mode === 'start' ? r < 1 - EPS : r <= 1 + EPS) return round6(day + (s + r) / 24);
      r -= 1;
    }
    /* c8 ignore next */
    throw new Error('unreachable');
  }

  /** Working hours between two serials (b - a). */
  between(a: number, b: number): number {
    return round6(this.toOffset(b) - this.toOffset(a));
  }
}

export function round6(x: number): number {
  return Math.round(x * 1e6) / 1e6;
}

/** The common DSLIB calendar: 08:00-12:00 and 13:00-17:00, Monday to Friday. */
export function standardSpec(holidays: number[] = []): CalendarSpec {
  const workHours = Array.from({ length: 24 }, (_, h) => (h >= 8 && h < 12) || (h >= 13 && h < 17));
  return { workHours, workDays: [true, true, true, true, true, false, false], holidays };
}
