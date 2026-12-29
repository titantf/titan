/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	arrivalAt,
	atLimit,
	chargeLabel,
	dayLabel,
	deliveryLabel,
	durationLabel,
	hoursLabel,
	limitLine,
	limitReachedText,
	linesLabel,
	nextUtcMidnight,
	orderBlock,
	orderHours,
	percentOff,
	stockPercent,
	travelled,
	utcLabel,
} from "./format";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe("supply format", () => {
	test("prices name their currency", () => {
		expect(chargeLabel("credits", 450)).toBe("$4.50 credits");
		expect(chargeLabel("gems", 250)).toBe("250 gems");
	});

	test("time left shows its two largest units", () => {
		expect(durationLabel(2 * DAY + 4 * HOUR + 30 * MIN)).toBe("2 d 4 h");
		expect(durationLabel(3 * DAY)).toBe("3 d");
		expect(durationLabel(3 * HOUR + 10 * MIN + 59_000)).toBe("3 h 10 min");
		expect(durationLabel(2 * HOUR)).toBe("2 h");
		expect(durationLabel(12 * MIN + 1)).toBe("12 min");
		expect(durationLabel(45_000)).toBe("45 s");
		expect(durationLabel(400)).toBe("1 s");
		expect(durationLabel(0)).toBe("0 s");
		expect(durationLabel(-5)).toBe("0 s");
	});

	test("delivery time: at least a day, in days", () => {
		expect(deliveryLabel(24)).toBe("Arrives in 1 day");
		expect(deliveryLabel(72)).toBe("Arrives in 3 days");
		expect(deliveryLabel(168)).toBe("Arrives in 7 days");
		expect(deliveryLabel(30)).toBe("Arrives in 30 hours");
		// An offer saved before the floor still takes a day.
		expect(deliveryLabel(0)).toBe("Arrives in 1 day");
		expect(orderHours(6)).toBe(24);
		expect(orderHours(96)).toBe(96);
		expect(hoursLabel(24)).toBe("1 day");
		expect(hoursLabel(48)).toBe("2 days");
		expect(hoursLabel(36)).toBe("36 hours");
		expect(hoursLabel(1)).toBe("1 hour");
	});

	test("the arrival day of an order placed now", () => {
		const now = "2027-03-04T22:30:00.000Z";
		expect(arrivalAt(now, 72)).toBe("2027-03-07T22:30:00.000Z");
		expect(arrivalAt(now, 0)).toBe("2027-03-05T22:30:00.000Z");
		expect(dayLabel(arrivalAt(now, 72))).toBe("Sun, Mar 7");
	});

	test("a moment in UTC carries the label", () => {
		expect(utcLabel("2027-03-04T12:00:00.000Z")).toBe("Mar 4, 2027, 12:00 UTC");
		expect(utcLabel("2027-03-04T23:30:00+08:00")).toBe(
			"Mar 4, 2027, 15:30 UTC"
		);
	});

	test("stock bar and delivery progress stay within their range", () => {
		expect(stockPercent({ remaining: 37, total: 100 })).toBe(37);
		expect(stockPercent({ remaining: 0, total: 5 })).toBe(0);
		expect(stockPercent({ remaining: 9, total: 5 })).toBe(100);
		expect(stockPercent({ remaining: 1, total: 0 })).toBe(0);
		const order = {
			deliverAt: "2027-03-04T14:00:00.000Z",
			orderedAt: "2027-03-04T12:00:00.000Z",
		};
		expect(travelled(order, Date.parse("2027-03-04T12:30:00.000Z"))).toBe(0.25);
		expect(travelled(order, Date.parse("2027-03-04T11:00:00.000Z"))).toBe(0);
		expect(travelled(order, Date.parse("2027-03-05T00:00:00.000Z"))).toBe(1);
		expect(travelled({ ...order, deliverAt: order.orderedAt }, 0)).toBe(1);
	});

	test("a deal's percent off matches the server's rounded price", () => {
		// The server charges round(shop price × (100 − d) / 100).
		for (const d of [15, 20, 25, 30, 35, 40]) {
			for (const shop of [4999, 12_345, 99_999]) {
				const price = Math.round((shop * (100 - d)) / 100);
				expect(percentOff(price, shop)).toBe(d);
			}
		}
		expect(percentOff(450, null)).toBeNull();
		expect(percentOff(450, 450)).toBeNull();
		expect(percentOff(500, 450)).toBeNull();
		expect(percentOff(450, 0)).toBeNull();
		// A sliver off still reads as a discount.
		expect(percentOff(9999, 10_000)).toBe(1);
	});

	test("the limit line says whether it resets daily", () => {
		const offer = {
			bought: 0,
			limitPeriod: "offer",
			perPlayerLimit: 1,
		} as const;
		expect(limitLine({ ...offer, perPlayerLimit: null })).toBeNull();
		expect(limitLine(offer)).toBe("1 per player");
		expect(limitLine({ ...offer, bought: 1, perPlayerLimit: 2 })).toBe(
			"2 per player, you hold 1"
		);
		const daily = { ...offer, limitPeriod: "day", perPlayerLimit: 2 } as const;
		expect(limitLine(daily)).toBe("2 per player a day, resets at 00:00 UTC");
		expect(limitLine({ ...daily, bought: 1 })).toBe(
			"2 per player a day, resets at 00:00 UTC. You ordered 1 today"
		);
	});

	test("what stops an order", () => {
		const offer = {
			bought: 0,
			limitPeriod: "offer",
			perPlayerLimit: 2,
			state: "live",
		} as const;
		expect(orderBlock(offer, false)).toBeNull();
		expect(orderBlock({ ...offer, plusOnly: true }, true)).toBeNull();
		expect(orderBlock({ ...offer, plusOnly: true }, false)).toContain("Titan+");
		expect(atLimit(offer)).toBe(false);
		expect(atLimit({ ...offer, perPlayerLimit: null, bought: 9 })).toBe(false);
		expect(orderBlock({ ...offer, bought: 2 }, true)).toBe(
			limitReachedText("offer")
		);
		expect(
			orderBlock({ ...offer, bought: 2, limitPeriod: "day" }, true)
		).toContain("resets at 00:00 UTC");
		expect(orderBlock({ ...offer, state: "sold_out" }, true)).toContain(
			"Sold out"
		);
		expect(orderBlock({ ...offer, state: "ended" }, true)).toBe(
			"This sale has ended."
		);
		expect(orderBlock({ ...offer, state: "scheduled" }, true)).not.toBeNull();
	});

	test("daily limits start over at the next 00:00 UTC", () => {
		expect(nextUtcMidnight("2026-12-19T13:45:00.000Z")).toBe(
			"2026-12-20T00:00:00.000Z"
		);
		expect(nextUtcMidnight("2026-12-31T23:59:59.000Z")).toBe(
			"2027-01-01T00:00:00.000Z"
		);
		expect(nextUtcMidnight("2026-12-20T00:00:00.000Z")).toBe(
			"2026-12-21T00:00:00.000Z"
		);
	});

	test("bundle lines", () => {
		expect(
			linesLabel([
				{ name: "Wonder Trail", quantity: 1 },
				{ name: "Skull Charm", quantity: 2 },
			])
		).toBe("1 × Wonder Trail, 2 × Skull Charm");
	});
});
