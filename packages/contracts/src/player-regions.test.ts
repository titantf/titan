// The player region rule (regional leaderboards): a pure map from a profile's
// ISO country code to one of the player-facing regions.
//   cd packages/contracts && bun test src/player-regions.test.ts
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { PlayerRegion } from "./player-regions";
import {
	countriesOfRegion,
	isPlayerRegion,
	PLAYER_REGIONS,
	playerRegionName,
	regionCountryCodes,
	regionOfCountry,
} from "./player-regions";

const ISO2 = /^[A-Z]{2}$/u;
const IMPORT_RE = /^(?:import|export)\s[^;]*?from\s+"(?<spec>[^"]+)";/gmu;
/** Country codes the site knows (the server's COUNTRY_NAMES; pinned there too). */
const KNOWN_CODES = 243;

describe("player regions", () => {
	test("the list: ids, names and order", () => {
		expect(PLAYER_REGIONS.map((r) => r.id)).toEqual([
			"sea",
			"eu",
			"na",
			"sa",
			"oce",
			"asia",
			"mea",
		]);
		expect(playerRegionName("sea")).toBe("Southeast Asia");
		expect(playerRegionName("eu")).toBe("Europe");
		expect(playerRegionName("na")).toBe("North America");
		expect(new Set(PLAYER_REGIONS.map((r) => r.name)).size).toBe(
			PLAYER_REGIONS.length
		);
	});

	test("every region has countries and every code belongs to exactly one region", () => {
		const seen = new Map<string, PlayerRegion>();
		for (const { id } of PLAYER_REGIONS) {
			const codes = countriesOfRegion(id);
			expect(codes.length).toBeGreaterThan(0);
			expect([...codes]).toEqual([...codes].sort());
			for (const code of codes) {
				expect(code).toMatch(ISO2);
				expect(seen.has(code)).toBe(false);
				seen.set(code, id);
			}
		}
		expect(seen.size).toBe(KNOWN_CODES);
		expect(regionCountryCodes()).toEqual([...seen.keys()].sort());
		for (const [code, region] of seen) {
			expect(regionOfCountry(code)).toBe(region);
		}
	});

	test("continental groups, not game server regions", () => {
		const cases: [string, PlayerRegion][] = [
			["SG", "sea"],
			["MY", "sea"],
			["PH", "sea"],
			["ID", "sea"],
			["DE", "eu"],
			["FR", "eu"],
			// The game servers have their own UK and RU regions; players do not.
			["GB", "eu"],
			["RU", "eu"],
			["TR", "eu"],
			["US", "na"],
			["CA", "na"],
			["MX", "na"],
			["BR", "sa"],
			["AR", "sa"],
			["AU", "oce"],
			["NZ", "oce"],
			["JP", "asia"],
			["CN", "asia"],
			["IN", "asia"],
			["AE", "mea"],
			["ZA", "mea"],
			["EG", "mea"],
		];
		for (const [code, region] of cases) {
			expect(regionOfCountry(code)).toBe(region);
		}
	});

	test("codes are case-insensitive and trimmed", () => {
		expect(regionOfCountry("sg")).toBe("sea");
		expect(regionOfCountry(" Sg ")).toBe("sea");
		expect(regionOfCountry("gb")).toBe("eu");
	});

	test("no country, a name or an unknown code has no region", () => {
		expect(regionOfCountry(null)).toBeNull();
		expect(regionOfCountry(undefined)).toBeNull();
		expect(regionOfCountry("")).toBeNull();
		expect(regionOfCountry("  ")).toBeNull();
		// Names are resolved to codes by the server before the rule is applied.
		expect(regionOfCountry("Singapore")).toBeNull();
		expect(regionOfCountry("Unknown Country")).toBeNull();
		// Not ISO codes (the server registry's "UK" is the country GB).
		expect(regionOfCountry("UK")).toBeNull();
		expect(regionOfCountry("ZZ")).toBeNull();
		expect(regionOfCountry("S")).toBeNull();
		expect(regionOfCountry("SGP")).toBeNull();
	});

	test("region ids are validated exactly", () => {
		expect(isPlayerRegion("sea")).toBe(true);
		expect(isPlayerRegion("SEA")).toBe(false);
		expect(isPlayerRegion("us")).toBe(false);
		expect(isPlayerRegion("")).toBe(false);
		expect(isPlayerRegion(null)).toBe(false);
		expect(countriesOfRegion("nowhere" as PlayerRegion)).toEqual([]);
	});

	test("the module is import-free (clients load it without zod)", () => {
		const source = readFileSync(
			new URL("player-regions.ts", import.meta.url),
			"utf8"
		);
		expect([...source.matchAll(IMPORT_RE)].map((m) => m[1])).toEqual([]);
	});
});
