/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import type { StaffRow } from "@hype/contracts/admin";

import { filterTeam, sortTeam, steamId64From, teamSortOf } from "./team-filter";

const member = (
	id: string,
	name: string,
	role: string,
	extra: Partial<StaffRow> = {}
): StaffRow => ({
	expiresAt: null,
	flags: "",
	id,
	image: null,
	name,
	nickname: "",
	role,
	steamId: `7656119800000000${id}`,
	...extra,
});

const zed = member("1", "zed", "root");
const anna = member("2", "Anna", "admin", { nickname: "Sunny" });
const Bo = member("3", "Bo", "mod", {
	expiresAt: "2027-03-01T00:00:00.000Z",
	steamId: "76561198000004321",
});
const carl = member("4", "carl", "mod", {
	expiresAt: "2026-12-10T00:00:00.000Z",
});
const TEAM = [zed, anna, Bo, carl];

const names = (rows: StaffRow[]) => rows.map((r) => r.name);

describe("steamId64From", () => {
	test("Steam3 and Steam2 become SteamID64", () => {
		expect(steamId64From("[U:1:39738593]")).toBe("76561198000004321");
		expect(steamId64From("U:1:39738593")).toBe("76561198000004321");
		expect(steamId64From("STEAM_0:1:19869296")).toBe("76561198000004321");
		expect(steamId64From("steam_1:1:19869296")).toBe("76561198000004321");
	});

	test("anything else is not a SteamID in another format", () => {
		expect(steamId64From("76561198000004321")).toBeNull();
		expect(steamId64From("anna")).toBeNull();
		expect(steamId64From("")).toBeNull();
	});
});

describe("filterTeam", () => {
	test("empty search keeps everyone", () => {
		expect(filterTeam(TEAM, "")).toBe(TEAM);
		expect(filterTeam(TEAM, "   ")).toBe(TEAM);
	});

	test("by name, without regard to case", () => {
		expect(names(filterTeam(TEAM, "AN"))).toEqual(["Anna"]);
		expect(names(filterTeam(TEAM, "zed"))).toEqual(["zed"]);
	});

	test("by nickname", () => {
		expect(names(filterTeam(TEAM, "sunny"))).toEqual(["Anna"]);
	});

	test("by role, in the words the page uses", () => {
		expect(names(filterTeam(TEAM, "owner"))).toEqual(["zed"]);
		expect(names(filterTeam(TEAM, "moderator"))).toEqual(["Bo", "carl"]);
		expect(names(filterTeam(TEAM, "mod"))).toEqual(["Bo", "carl"]);
		expect(names(filterTeam(TEAM, "admin"))).toEqual(["Anna"]);
	});

	test("by SteamID64 (part or whole) and by other SteamID formats", () => {
		expect(names(filterTeam(TEAM, "76561198000004321"))).toEqual(["Bo"]);
		expect(names(filterTeam(TEAM, "0004321"))).toEqual(["Bo"]);
		expect(names(filterTeam(TEAM, "[U:1:39738593]"))).toEqual(["Bo"]);
		expect(names(filterTeam(TEAM, "STEAM_0:1:19869296"))).toEqual(["Bo"]);
	});

	test("every word must match", () => {
		expect(names(filterTeam(TEAM, "mod carl"))).toEqual(["carl"]);
		expect(filterTeam(TEAM, "mod anna")).toEqual([]);
		expect(filterTeam(TEAM, "nobody")).toEqual([]);
	});
});

describe("sortTeam", () => {
	test("name: A to Z without regard to case", () => {
		expect(names(sortTeam(TEAM, "name"))).toEqual([
			"Anna",
			"Bo",
			"carl",
			"zed",
		]);
	});

	test("ends: soonest first, permanent roles last (by name)", () => {
		expect(names(sortTeam(TEAM, "ends"))).toEqual([
			"carl",
			"Bo",
			"Anna",
			"zed",
		]);
	});

	test("does not change the list it was given", () => {
		const before = [...TEAM];
		sortTeam(TEAM, "ends");
		expect(TEAM).toEqual(before);
	});

	test("teamSortOf falls back to name", () => {
		expect(teamSortOf("ends")).toBe("ends");
		expect(teamSortOf("anything")).toBe("name");
		expect(teamSortOf("")).toBe("name");
	});
});
