import { describe, expect, test } from "bun:test";
import type { ProfileRef } from "../src";
import { isSteamId64, parseProfile, steamId64Schema } from "../src";

const GABEN = "76561197960287930";

describe("isSteamId64", () => {
	test("accepts individual accounts", () => {
		expect(isSteamId64(GABEN)).toBe(true);
		expect(isSteamId64("76561197960265729")).toBe(true);
		expect(isSteamId64("76561202255233023")).toBe(true);
	});

	test("refuses account 0, ids past 32 bits, other lengths and non-digits", () => {
		for (const value of [
			"76561197960265728",
			"76561202255233024",
			"7656119796028793",
			"765611979602879300",
			"7656119796028793x",
			" 76561197960287930",
			"",
		]) {
			expect(isSteamId64(value)).toBe(false);
		}
		expect(steamId64Schema.safeParse("123").success).toBe(false);
	});
});

describe("parseProfile", () => {
	test("reads profile links in the forms players paste", () => {
		const vanity: ProfileRef = { kind: "vanity", vanity: "robinwalker" };
		for (const link of [
			"https://steamcommunity.com/id/robinwalker",
			"https://steamcommunity.com/id/robinwalker/",
			"http://www.steamcommunity.com/id/robinwalker/inventory/#440",
			"steamcommunity.com/id/robinwalker?l=english",
			"  HTTPS://STEAMCOMMUNITY.COM/id/robinwalker  ",
		]) {
			expect(parseProfile(link)).toEqual(vanity);
		}
		expect(
			parseProfile(`https://steamcommunity.com/profiles/${GABEN}/`)
		).toEqual({ kind: "steam-id", steamId: GABEN });
	});

	test("reads a bare SteamID64 or profile name", () => {
		expect(parseProfile(GABEN)).toEqual({ kind: "steam-id", steamId: GABEN });
		expect(parseProfile("gabelogannewell")).toEqual({
			kind: "vanity",
			vanity: "gabelogannewell",
		});
	});

	test("refuses anything else", () => {
		for (const input of [
			"",
			"a",
			"https://example.com/id/robinwalker",
			"https://steamcommunity.com/profiles/robinwalker",
			"https://steamcommunity.com/groups/valve",
			"robin walker",
			"x".repeat(33),
			`https://steamcommunity.com/id/${"x".repeat(200)}`,
		]) {
			expect(parseProfile(input)).toBeNull();
		}
	});
});
