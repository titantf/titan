/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	chargeLabel,
	deliveryLabel,
	durationLabel,
	fromUtcInput,
	hoursLabel,
	linesLabel,
	priceLabel,
	stockPercent,
	toUtcInput,
	travelled,
	utcLabel,
} from "./format";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe("supply format", () => {
	test("prices name their currency", () => {
		expect(priceLabel("credits", 450)).toBe("$4.50");
		expect(priceLabel("gems", 1250)).toBe("1,250 gems");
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

	test("delivery time", () => {
		expect(deliveryLabel(0)).toBe("Arrives at once");
		expect(deliveryLabel(1)).toBe("Arrives 1 hour after you order");
		expect(deliveryLabel(6)).toBe("Arrives 6 hours after you order");
		expect(hoursLabel(48)).toBe("2 days");
		expect(hoursLabel(36)).toBe("36 hours");
	});

	test("a scheduled moment is written in UTC with the label", () => {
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

	test("bundle lines and the UTC date field round trip", () => {
		expect(
			linesLabel([
				{ name: "Wonder Trail", quantity: 1 },
				{ name: "Skull Charm", quantity: 2 },
			])
		).toBe("1 × Wonder Trail, 2 × Skull Charm");
		expect(toUtcInput("2027-03-04T12:05:00.000Z")).toBe("2027-03-04T12:05");
		expect(toUtcInput(null)).toBe("");
		expect(fromUtcInput("2027-03-04T12:05")).toBe("2027-03-04T12:05:00Z");
		expect(fromUtcInput("")).toBeNull();
	});
});
