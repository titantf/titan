/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { campaignState } from "./event-pack-state";

const TIMES = {
	endsAt: "2026-12-20T20:00:00.000Z",
	startAt: "2026-12-20T18:00:00.000Z",
};
const at = (time: string) => Date.parse(`2026-12-20T${time}:00.000Z`);
const joined = { campaign: { joined: true } };
const visitor = { campaign: { joined: false } };

describe("campaignState", () => {
	test("waits for the event to start", () => {
		expect(campaignState(visitor, TIMES, at("17:30"))).toEqual({
			kind: "locked",
			text: "Opens when the event starts, in 30 min. Join the event server then to get it.",
		});
	});

	test("is locked until the player joins the server", () => {
		expect(campaignState(visitor, TIMES, at("18:30"))).toEqual({
			kind: "locked",
			text: "Join the event server to unlock. Ends in 1 h.",
		});
	});

	test("says how long is left once joined", () => {
		expect(campaignState(joined, TIMES, at("19:15"))).toEqual({
			kind: "open",
			text: "Ends in 45 min. It counts on the event server.",
		});
	});

	test("is over at the end of the event, and when it is cancelled", () => {
		expect(campaignState(joined, TIMES, at("20:00")).kind).toBe("over");
		const cancelled = { ...TIMES, deleted: true };
		expect(campaignState(joined, cancelled, at("18:30")).kind).toBe("over");
	});

	test("a past date of a repeating event says where it goes on (#5337)", () => {
		const date = (day: number, deleted = false) => ({
			deleted,
			startAt: `2026-12-${day}T18:00:00.000Z`,
		});
		const weekly = { ...TIMES, series: [date(13), date(22, true), date(27)] };
		expect(campaignState(joined, weekly, at("21:00"))).toEqual({
			kind: "locked",
			text: "This date is over. The campaign opens again with the next one, in 6 d.",
		});
		expect(
			campaignState(joined, { ...weekly, deleted: true }, at("18:30")).text
		).toStartWith("This date is cancelled. The campaign opens again");
		// The server has moved the campaign to the date that runs.
		const running = {
			...joined,
			expiresAt: "2026-12-27T20:00:00.000Z",
			unlockAt: "2026-12-27T18:00:00.000Z",
		};
		expect(
			campaignState(running, weekly, Date.parse("2026-12-27T19:00:00.000Z"))
				.text
		).toBe(
			"This date is over. The campaign is open on another date of this event now."
		);
		// No date is left.
		const last = { ...TIMES, series: [date(13), date(27, true)] };
		expect(campaignState(joined, last, at("21:00")).kind).toBe("over");
	});
});
