/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { titanTradeUrl } from "./titan-trade-url";

describe("titanTradeUrl", () => {
	test("opens the new offer page for the account the server named (#1525)", () => {
		const partner = "64b7f0c2a1d3e4f5a6b7c8d9";
		const secret = "aB3dE5gH";
		const url = titanTradeUrl("https://titan.tf", { partner, secret });
		expect(url).toBe(
			`https://titan.tf/trading/new?partner=${partner}&secret=${secret}`
		);
	});
});
