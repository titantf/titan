// #1126: the settings the console search and the search box on the admin
// settings pages find, by role, each with a row to land on.
import { describe, expect, test } from "bun:test";
import { FEATURE_FLAG_KEYS } from "@hype/contracts/flag-registry";

import { flagAnchor, settingEntries } from "./admin-search-index";
import { matchEntries } from "./admin-search-match";

const hrefs = (role: string | null) => settingEntries(role).map((e) => e.href);

describe("settingEntries", () => {
	test("each role gets only the settings it may change", () => {
		expect(hrefs(null)).toEqual([]);
		expect(hrefs("user")).toEqual([]);
		expect(hrefs("mod").every((h) => h.startsWith("/admin/discord#"))).toBe(
			true
		);
		const admin = hrefs("admin");
		expect(admin).toContain("/admin/alerts#global-title");
		expect(admin).toContain("/admin/commerce/tickets#tickets-redeemCost");
		expect(admin.some((h) => h.startsWith("/admin/servers/config"))).toBe(
			false
		);
		expect(hrefs("root")).toContain("/admin/servers/config#cfg-siteUrl");
	});

	test("every feature flag is there, and every setting has its own anchor", () => {
		const root = hrefs("root");
		for (const key of FEATURE_FLAG_KEYS) {
			expect(root).toContain(`/admin/flags#${flagAnchor(key)}`);
		}
		expect(root.every((h) => h.includes("#"))).toBe(true);
		expect(new Set(root).size).toBe(root.length);
	});

	test("finds a setting by what it does", () => {
		const best = (q: string) =>
			matchEntries(settingEntries("root"), q, 5).map((e) => e.href);
		expect(best("fastdl")[0]).toBe("/admin/servers/config#cfg-fastDlBaseUrl");
		expect(best("map request webhook")[0]).toBe(
			"/admin/servers/config#cfg-mapRequestWebhookUrl"
		);
		expect(best("titan+ price")[0]).toBe(
			"/admin/commerce/tickets#tickets-redeemCost"
		);
		expect(best("strikes limit")[0]).toBe("/admin/ban-reviews#strikes-limit");
	});
});
