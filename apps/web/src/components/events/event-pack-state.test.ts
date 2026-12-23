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
});
