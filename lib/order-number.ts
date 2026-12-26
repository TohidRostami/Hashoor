import { randomInt } from "node:crypto";

/** The date part of an order number, in Tehran time (so an order placed at 00:30 isn't stamped with yesterday). */
function tehranDateStamp(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}${get("month")}${get("day")}`;
}

/**
 * A human-readable, hard-to-guess order number: HSH-YYYYMMDD-NNNNNN.
 *
 * Six random digits (not four) keep two orders on the same day from colliding
 * — the column is unique, and a clash would otherwise fail a customer's
 * checkout. createOrder() also retries if the database still reports one.
 */
export function generateOrderNumber(now: Date = new Date()): string {
  return `HSH-${tehranDateStamp(now)}-${randomInt(100000, 1000000)}`;
}
