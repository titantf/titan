/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { eventAuditParams, playerUnread } from "./event-filters";

const NONE = {
	flagged: false,
	serverId: null,
	status: null,
	steamId: "",
	type: "",
};

describe("playerUnread", () => {
	test("true for text the audit cannot filter by", () => {
		for (const typed of [
			"abc",
			"7656119800",
			"https://steamcommunity.com/id/some-player",
		]) {
			expect(playerUnread(typed)).toBe(true);
		}
	});

	test("false for a full SteamID, a profile link and an empty box", () => {
		for (const typed of [
			"",
			"  ",
			"[U:1:1]",
			"https://steamcommunity.com/profiles/76561197960265729/",
		]) {
			expect(playerUnread(typed)).toBe(false);
		}
	});
});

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

	test("waits for a full SteamID", () => {
		expect(eventAuditParams({ ...NONE, steamId: "7656119800" })).toEqual({});
		expect(eventAuditParams({ ...NONE, steamId: "abc" })).toEqual({});
	});

	test("reads every SteamID format and profile links as a SteamID64", () => {
		const want = { steamId: "76561197960265729" };
		for (const typed of [
			"STEAM_0:1:0",
			"[U:1:1]",
			"U:1:1",
			" 76561197960265729 ",
			"https://steamcommunity.com/profiles/76561197960265729/",
		]) {
			expect(eventAuditParams({ ...NONE, steamId: typed })).toEqual(want);
		}
	});

	test("ignores a type of only spaces", () => {
		expect(eventAuditParams({ ...NONE, type: "   " })).toEqual({});
	});
});
