import { describe, expect, it } from 'vitest';
import { WorkCalendar, standardSpec, weekdayMon0 } from '../src/calendar.js';
import { parseDuration, parseLinkToken } from '../src/durations.js';

// Excel serials used below (checked against a printed 2011 calendar):
// 40760 = Fri 5 Aug 2011, 40763 = Mon 8 Aug, 40770 = Mon 15 Aug (a Belgian
// public holiday that appears in the DSLIB "Building a House" agenda).
const FRI = 40760;
const MON = 40763;
const HOLIDAY = 40770;
const at = (day: number, hour: number) => day + hour / 24;

describe('weekday', () => {
  it('maps Excel serials to Monday-first weekdays', () => {
    expect(weekdayMon0(FRI)).toBe(4);
    expect(weekdayMon0(MON)).toBe(0);
    expect(weekdayMon0(FRI + 1)).toBe(5); // Saturday
  });
});

describe('WorkCalendar', () => {
  const cal = new WorkCalendar(standardSpec([HOLIDAY]), FRI - 7);
  const base = cal.toOffset(at(FRI, 8));

  it('counts 8 hours per day and 5 days per week', () => {
    expect(cal.hoursPerDay).toBe(8);
    expect(cal.daysPerWeek).toBe(5);
  });

  it('skips the lunch hour and the weekend', () => {
    expect(cal.toOffset(at(FRI, 12)) - base).toBe(4);
    expect(cal.toOffset(at(FRI, 13)) - base).toBe(4); // lunch is not worked
    expect(cal.toOffset(at(FRI, 17)) - base).toBe(8);
    expect(cal.toOffset(at(MON, 8)) - base).toBe(8); // Saturday and Sunday add nothing
    expect(cal.toOffset(at(FRI, 9.5)) - base).toBe(1.5);
  });

  it('places starts at the next working hour and finishes at the end of the last one', () => {
    expect(cal.toSerial(base + 8, 'start')).toBeCloseTo(at(MON, 8), 6);
    expect(cal.toSerial(base + 8, 'finish')).toBeCloseTo(at(FRI, 17), 6);
    expect(cal.toSerial(base + 4, 'start')).toBeCloseTo(at(FRI, 13), 6);
    expect(cal.toSerial(base + 4, 'finish')).toBeCloseTo(at(FRI, 12), 6);
  });

  it('reproduces a stored DSLIB baseline: 22d 4h from Fri 5 Aug 08:00 ends Wed 7 Sep 12:00', () => {
    // Hand count: Fri 8h; week of 8 Aug 40h (48); 15 Aug holiday, 16-19 Aug 32h (80);
    // 22-26 Aug 40h (120); 29 Aug-2 Sep 40h (160); Mon 5 and Tue 6 Sep 16h (176);
    // Wed 7 Sep 08:00-12:00 4h (180 = 22 x 8 + 4).
    const finish = cal.toSerial(base + 180, 'finish');
    expect(finish).toBeCloseTo(40793.5, 6);
    expect(cal.between(at(FRI, 8), 40793.5)).toBe(180);
  });

  it('treats a holiday as a non-working day', () => {
    expect(cal.isWorkDay(HOLIDAY)).toBe(false);
    expect(cal.between(at(HOLIDAY, 8), at(HOLIDAY + 1, 8))).toBe(0);
  });

  it('rejects dates before the origin and calendars without working time', () => {
    expect(() => cal.toOffset(FRI - 30)).toThrow(/before calendar origin/);
    const empty = standardSpec();
    empty.workDays = empty.workDays.map(() => false);
    expect(() => new WorkCalendar(empty, FRI)).toThrow(/no working time/);
  });
});

describe('durations and links', () => {
  const u = { hoursPerDay: 8, hoursPerWeek: 40 };

  it('parses ProTrack duration text into working hours', () => {
    expect(parseDuration('22d 4h', u)).toBe(180);
    expect(parseDuration('6d', u)).toBe(48);
    expect(parseDuration('12h', u)).toBe(12);
    expect(parseDuration('1d4h', u)).toBe(12);
    expect(parseDuration('0', u)).toBe(0);
    expect(parseDuration(0, u)).toBe(0);
    expect(parseDuration('1,5 days', u)).toBe(12);
    expect(parseDuration('2w 1d', u)).toBe(88);
    expect(parseDuration('', u)).toBeNull();
    expect(parseDuration('soon', u)).toBeNull();
    expect(parseDuration('5', u)).toBeNull(); // no unit
  });

  it('parses predecessor tokens with type and lag', () => {
    expect(parseLinkToken('33FS', u)).toEqual({ pred: '33', type: 'FS', lagH: 0 });
    expect(parseLinkToken('7SS+2d', u)).toEqual({ pred: '7', type: 'SS', lagH: 16 });
    expect(parseLinkToken('3FS-1w 2d', u)).toEqual({ pred: '3', type: 'FS', lagH: -56 });
    expect(parseLinkToken('4FF+3h', u)).toEqual({ pred: '4', type: 'FF', lagH: 3 });
    expect(parseLinkToken('9SF', u)).toEqual({ pred: '9', type: 'SF', lagH: 0 });
    expect(parseLinkToken(' 12 ', u)).toEqual({ pred: '12', type: 'FS', lagH: 0 });
    expect(() => parseLinkToken('12XX', u)).toThrow(/cannot read predecessor/);
    expect(() => parseLinkToken('12FS+soon', u)).toThrow(/cannot read lag/);
  });
});
