// lib/format.mjs
//
// The few ways numbers and dates are written on the map and in the terminal,
// in one place so the card and `als timeline` say the same thing.

export const DAY = 24 * 60 * 60 * 1000;
export const WEEK = 7 * DAY;

/** A UTC date, `2026-12-09`. */
export const day = (ts) => new Date(ts).toISOString().slice(0, 10);

/** "1 time", "3 times". */
export const times = (n) => `${n} ${n === 1 ? "time" : "times"}`;

/** "3 of 5", or "–" when there is nothing to count. */
export const of = (n, d) => (d ? `${n} of ${d}` : "–");
