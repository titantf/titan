import { describe, expect, test } from "bun:test";

import {
	InvalidSteamId,
	isSteamId64,
	STEAMID64_BASE,
	steamProfileUrl,
	toAccountId,
	toSteam2,
	toSteam3,
	toSteamId64,
	tryToSteamId64,
} from "./steamid";

// Account 246 → [U:1:246] → STEAM_0:0:123 → 76561197960265974.
const ID64 = "76561197960265974";

describe("toSteamId64", () => {
	test("accepts every legacy format", () => {
		expect(toSteamId64("[U:1:246]")).toBe(ID64);
		expect(toSteamId64("U:1:246")).toBe(ID64);
		expect(toSteamId64("STEAM_0:0:123")).toBe(ID64);
		expect(toSteamId64("STEAM_1:0:123")).toBe(ID64);
		expect(toSteamId64(" 246 ")).toBe(ID64);
		expect(toSteamId64(246)).toBe(ID64);
		expect(toSteamId64(ID64)).toBe(ID64);
		expect(toSteamId64(BigInt(ID64))).toBe(ID64);
		expect(toSteamId64("STEAM_0:1:123")).toBe("76561197960265975");
	});

	test("rejects garbage and out-of-range ids", () => {
		for (const bad of [
			"",
			"abc",
			"[U:2:1]",
			"STEAM_0:2:1",
			"-1",
			"4294967296", // > max account id, < base
			(STEAMID64_BASE + 0x1_00_00_00_00n).toString(),
		]) {
			expect(() => toSteamId64(bad)).toThrow(InvalidSteamId);
		}
		expect(() => toSteamId64(-5)).toThrow(InvalidSteamId);
		expect(() => toSteamId64(1.5)).toThrow(InvalidSteamId);
		expect(tryToSteamId64("nope")).toBeNull();
		expect(tryToSteamId64(null)).toBeNull();
		expect(tryToSteamId64("[U:1:246]")).toBe(ID64);
	});
});

describe("conversions", () => {
	test("round-trips between formats", () => {
		expect(toAccountId(ID64)).toBe(246);
		expect(toSteam3(ID64)).toBe("[U:1:246]");
		expect(toSteam2(ID64)).toBe("STEAM_0:0:123");
		expect(toSteam2(ID64, 1)).toBe("STEAM_1:0:123");
		expect(toSteamId64(toSteam3(ID64))).toBe(ID64);
		expect(toSteamId64(toSteam2(ID64))).toBe(ID64);
		expect(steamProfileUrl("[U:1:246]")).toBe(
			`https://steamcommunity.com/profiles/${ID64}`
		);
	});

	test("STEAM_ ids in any ASCII case, never with a long s look-alike", () => {
		expect(tryToSteamId64("steam_0:0:123")).toBe(ID64);
		expect(tryToSteamId64("Steam_1:0:123")).toBe(ID64);
		expect(tryToSteamId64("ſTEAM_0:0:123")).toBeNull();
	});

	test("isSteamId64 only accepts canonical individual ids", () => {
		expect(isSteamId64(ID64)).toBe(true);
		expect(isSteamId64("246")).toBe(false);
		expect(isSteamId64(Number(ID64))).toBe(false);
		expect(isSteamId64("99999999999999999")).toBe(false);
	});
});
