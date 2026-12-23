/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	connectTarget,
	favoriteArgs,
	findFavorite,
	isFavoriteIn,
	isListedAddress,
	isValidHost,
	playedServer,
	serverName,
} from "./servers";
import type { FavoriteServer, Server } from "./types";

const server = (over: Partial<Server>): Server => ({
	address: "20.205.106.123:27015",
	alias: "titan.tf HK | MvM",
	countryId: "HK",
	featured: false,
	host: "Azure",
	id: "f4a2",
	live: true,
	region: "SEA",
	regionName: "",
	serverId: "6b20307deaa40c38ba9df4a2",
	state: null,
	tags: [],
	...over,
});

const fav = (address: string, serverId = ""): FavoriteServer => ({
	address,
	name: "x",
	serverId,
});

describe("isValidHost (same rule as validate_address)", () => {
	test("accepts addresses and dialable aliases", () => {
		for (const ok of [
			"74.91.123.229:27015",
			"eu1.titan.tf:27015",
			"[2001:db8::1]:27015",
			"us1.titan.tf",
			"1.2.3.4",
			" 1.2.3.4:27015 ",
			"1.2.3.4:+27015",
		]) {
			expect(isValidHost(ok)).toBe(true);
		}
	});

	test("refuses display names and bad ports", () => {
		for (const bad of [
			"",
			"   ",
			":27015",
			"1.2.3.4:0",
			"1.2.3.4:99999",
			"1.2.3.4:x",
			"1.2.3.4:",
			"evil/../x:1",
			"a b:1",
			"x:27015;rm",
			"a/b",
			"titan.tf HK | MvM",
			"titan.tf HK | x1000",
			"EU #1",
			"x".repeat(254),
		]) {
			expect(isValidHost(bad)).toBe(false);
		}
	});
});

describe("connectTarget", () => {
	test("a display-name alias falls back to the address", () => {
		expect(connectTarget(server({}))).toBe("20.205.106.123:27015");
		expect(
			connectTarget(
				server({ address: "20.239.95.250:27015", alias: "titan.tf HK | x1000" })
			)
		).toBe("20.239.95.250:27015");
	});

	test("a host alias still wins; empty uses the address", () => {
		expect(connectTarget(server({ alias: "eu1.titan.tf:27015" }))).toBe(
			"eu1.titan.tf:27015"
		);
		expect(connectTarget(server({ alias: " us1.titan.tf " }))).toBe(
			"us1.titan.tf"
		);
		expect(connectTarget(server({ alias: "" }))).toBe("20.205.106.123:27015");
	});
});

describe("isListedAddress", () => {
	const list = [
		server({}),
		server({ address: "203.0.113.9:27015", alias: "sea3.titan.tf:27015" }),
	];
	test("the address and a dialable alias of a listed server", () => {
		expect(isListedAddress(list, "20.205.106.123:27015")).toBe(true);
		expect(isListedAddress(list, "SEA3.titan.tf:27015")).toBe(true);
		expect(isListedAddress(list, "203.0.113.9:27015")).toBe(true);
	});
	test("the site's numeric link to a server listed by name (#1457)", () => {
		const named = [
			server({
				address: "mvm.titan.tf:27015",
				connectUrl: "steam://connect/203.0.113.5:27015",
			}),
		];
		expect(isListedAddress(named, "203.0.113.5:27015")).toBe(true);
		expect(isListedAddress(named, "mvm.titan.tf:27015")).toBe(true);
		expect(isListedAddress(named, "203.0.113.5:27016")).toBe(false);
	});

	test("nothing else, not even another port on the same machine", () => {
		expect(isListedAddress(list, "20.205.106.123:27016")).toBe(false);
		expect(isListedAddress(list, "20.205.106.123")).toBe(false);
		expect(isListedAddress(list, "sea3.titan.tf.evil.example")).toBe(false);
		expect(isListedAddress([], "20.205.106.123:27015")).toBe(false);
	});
});

describe("favourites", () => {
	const mvm = server({});

	test("old favourites keep matching", () => {
		expect(isFavoriteIn([fav("20.205.106.123:27015")], mvm)).toBe(true);
		const host = server({ alias: "eu1.titan.tf:27015" });
		expect(isFavoriteIn([fav("eu1.titan.tf:27015")], host)).toBe(true);
		expect(isFavoriteIn([fav(host.address)], host)).toBe(true);
		expect(isFavoriteIn([fav("1.1.1.1:27015")], mvm)).toBe(false);
	});

	test("the server id matches after the server moved", () => {
		const saved = fav("9.9.9.9:27015", mvm.serverId);
		expect(findFavorite([fav("1.1.1.1:27015"), saved], mvm)).toBe(saved);
		expect(isFavoriteIn([fav("9.9.9.9:27015", "other")], mvm)).toBe(false);
	});

	test("toggle arguments carry a dialable address and the id", () => {
		expect(
			favoriteArgs(
				server({ state: { hostname: "MvM x1000" } as Server["state"] })
			)
		).toEqual({
			address: "20.205.106.123:27015",
			name: "MvM x1000",
			serverId: "6b20307deaa40c38ba9df4a2",
		});
		expect(isValidHost(favoriteArgs(mvm).address)).toBe(true);
		expect(favoriteArgs(mvm).name).toBe("titan.tf HK | MvM");
	});

	test("serverName prefers the hostname", () => {
		expect(serverName(server({ alias: "", state: null }))).toBe(
			"20.205.106.123:27015"
		);
	});
});

describe("playedServer (#758)", () => {
	const list = [server({}), server({ address: "1.2.3.4:27015", id: "b" })];

	test("finds the listed server at the address played on", () => {
		expect(playedServer(list, " 1.2.3.4:27015 ")?.id).toBe("b");
	});

	test("an unlisted address, no address or no list finds none", () => {
		expect(playedServer(list, "9.9.9.9:27015")).toBeUndefined();
		expect(playedServer(list, "")).toBeUndefined();
		expect(playedServer(undefined, "1.2.3.4:27015")).toBeUndefined();
	});
});
