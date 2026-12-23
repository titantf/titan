import { describe, expect, test } from "bun:test";
import { STRIKE_LIMITS } from "@hype/contracts/strikes";

import {
	STRIKE_BAN_LENGTHS,
	strikeOrigin,
	strikeState,
	strikesPill,
} from "./strike-format";

const strike = { autoBanned: false, confirm: null, removedAt: null } as const;

describe("strike-format", () => {
	test("every length is one the API takes", () => {
		for (const { value } of STRIKE_BAN_LENGTHS) {
			expect(Number(value)).toBeLessThanOrEqual(STRIKE_LIMITS.maxBanMinutes);
		}
	});

	test("the count says how close the limit is", () => {
		expect(strikesPill({ active: 0, limit: 3 }).label).toBe("No strikes");
		expect(strikesPill({ active: 2, limit: 3 })).toEqual({
			label: "Strike 2 of 3",
			tone: "wait",
		});
		expect(strikesPill({ active: 3, limit: 3 }).tone).toBe("bad");
	});

	test("a strike taken back says so, whatever it did before", () => {
		expect(strikeState(strike).label).toBe("Counts");
		expect(strikeState({ ...strike, autoBanned: true }).label).toBe(
			"Banned for good"
		);
		expect(strikeState({ ...strike, confirm: "waiting" }).label).toBe(
			"Permanent ban waits"
		);
		expect(
			strikeState({ ...strike, autoBanned: true, removedAt: "2026-07-01" })
				.label
		).toBe("Taken back");
	});

	test("the origin is the server, else where it was given", () => {
		expect(strikeOrigin({ serverName: "Payload 1", source: "game" })).toBe(
			"Payload 1"
		);
		expect(strikeOrigin({ serverName: null, source: "false-ban" })).toBe(
			"False ban"
		);
	});
});
