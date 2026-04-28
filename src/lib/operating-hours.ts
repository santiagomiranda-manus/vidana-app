import { formatInTimeZone } from 'date-fns-tz';
import { APP_TIMEZONE } from '@/lib/constants';
import type { OperatingHour } from '@/lib/types';

/**
 * Get today's operating hours entry.
 * Returns null if no entry exists for today or the array is empty/undefined.
 */
export function getTodayHours(operatingHours?: OperatingHour[]): OperatingHour | null {
  if (!operatingHours || operatingHours.length === 0) return null;

  // Get the current day-of-week in Mexico City timezone (0=Sun, 6=Sat)
  const nowInMx = formatInTimeZone(new Date(), APP_TIMEZONE, 'e'); // 1=Mon … 7=Sun (ISO)
  // Convert ISO day-of-week to JS day-of-week: ISO 7 (Sun) → JS 0, ISO 1 (Mon) → JS 1, etc.
  const isoDay = parseInt(nowInMx, 10);
  const jsDay = isoDay === 7 ? 0 : isoDay;

  return operatingHours.find((h) => h.day === jsDay) ?? null;
}

/**
 * Check whether the restaurant is currently open.
 * Returns false if operatingHours is undefined/empty or no entry for today.
 */
export function isRestaurantOpen(operatingHours?: OperatingHour[]): boolean {
  const today = getTodayHours(operatingHours);
  if (!today) return false;

  const nowStr = formatInTimeZone(new Date(), APP_TIMEZONE, 'HH:mm');
  return nowStr >= today.open && nowStr <= today.close;
}

/**
 * Check whether a given Date falls within the operating hours for that weekday (in app TZ).
 * Used to validate scheduled-for slots against the configured hours.
 */
export function isOpenAt(operatingHours: OperatingHour[] | undefined, when: Date): boolean {
  if (!operatingHours || operatingHours.length === 0) return false;
  const isoDay = parseInt(formatInTimeZone(when, APP_TIMEZONE, 'e'), 10);
  const jsDay = isoDay === 7 ? 0 : isoDay;
  const entry = operatingHours.find((h) => h.day === jsDay);
  if (!entry) return false;
  const hhmm = formatInTimeZone(when, APP_TIMEZONE, 'HH:mm');
  return hhmm >= entry.open && hhmm <= entry.close;
}

/**
 * Get the next opening time as a Date.
 * Walks forward up to 7 days in 15-minute increments and returns the first
 * moment that falls inside `operatingHours`. Returns null if no operating
 * hours are configured or no opening exists in the next 7 days.
 *
 * If `now` is already inside operating hours, returns `now` (rounded up to
 * the next 15-minute mark for slot alignment).
 */
export function getNextOpeningTime(
  operatingHours: OperatingHour[] | undefined,
  now: Date = new Date()
): Date | null {
  if (!operatingHours || operatingHours.length === 0) return null;

  // Round up to the next 15-min mark so we anchor to a valid slot boundary.
  const start = new Date(now);
  start.setSeconds(0, 0);
  const mins = start.getMinutes();
  start.setMinutes(Math.ceil(mins / 15) * 15);
  if (start <= now) start.setMinutes(start.getMinutes() + 15);

  const STEP_MIN = 15;
  const MAX_STEPS = 7 * 24 * (60 / STEP_MIN); // 7 days
  const probe = new Date(start);
  for (let i = 0; i < MAX_STEPS; i++) {
    if (isOpenAt(operatingHours, probe)) return new Date(probe);
    probe.setMinutes(probe.getMinutes() + STEP_MIN);
  }
  return null;
}

/**
 * Get the next opening time as a human-readable string.
 * Returns null if no operating hours are configured.
 */
export function getNextOpenTime(operatingHours?: OperatingHour[]): string | null {
  if (!operatingHours || operatingHours.length === 0) return null;

  const nowStr = formatInTimeZone(new Date(), APP_TIMEZONE, 'HH:mm');
  const isoDay = parseInt(formatInTimeZone(new Date(), APP_TIMEZONE, 'e'), 10);
  const jsDay = isoDay === 7 ? 0 : isoDay;

  // Check if today has hours and we're before opening
  const today = operatingHours.find(h => h.day === jsDay);
  if (today && nowStr < today.open) {
    return `Hoy a las ${today.open}`;
  }

  // Find the next day with operating hours
  for (let offset = 1; offset <= 7; offset++) {
    const checkDay = (jsDay + offset) % 7;
    const entry = operatingHours.find(h => h.day === checkDay);
    if (entry) {
      const dayNames = ['Domingo', 'Lunes', 'Martes', 'Mi\u00E9rcoles', 'Jueves', 'Viernes', 'S\u00E1bado'];
      if (offset === 1) return `Ma\u00F1ana a las ${entry.open}`;
      return `${dayNames[checkDay]} a las ${entry.open}`;
    }
  }

  return null;
}
