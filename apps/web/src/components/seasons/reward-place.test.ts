/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { SeasonDto } from "@hype/contracts/progression";
import { placeMark } from "./reward-place";

type Season = Pick<SeasonDto, "rewardsPaidAt" | "status">;

const running: Season = { rewardsPaidAt: null, status: "active" };
const over: Season = { rewardsPaidAt: null, status: "frozen" };
const paidOut: Season = {
	rewardsPaidAt: "2027-02-28T00:05:00.000Z",
	status: "frozen",
};

describe("placeMark", () => {
	test("a running season marks the place held now, never as paid", () => {
		expect(placeMark(running, { rank: 23 }, null)?.mark).toBe("now");
		expect(placeMark(running, { rank: 23 }, null)?.tier.from).toBe(11);
	});

	test("an ended season marks the final place until it is paid", () => {
		expect(placeMark(over, { rank: 23 }, null)?.mark).toBe("final");
		expect(placeMark(paidOut, { rank: 23 }, { rank: 23 })?.mark).toBe("paid");
	});

	test("the paid place wins over the standing", () => {
		expect(placeMark(paidOut, { rank: 90 }, { rank: 1 })?.tier.from).toBe(1);
	});

	test("no mark without a paid place", () => {
		expect(placeMark(running, null, null)).toBeNull();
		expect(placeMark(running, { rank: 0 }, null)).toBeNull();
		expect(placeMark(running, { rank: 101 }, null)).toBeNull();
		expect(placeMark(paidOut, { rank: 23 }, null)).toBeNull();
	});
});
