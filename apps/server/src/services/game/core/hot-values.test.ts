// Hot values (./hot-values.ts): the flat strings the plugin reads, the
// registered hot paths and the sections a commit changed only through them.
import { describe, expect, test } from "bun:test";

import type { SectionName } from "@hype/game-contract";

import { flatValue, hotOnlySections, isHotPath } from "./hot-values";

describe("flatValue", () => {
	test("booleans become 1 / 0, numbers and strings their text", () => {
		expect(flatValue(true)).toBe("1");
		expect(flatValue(false)).toBe("0");
		expect(flatValue(1250)).toBe("1250");
		expect(flatValue("gold")).toBe("gold");
	});
});

describe("isHotPath", () => {
	test("matches a registered path and its wildcard segments only", () => {
		expect(isHotPath("bounty.openCents")).toBe(true);
		expect(isHotPath("challenges.items.abc.progress")).toBe(true);
		expect(isHotPath("bounty.other")).toBe(false);
		expect(isHotPath("challenges.items.abc")).toBe(false);
	});
});

describe("hotOnlySections", () => {
	test("lists sections whose hot values changed without a touch, sorted", () => {
		const hot = new Map<string, Record<string, string>>([
			["a", { "community.contribution": "3", "bounty.openCents": "10" }],
			["b", { "bounty.openCents": "5" }],
		]);
		const touched = new Map<string, Set<SectionName>>([
			["b", new Set<SectionName>(["bounty"])],
		]);
		expect(hotOnlySections({ hot, touched })).toEqual([
			{ sections: ["bounty", "community"], steamId: "a" },
		]);
	});

	test("is empty without hot values", () => {
		expect(hotOnlySections({ hot: new Map(), touched: new Map() })).toEqual([]);
	});
});
