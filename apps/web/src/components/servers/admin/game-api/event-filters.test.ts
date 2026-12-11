/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { eventAuditParams } from "./event-filters";

const NONE = {
	flagged: false,
	serverId: null,
	status: null,
	steamId: "",
	type: "",
};

describe("eventAuditParams", () => {
	test("sends nothing when no filter is set", () => {
		expect(eventAuditParams(NONE)).toEqual({});
	});

	test("sends every set filter, text trimmed", () => {
		expect(
			eventAuditParams({
				flagged: true,
				serverId: "srv1",
				status: "rejected",
				steamId: " 76561198000000001 ",
				type: " items.equip ",
			})
		).toEqual({
			flagged: "1",
			serverId: "srv1",
			status: "rejected",
			steamId: "76561198000000001",
			type: "items.equip",
		});
	});

	test("keeps the filter order of the old query key", () => {
		const params = eventAuditParams({
			flagged: true,
			serverId: "srv1",
			status: "applied",
			steamId: "76561198000000001",
			type: "t",
		});
		expect(Object.keys(params)).toEqual([
			"serverId",
			"status",
			"flagged",
			"type",
			"steamId",
		]);
	});

	test("waits for a full SteamID64", () => {
		expect(eventAuditParams({ ...NONE, steamId: "7656119800" })).toEqual({});
		expect(eventAuditParams({ ...NONE, steamId: "abc" })).toEqual({});
	});

	test("ignores a type of only spaces", () => {
		expect(eventAuditParams({ ...NONE, type: "   " })).toEqual({});
	});
});
