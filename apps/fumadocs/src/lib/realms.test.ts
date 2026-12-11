/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { getRealm, isRealmSlug, realmOf, realms } from "./realms";

describe("realms", () => {
	test("lists the ten realms in order", () => {
		expect(realms.map(({ slug }) => slug)).toEqual([
			"getting-started",
			"servers",
			"economy",
			"casino",
			"progression",
			"community",
			"help",
			"rules",
			"legal",
			"api",
		]);
	});

	test("every realm has a title, a one-line description and an icon", () => {
		for (const realm of realms) {
			expect(realm.title.length).toBeGreaterThan(0);
			expect(realm.description.length).toBeGreaterThan(0);
			expect(realm.description).not.toContain("\n");
			expect(realm.description).not.toContain("—");
			expect(realm.icon).toBeDefined();
		}
	});

	test("getRealm and isRealmSlug", () => {
		expect(getRealm("casino")?.title).toBe("Casino");
		expect(getRealm("commands")).toBeUndefined();
		expect(isRealmSlug("api")).toBe(true);
		expect(isRealmSlug("docs")).toBe(false);
		expect(isRealmSlug(undefined)).toBe(false);
	});
});

describe("realmOf", () => {
	test("reads the first segment under /docs", () => {
		expect(realmOf("/docs/casino")).toBe("casino");
		expect(realmOf("/docs/casino/jackpot")).toBe("casino");
		expect(realmOf("/docs/getting-started/levels/")).toBe("getting-started");
		expect(realmOf("/docs/api")).toBe("api");
		expect(realmOf("/docs/servers/commands?x=1#top")).toBe("servers");
	});

	test("is undefined outside a realm", () => {
		expect(realmOf("/docs")).toBeUndefined();
		expect(realmOf("/docs/")).toBeUndefined();
		expect(realmOf("/docs/commands")).toBeUndefined();
		expect(realmOf("/")).toBeUndefined();
		expect(realmOf("")).toBeUndefined();
		expect(realmOf("/casino")).toBeUndefined();
		expect(realmOf("/docsx/casino")).toBeUndefined();
		expect(realmOf(undefined)).toBeUndefined();
	});

	test("accepts page slugs", () => {
		expect(realmOf(["economy", "shop"])).toBe("economy");
		expect(realmOf(["legal"])).toBe("legal");
		expect(realmOf([])).toBeUndefined();
		expect(realmOf(["formatting"])).toBeUndefined();
	});
});
