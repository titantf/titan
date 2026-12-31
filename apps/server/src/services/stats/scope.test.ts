// Pure rules of the regional leaderboards: the country → region map against
// the site's country list, the stored values a scope matches, the region
// standings sums and the player docs.
//   cd apps/server && bun test src/services/stats/scope.test.ts
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	countriesOfRegion,
	PLAYER_REGIONS,
	regionCountryCodes,
	regionOfCountry,
} from "@hype/contracts/player-regions";
import type { CountryRow } from "@hype/contracts/stats";
import { GLOBAL_RANK_CAP } from "@hype/contracts/stats-regions";

import {
	countryCode,
	countryStoredValues,
	isKnownCountryCode,
} from "./countries";
import { COUNTRY_NAMES } from "./country-names";
import {
	GLOBAL_SCOPE,
	inScope,
	MAX_SCOPE_VALUES,
	playerRegionOf,
	scopeCountryValues,
	scopeFilter,
	scopeKey,
	scopeOf,
} from "./scope";
import { regionStandingsOf } from "./standings";

describe("country → region map", () => {
	test("every country code the site knows maps to a region, and no other code does", () => {
		const site = Object.keys(COUNTRY_NAMES).sort();
		expect(regionCountryCodes()).toEqual(site);
		for (const code of site) {
			expect(regionOfCountry(code)).not.toBeNull();
			expect(isKnownCountryCode(code)).toBe(true);
		}
	});

	test("the regions partition the country list", () => {
		const all = PLAYER_REGIONS.flatMap((r) => [...countriesOfRegion(r.id)]);
		expect(all).toHaveLength(Object.keys(COUNTRY_NAMES).length);
		expect(new Set(all).size).toBe(all.length);
	});

	test("a profile's stored country (code or legacy name) resolves to its region", () => {
		expect(playerRegionOf("SG")).toBe("sea");
		expect(playerRegionOf("Singapore")).toBe("sea");
		expect(playerRegionOf("United Kingdom")).toBe("eu");
		expect(playerRegionOf("Russian Federation")).toBe("eu");
		expect(playerRegionOf("United States")).toBe("na");
		expect(playerRegionOf("Taiwan, Province of China")).toBe("asia");
		for (const stored of ["AN", "CW", "Curaçao", "Netherlands Antilles"]) {
			expect(playerRegionOf(stored)).toBe("na");
		}
		expect(playerRegionOf("")).toBeNull();
		expect(playerRegionOf(null)).toBeNull();
		expect(playerRegionOf("Unknown Country")).toBeNull();
		expect(playerRegionOf("Atlantis")).toBeNull();
	});
});

describe("stored country values", () => {
	test("a country is its ISO code, its legacy name and its aliases", () => {
		expect(countryStoredValues("DE")).toEqual(["DE", "Germany"]);
		expect(countryStoredValues("TW")).toEqual([
			"TW",
			"Taiwan",
			"Taiwan, Province of China",
		]);
		expect(countryStoredValues("ZZ")).toEqual([]);
		expect(isKnownCountryCode("de")).toBe(false);
		// The alias still resolves in any case (the countries board merges it).
		expect(countryCode("taiwan, province of china")).toBe("TW");
	});

	test("every stored value of a scope resolves back into that scope", () => {
		for (const { id } of PLAYER_REGIONS) {
			const scope = { kind: "region", region: id } as const;
			const values = scopeCountryValues(scope) ?? [];
			expect(values.length).toBeGreaterThan(0);
			expect(new Set(values).size).toBe(values.length);
			for (const value of values) {
				expect(playerRegionOf(value)).toBe(id);
				expect(inScope(scope, value)).toBe(true);
			}
		}
	});

	test("no value belongs to two regions", () => {
		const seen = new Set<string>();
		for (const { id } of PLAYER_REGIONS) {
			for (const value of scopeCountryValues({ kind: "region", region: id }) ??
				[]) {
				expect(seen.has(value)).toBe(false);
				seen.add(value);
			}
		}
	});

	test("a region stays within what MongoDB merges in sort order", () => {
		for (const { id } of PLAYER_REGIONS) {
			expect(
				scopeCountryValues({ kind: "region", region: id })?.length ?? 0
			).toBeLessThanOrEqual(MAX_SCOPE_VALUES);
		}
	});
});

