import { Temporal } from '@js-temporal/polyfill';

export type Instant = number;

export const ZONE = 'Australia/Sydney';
const HOLIDAYS = new Set(['2026-04-03', '2026-04-06']);
const OPENS = 9;
const CLOSES = 17;

function local(t: Instant): Temporal.ZonedDateTime {
  return Temporal.Instant.fromEpochMilliseconds(t).toZonedDateTimeISO(ZONE);
}

export function sydney(date: string, time = '09:00'): Instant {
  return Temporal.PlainDate.from(date).toZonedDateTime({
    timeZone: ZONE,
    plainTime: Temporal.PlainTime.from(time),
  }).epochMilliseconds;
}

export function sydneyDate(t: Instant): string {
  return local(t).toPlainDate().toString();
}

export function nextMidnight(t: Instant): Instant {
  return local(t).startOfDay().add({ days: 1 }).startOfDay().epochMilliseconds;
}

function isBusinessDay(d: Temporal.ZonedDateTime): boolean {
  return d.dayOfWeek <= 5 && !HOLIDAYS.has(d.toPlainDate().toString());
}

export function addBusinessDays(t: Instant, days: number): Instant {
  let d = local(t);
  for (let left = days; left > 0; ) {
    d = d.add({ days: 1 });
    if (isBusinessDay(d)) left--;
  }
  return d.epochMilliseconds;
}

export function toBusinessHours(t: Instant): Instant {
  let d = local(t);
  if (isBusinessDay(d) && d.hour >= OPENS && d.hour < CLOSES) return t;
  if (!isBusinessDay(d) || d.hour >= CLOSES) {
    do d = d.add({ days: 1 });
    while (!isBusinessDay(d));
  }
  return d.withPlainTime({ hour: OPENS }).epochMilliseconds;
}

export function sydneyStamp(t: Instant): string {
  return local(t).toString({ timeZoneName: 'never', smallestUnit: 'second' });
}
