// Unit tests for features/tracker/components/clock-model.ts — the maths behind
// the clock-face time picker and the calendar shortcuts. Run: npm run test:tracker
import assert from "node:assert/strict";
import {
  hour12Of,
  hour24From,
  hourFromPoint,
  minuteFromPoint,
  pointAngle,
  relativeDayLabel,
  roundedNowTime,
  slotPosition,
} from "../src/features/tracker/components/clock-model";
import { makeTest, oct } from "./tracker-fixtures";

const { test, done } = makeTest();
console.log("tracker clock model");

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test("angles run clockwise from 12 o'clock (screen y grows downward)", () => {
  close(pointAngle(0, -10), 0); // straight up
  close(pointAngle(10, 0), 90); // right
  close(pointAngle(0, 10), 180); // down
  close(pointAngle(-10, 0), 270); // left
});

test("a touch picks the nearest hour, 12 at the top", () => {
  assert.equal(hourFromPoint(0, -100), 12);
  assert.equal(hourFromPoint(100, 0), 3);
  assert.equal(hourFromPoint(0, 100), 6);
  assert.equal(hourFromPoint(-100, 0), 9);
  // 40° from top is nearer 1 (30°) than 2 (60°).
  const a = (40 * Math.PI) / 180;
  assert.equal(hourFromPoint(Math.sin(a) * 100, -Math.cos(a) * 100), 1);
  // Just left of 12 still reads 12, not 11.
  assert.equal(hourFromPoint(-5, -100), 12);
});

test("a touch picks the nearest 5-minute mark", () => {
  assert.equal(minuteFromPoint(0, -100), 0);
  assert.equal(minuteFromPoint(100, 0), 15);
  assert.equal(minuteFromPoint(0, 100), 30);
  assert.equal(minuteFromPoint(-100, 0), 45);
  assert.equal(minuteFromPoint(-5, -100), 0); // 59 → wraps to :00
});

test("touches too close to the centre are ignored (no jitter)", () => {
  assert.equal(hourFromPoint(2, -3), null);
  assert.equal(minuteFromPoint(0, 0), null);
});

test("slot positions sit on the ring, clockwise from the top", () => {
  const top = slotPosition(0, 12, 100);
  close(top.x, 0);
  close(top.y, -100);
  const three = slotPosition(3, 12, 100);
  close(three.x, 100);
  close(three.y, 0);
});

test("12-hour ⇄ 24-hour conversion, including midnight and noon", () => {
  assert.equal(hour24From(12, false), 0);
  assert.equal(hour24From(12, true), 12);
  assert.equal(hour24From(1, true), 13);
  assert.equal(hour24From(11, false), 11);
  assert.equal(hour12Of(0), 12);
  assert.equal(hour12Of(12), 12);
  assert.equal(hour12Of(13), 1);
  assert.equal(hour12Of(23), 11);
});

test('"Now" rounds to the nearest 5 minutes and wraps past midnight', () => {
  assert.equal(roundedNowTime(oct(5, 8, 3)), "08:05");
  assert.equal(roundedNowTime(oct(5, 8, 2)), "08:00");
  assert.equal(roundedNowTime(oct(5, 23, 58)), "00:00");
});

test("calendar shortcuts name today, yesterday and tomorrow only", () => {
  assert.equal(relativeDayLabel("2026-10-05", "2026-10-05"), "Today");
  assert.equal(relativeDayLabel("2026-10-04", "2026-10-05"), "Yesterday");
  assert.equal(relativeDayLabel("2026-10-06", "2026-10-05"), "Tomorrow");
  assert.equal(relativeDayLabel("2026-10-01", "2026-10-05"), null);
  assert.equal(relativeDayLabel("2026-11-01", "2026-10-31"), "Tomorrow");
});

done();