describe("scopes", () => {
	test("query → scope, cache key and filter", () => {
		expect(scopeOf({})).toEqual(GLOBAL_SCOPE);
		expect(scopeOf({ region: "sea" })).toEqual({
			kind: "region",
			region: "sea",
		});
		expect(scopeOf({ country: "SG" })).toEqual({ code: "SG", kind: "country" });
		expect(scopeKey(GLOBAL_SCOPE)).toBe("global");
		expect(scopeKey({ kind: "region", region: "eu" })).toBe("r:eu");
		expect(scopeKey({ code: "SG", kind: "country" })).toBe("c:SG");
		expect(scopeFilter(GLOBAL_SCOPE)).toEqual({});
		expect(scopeFilter({ code: "SG", kind: "country" })).toEqual({
			country: { $in: ["SG", "Singapore"] },
		});
	});

	test("a player is in the Global scope, their region and their country only", () => {
		const sea = { kind: "region", region: "sea" } as const;
		const eu = { kind: "region", region: "eu" } as const;
		const sg = { code: "SG", kind: "country" } as const;
		const my = { code: "MY", kind: "country" } as const;
		for (const stored of ["SG", "Singapore"]) {
			expect(inScope(GLOBAL_SCOPE, stored)).toBe(true);
			expect(inScope(sea, stored)).toBe(true);
			expect(inScope(sg, stored)).toBe(true);
			expect(inScope(eu, stored)).toBe(false);
			expect(inScope(my, stored)).toBe(false);
		}
		// No country: Global only.
		for (const stored of ["", null, undefined, "Unknown Country"]) {
			expect(inScope(GLOBAL_SCOPE, stored)).toBe(true);
			expect(inScope(sea, stored)).toBe(false);
			expect(inScope(sg, stored)).toBe(false);
		}
	});
});

describe("region standings (sums of the country rows)", () => {
	const player = (steamId: string) => ({
		avatar: "",
		flair: null,
		name: steamId,
		nameColor: "",
		steamId,
	});
	const country = (
		code: string | null,
		players: number,
		score: number,
		top: [string, number] | null
	): CountryRow => ({
		assists: 0,
		averageScore: players ? Math.round(score / players) : 0,
		battlepassKillingCamp: 0,
		code,
		contractsCompleted: 0,
		credits: 0,
		deaths: 0,
		gems: 0,
		kdr: 0,
		kills: 0,
		level: 1,
		name: code ?? "Somewhere",
		players,
		questsCompleted: 0,
		rank: 0,
		region: regionOfCountry(code),
		roundsWon: 0,
		score,
		topPlayer: top ? { player: player(top[0]), score: top[1] } : null,
	});

	test("players and XP add up per region; average and top player follow", () => {
		const rows = regionStandingsOf([
			country("SG", 3, 900, ["sg-best", 500]),
			country("MY", 1, 101, ["my-best", 101]),
			country("DE", 2, 4000, ["de-best", 3000]),
			country("GB", 2, 1000, ["gb-best", 3000]),
			// No known code: counted on the countries page, in no region.
			country(null, 5, 99_999, ["nowhere", 99_999]),
		]);
		expect(rows.map((r) => r.id)).toEqual([
			"eu",
			"sea",
			"na",
			"sa",
			"oce",
			"asia",
			"mea",
		]);
		expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 6, 7]);
		expect(rows[0]).toMatchObject({
			averageScore: 1250,
			countries: 2,
			name: "Europe",
			players: 4,
			score: 5000,
		});
		// Level on XP: the lower SteamID.
		expect(rows[0]?.topPlayer?.player.steamId).toBe("de-best");
		expect(rows[1]).toMatchObject({
			// 1001 / 4 = 250.25
			averageScore: 250,
			countries: 2,
			name: "Southeast Asia",
			players: 4,
			score: 1001,
		});
		expect(rows[1]?.topPlayer).toEqual({
			player: player("sg-best"),
			score: 500,
		});
		expect(rows[2]).toMatchObject({
			averageScore: 0,
			countries: 0,
			id: "na",
			players: 0,
			score: 0,
			topPlayer: null,
		});
		const total = rows.reduce((sum, r) => sum + r.players, 0);
		expect(total).toBe(8);
	});
});

describe("player docs", () => {
	const docs = readFileSync(
		join(
			import.meta.dir,
			"../../../../fumadocs/content/docs/community/leaderboards.mdx"
		),
		"utf8"
	);

	test("the docs name every region and the numbers the code uses", () => {
		for (const region of PLAYER_REGIONS) {
			expect(docs).toContain(`**${region.name}**`);
		}
		expect(docs).toContain(`top ${GLOBAL_RANK_CAP.toLocaleString("en-US")}`);
		expect(docs).toContain("region of the country on your profile");
		expect(docs).toContain("?region=sea");
		expect(docs).toContain("?country=SG");
	});
});
