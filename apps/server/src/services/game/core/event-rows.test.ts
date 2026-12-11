// Pure parts of the `GameEvent` row (./event-rows.ts): Unix-seconds dates and
// the retention dates every stored row carries.
import { describe, expect, test } from "bun:test";

import { LIMITS, UNIX_SECONDS_MAX } from "@hype/game-contract";
import { isUnixSeconds, retentionDates, unixDate } from "./event-rows";
import { DAY_MS, HOUR_MS } from "./rate-windows";

const received = new Date("2026-01-10T00:00:00Z");

describe("isUnixSeconds / unixDate", () => {
	test("accepts whole seconds inside the contract range", () => {
		expect(isUnixSeconds(0)).toBe(true);
		expect(isUnixSeconds(UNIX_SECONDS_MAX)).toBe(true);
		expect(unixDate(1_700_000_000, received)).toEqual(
			new Date(1_700_000_000_000)
		);
	});

	test("falls back outside it", () => {
		for (const bad of [-1, 1.5, UNIX_SECONDS_MAX + 1, Number.NaN, 1e20]) {
			expect(isUnixSeconds(bad)).toBe(false);
			expect(unixDate(bad, received)).toBe(received);
		}
	});
});

describe("retentionDates", () => {
	const minDays = LIMITS.idempotencyRetentionDays + 1;

	test("keeps a row at least one day past the idempotency window", () => {
		const { expiresAt, payloadUntil } = retentionDates(
			{ days: 1, payloadHours: null } as never,
			received
		);
		expect(expiresAt.getTime()).toBe(received.getTime() + minDays * DAY_MS);
		expect(payloadUntil).toBeNull();
	});

	test("anchors on a future occurredAt and keeps longer retentions", () => {
		const future = new Date(received.getTime() + 5 * 60_000);
		const { expiresAt, payloadUntil } = retentionDates(
			{ days: minDays + 30, payloadHours: 6 } as never,
			received,
			future
		);
		expect(expiresAt.getTime()).toBe(
			future.getTime() + (minDays + 30) * DAY_MS
		);
		expect(payloadUntil?.getTime()).toBe(received.getTime() + 6 * HOUR_MS);
	});

	test("an Invalid Date never anchors the expiry", () => {
		const { expiresAt } = retentionDates(
			{ days: 1, payloadHours: null } as never,
			received,
			new Date(Number.NaN)
		);
		expect(expiresAt.getTime()).toBe(received.getTime() + minDays * DAY_MS);
	});
});
