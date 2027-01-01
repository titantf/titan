/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { isForeignTradeUrl } from "./trade-url";

const url = (partner: number) =>
	`https://steamcommunity.com/tradeoffer/new/?partner=${partner}&token=abc`;

describe("whose trade URL it is", () => {
	test("the partner is the player's own account number", () => {
		expect(isForeignTradeUrl(url(42), "76561197960265770")).toBe(false);
		expect(isForeignTradeUrl(url(43), "76561197960265770")).toBe(true);
	});

	test("an account whose id starts with 7656120 (#6680)", () => {
		expect(isForeignTradeUrl(url(2_039_734_272), "76561200000000000")).toBe(
			false
		);
		expect(isForeignTradeUrl(url(43), "76561200000000000")).toBe(true);
	});

	test("nothing saved, or an account without a SteamID64, says nothing", () => {
		expect(isForeignTradeUrl("", "76561197960265770")).toBe(false);
		expect(isForeignTradeUrl(url(43), null)).toBe(false);
		expect(isForeignTradeUrl(url(43), "sample")).toBe(false);
	});
});
