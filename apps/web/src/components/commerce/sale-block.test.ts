import { describe, expect, test } from "bun:test";

import { lastSaleMoment } from "./sale-block";

const lastDay = (endsAt: string) =>
	new Date(lastSaleMoment(endsAt)).toISOString().slice(0, 10);

describe("lastSaleMoment", () => {
	test("a sale that ends at midnight has the day before as its last day", () => {
		expect(lastDay("2027-01-01T00:00:00.000Z")).toBe("2026-12-31");
	});

	test("a sale that ends during a day has that day as its last day", () => {
		expect(lastDay("2027-01-01T18:00:00.000Z")).toBe("2027-01-01");
		expect(lastDay("2026-12-31T23:59:59.000Z")).toBe("2026-12-31");
	});
});
