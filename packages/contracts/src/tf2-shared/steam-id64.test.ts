import { describe, expect, test } from "bun:test";

import { partnerPlayerSchema } from "../partner-xp";
import { steamId64Schema } from "./ids";
import { isSteamId64 } from "./steam-id64";

describe("the SteamID64 of a player", () => {
	test("every account number of 32 bits, also the ones that start with 7656120 (#6680)", () => {
		for (const id of [
			"76561197960265729",
			"76561199999999999",
			"76561200000000000",
			"76561202255233023",
		]) {
			expect(isSteamId64(id)).toBe(true);
			expect(steamId64Schema.safeParse(id).success).toBe(true);
			expect(
				partnerPlayerSchema.safeParse({ seconds: 60, steamId: id }).success
			).toBe(true);
		}
	});

	test("nothing outside of them", () => {
		for (const id of [
			"",
			"76561197960265728",
			"76561202255233024",
			"76561203000000000",
			"7656120000000000",
			"765612000000000000",
			"7656120000000000x",
			"12345678901234567",
		]) {
			expect(isSteamId64(id)).toBe(false);
			expect(steamId64Schema.safeParse(id).success).toBe(false);
		}
	});
});
