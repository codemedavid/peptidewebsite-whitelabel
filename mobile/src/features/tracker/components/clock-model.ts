/**
 * Pure maths for the clock-face time picker and the calendar shortcuts
 * (fields.tsx). Kept free of React so scripts/test-tracker-clock-model.ts can
 * run it under tsx.
 *
 * Dial coordinates are relative to the dial centre in screen space, so y grows
 * downward and 12 o'clock is (0, -r).
 */
import { addDays, timeKey } from "../lib/ids";

/** Minutes move in 5-minute steps — never a minute-by-minute wheel. */
export const TIME_STEP_MIN = 5;
export const DIAL_SLOTS = 12;
/** Touches nearer the centre than this (pt) are ignored: the angle is noise there. */
export const DIAL_DEADZONE = 12;

const DAY_MIN = 24 * 60;
const pad = (n: number) => String(n).padStart(2, "0");

/** Degrees clockwise from 12 o'clock, 0–360. */
export function pointAngle(dx: number, dy: number): number {
  const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
  return (deg + 360) % 360;
}

/** Nearest of `slots` evenly spaced marks (0 = top), or null inside the dead zone. */
function slotFromPoint(dx: number, dy: number, slots: number): number | null {
  if (Math.hypot(dx, dy) < DIAL_DEADZONE) return null;
  return Math.round(pointAngle(dx, dy) / (360 / slots)) % slots;
}

/** 1–12 under the finger, or null near the centre. */
export function hourFromPoint(dx: number, dy: number): number | null {
  const slot = slotFromPoint(dx, dy, DIAL_SLOTS);
  if (slot === null) return null;
  return slot === 0 ? 12 : slot;
}

/** 0, 5 … 55 under the finger, or null near the centre. */
export function minuteFromPoint(dx: number, dy: number): number | null {
  const slot = slotFromPoint(dx, dy, 60 / TIME_STEP_MIN);
  return slot === null ? null : slot * TIME_STEP_MIN;
}

/** Where mark `slot` sits on a ring of `radius`, relative to the centre. */
export function slotPosition(slot: number, slots: number, radius: number): { x: number; y: number } {
  const rad = ((slot * 360) / slots) * (Math.PI / 180);
  return { x: Math.sin(rad) * radius, y: -Math.cos(rad) * radius };
}

export function hour24From(hour12: number, isPm: boolean): number {
  return (hour12 % 12) + (isPm ? 12 : 0);
}

export function hour12Of(hour24: number): number {
  return hour24 % 12 === 0 ? 12 : hour24 % 12;
}

/** Minutes after midnight → "HH:MM" (wraps around the day). */
export function minutesToTime(minutes: number): string {
  const m = ((Math.round(minutes) % DAY_MIN) + DAY_MIN) % DAY_MIN;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

/** The current time on the 5-minute grid ("8:03" → "08:05"). */
export function roundedNowTime(now: Date): string {
  const [h, m] = timeKey(now).split(":").map(Number);
  return minutesToTime(Math.round((h * 60 + m) / TIME_STEP_MIN) * TIME_STEP_MIN);
}

export type RelativeDay = "Today" | "Yesterday" | "Tomorrow";

/** Names the day when it is today, yesterday or tomorrow; otherwise null. */
export function relativeDayLabel(day: string, today: string): RelativeDay | null {
  if (day === today) return "Today";
  if (day === addDays(today, -1)) return "Yesterday";
  if (day === addDays(today, 1)) return "Tomorrow";
  return null;
}
