// The scope of a player leaderboard: everyone (Global), a region or a country.
//
// A scope is a set of stored `Profile.country` values. A region is the union
// of its countries' values (the rule: @hype/contracts/player-regions,
// `regionOfCountry`), so every scoped query is `country: { $in: values }` on
// the {country, score, _id} index: the planner merges one index range per
// value in score order, and a board of n rows reads about n + values keys.
import type { PlayerRegion } from "@hype/contracts/player-regions";
import {
	countriesOfRegion,
	playerRegionName,
	regionOfCountry,
} from "@hype/contracts/player-regions";
import type {
	BoardScopeQuery,
	CountryRef,
	RegionRef,
} from "@hype/contracts/stats-regions";

import { countryCode, countryName, countryStoredValues } from "./countries";

export type Scope =
	| { kind: "global" }
	| { kind: "region"; region: PlayerRegion }
	| { code: string; kind: "country" };

export const GLOBAL_SCOPE: Scope = { kind: "global" };

/**
 * MongoDB merges at most this many index ranges in sort order
 * (`internalQueryMaxScansToExplode`); above it a scoped board would sort every
 * player of the scope in memory. The largest region is well below
 * (scope.test.ts pins it).
 */
export const MAX_SCOPE_VALUES = 200;

/** The validated `?region=` / `?country=` of a request as a scope. */
export function scopeOf(query: BoardScopeQuery): Scope {
	if (query.country) {
		return { code: query.country, kind: "country" };
	}
	if (query.region) {
		return { kind: "region", region: query.region };
	}
	return GLOBAL_SCOPE;
}

/** Stable cache-key part of a scope ("global", "r:sea", "c:SG"). */
export function scopeKey(scope: Scope): string {
	if (scope.kind === "region") {
		return `r:${scope.region}`;
	}
	return scope.kind === "country" ? `c:${scope.code}` : "global";
}

const REGION_VALUES = new Map<PlayerRegion, string[]>();

/** Stored `Profile.country` values of a scope; `null` = no filter (Global). */
export function scopeCountryValues(scope: Scope): string[] | null {
	if (scope.kind === "global") {
		return null;
	}
	if (scope.kind === "country") {
		return countryStoredValues(scope.code);
	}
	let values = REGION_VALUES.get(scope.region);
	if (!values) {
		values = countriesOfRegion(scope.region).flatMap(countryStoredValues);
		REGION_VALUES.set(scope.region, values);
	}
	return values;
}

/** Mongo filter on Profile for a scope (`{}` for Global). */
export function scopeFilter(scope: Scope): Record<string, unknown> {
	const values = scopeCountryValues(scope);
	return values ? { country: { $in: values } } : {};
}

/** The region of a stored `Profile.country` value (name or code); null = none. */
export function playerRegionOf(
	country: string | null | undefined
): PlayerRegion | null {
	return regionOfCountry(countryCode(country));
}

/** True when a profile with this stored country is ranked in `scope`. */
export function inScope(
	scope: Scope,
	country: string | null | undefined
): boolean {
	if (scope.kind === "global") {
		return true;
	}
	const code = countryCode(country);
	if (scope.kind === "country") {
		return code === scope.code;
	}
	return regionOfCountry(code) === scope.region;
}

export const regionRef = (region: PlayerRegion): RegionRef => ({
	id: region,
	name: playerRegionName(region),
});

export const countryRef = (code: string): CountryRef => ({
	code,
	name: countryName(code),
});
