import { describe, expect, test } from "bun:test";
import type {
	FavoriteServerDto,
	FavoriteServerList,
} from "@hype/contracts/push";

import {
	applyFavorite,
	FAVORITES_PARAM,
	favoritesInSearch,
	starLabel,
	withFavoritesParam,
} from "./favorites-model";

const fav = (
	serverId: string,
	over: Partial<FavoriteServerDto> = {}
): FavoriteServerDto => ({
	address: `${serverId}.example:27015`,
	createdAt: "2026-12-01T00:00:00.000Z",
	live: null,
	name: `Server ${serverId}`,
	seedingAlerts: true,
	serverId,
	...over,
});

const list = (...items: FavoriteServerDto[]): FavoriteServerList => ({
	items,
	nextCursor: null,
});

const seed = { address: "c.example:27015", name: "Charlie" };
const now = new Date("2026-12-15T10:00:00.000Z");

describe("the star's words", () => {
	test("add, remove, and sign in first", () => {
		expect(starLabel(false, true)).toBe("Add to favourites");
		expect(starLabel(true, true)).toBe("Remove from favourites");
		expect(starLabel(false, false)).toBe("Sign in to add to favourites");
	});
});

describe("applyFavorite: the list as the account will have it", () => {
	const before = list(fav("b"), fav("a", { seedingAlerts: false }));

	test("a new favourite goes first with alerts on", () => {
		const after = applyFavorite(before, "c", { favorited: true }, seed, now);
		expect(after.items.map((f) => f.serverId)).toEqual(["c", "b", "a"]);
		expect(after.items[0]).toEqual({
			address: "c.example:27015",
			createdAt: "2026-12-15T10:00:00.000Z",
			live: null,
			name: "Charlie",
			seedingAlerts: true,
			serverId: "c",
		});
	});

	test("a new favourite keeps an alert asked off", () => {
		const after = applyFavorite(
			before,
			"c",
			{ favorited: true, seedingAlerts: false },
			seed,
			now
		);
		expect(after.items[0]?.seedingAlerts).toBe(false);
	});

	test("removing one takes it out; removing a stranger changes nothing", () => {
		const after = applyFavorite(before, "b", { favorited: false }, seed, now);
		expect(after.items.map((f) => f.serverId)).toEqual(["a"]);
		expect(applyFavorite(before, "z", { favorited: false }, seed, now)).toBe(
			before
		);
	});

	test("favouriting a favourite again keeps it where it is", () => {
		expect(applyFavorite(before, "a", { favorited: true }, seed, now)).toBe(
			before
		);
		const switched = applyFavorite(
			before,
			"a",
			{ favorited: true, seedingAlerts: true },
			seed,
			now
		);
		expect(switched.items.map((f) => [f.serverId, f.seedingAlerts])).toEqual([
			["b", true],
			["a", true],
		]);
	});

	test("the list it was given is never changed", () => {
		applyFavorite(before, "c", { favorited: true }, seed, now);
		applyFavorite(before, "b", { favorited: false }, seed, now);
		expect(before.items.map((f) => f.serverId)).toEqual(["b", "a"]);
	});
});

describe("the Favourites filter in the address", () => {
	test("reads ?favourites=1 only", () => {
		expect(favoritesInSearch("?favourites=1")).toBe(true);
		expect(favoritesInSearch("?connect=a:1&favourites=1")).toBe(true);
		expect(favoritesInSearch("?favourites=0")).toBe(false);
		expect(favoritesInSearch("")).toBe(false);
		expect(FAVORITES_PARAM).toBe("favourites");
	});

	test("sets and clears it, keeping the rest of the address", () => {
		expect(withFavoritesParam("/servers", true)).toBe("/servers?favourites=1");
		expect(withFavoritesParam("/servers/asia?connect=a.b%3A1#list", true)).toBe(
			"/servers/asia?connect=a.b%3A1&favourites=1#list"
		);
		expect(withFavoritesParam("/servers?favourites=1", false)).toBe("/servers");
		expect(
			withFavoritesParam("https://titan.tf/servers?favourites=1&x=2", false)
		).toBe("/servers?x=2");
	});
});
