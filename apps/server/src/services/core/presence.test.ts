import { describe, expect, test } from "bun:test";

import { acceptPresenceBeat, PRESENCE_MIN_INTERVAL_MS } from "./presence";

describe("acceptPresenceBeat", () => {
	test("drops beats within the interval, per user", () => {
		const t = 1_000_000;
		expect(acceptPresenceBeat("a", t)).toBe(true);
		expect(acceptPresenceBeat("a", t + 1000)).toBe(false);
		expect(acceptPresenceBeat("b", t + 1000)).toBe(true);
		expect(acceptPresenceBeat("a", t + PRESENCE_MIN_INTERVAL_MS)).toBe(true);
	});
});
