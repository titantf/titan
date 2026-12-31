// #1126: the pages and settings the console search finds, by role. A new
// admin page or setting that the search does not know fails here.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { hasRole, type Role } from "@hype/auth/role-rank";
import {
	FEATURE_FLAG_KEYS,
	type FeatureFlags,
} from "@hype/contracts/flag-registry";
import { accessRole, isStaffAccessKey } from "@hype/contracts/staff-access";

import {
	consoleEntries,
	flagAnchor,
	settingEntries,
} from "./admin-search-index";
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

const COMPONENTS = fileURLToPath(new URL("../../", import.meta.url));
const PAGES = join(COMPONENTS, "../app/(admin)/admin");
const PAGE_FILE = /[\\/]?page\.tsx$/;
const OPTIONAL_PART = /\/\[\[\.\.\.[^/]+\]\]$/;
const END_SLASH = /\/$/;
const DRAWS = /<[A-Z]/;
const GUARD = /(?:requireAdminRole\(\s*|minRole=)"(\w+)"/;
/** A page whose role the owner can change (#498). */
const ACCESS_GUARD = /requireAdminAccess\(\s*"(\w+)"/;

/** The role a page asks for while the owner has changed nothing. */
function guardOf(source: string): Role | undefined {
	const key = ACCESS_GUARD.exec(source)?.[1];
	return key && isStaffAccessKey(key)
		? accessRole(key, null)
		: (GUARD.exec(source)?.[1] as Role | undefined);
}

const allFlags = Object.fromEntries(
	FEATURE_FLAG_KEYS.map((key) => [key, true])
) as FeatureFlags;
const pagesOf = (role: Role) =>
	new Set(
		consoleEntries(role, allFlags)
			.map((e) => e.href)
			.filter((h) => !h.includes("#"))
	);

/** Every console page with an address of its own, and the role it asks for. */
const pages = readdirSync(PAGES, { encoding: "utf8", recursive: true })
	.filter((name) => PAGE_FILE.test(name))
	.map((name) => ({
		href: `/admin/${name.replaceAll("\\", "/").replace(PAGE_FILE, "")}`
			.replace(OPTIONAL_PART, "")
			.replace(END_SLASH, ""),
		source: readFileSync(join(PAGES, name), "utf8"),
	}))
	// One record's page is found as that record; an old address only redirects.
	.filter(({ href, source }) => !href.includes("[") && DRAWS.test(source));

describe("consoleEntries", () => {
	test("every admin page is in the search", () => {
		expect(pages.length).toBeGreaterThan(50);
		const found = pagesOf("root");
		expect(pages.map((p) => p.href).filter((h) => !found.has(h))).toEqual([]);
	});

	test("a role never finds a page it may not open", () => {
		for (const role of ["user", "mod", "admin", "root"] as const) {
			const found = pagesOf(role);
			const closed = pages.filter(({ href, source }) => {
				const guard = guardOf(source);
				return guard && found.has(href) && !hasRole(role, guard);
			});
			expect(closed.map((p) => p.href)).toEqual([]);
		}
	});

	test("every field of the settings forms is in the search", () => {
		// `least`: the fields a form must have, so a pattern that stops matching fails.
		const forms: [
			file: string,
			prefix: string,
			fields: RegExp,
			least?: number,
		][] = [
			["servers/admin/config-panel.tsx", "cfg-", /^\t(\w+): string;$/gm],
			["servers/admin/version-panel.tsx", "", /id="(v-\w+)"/g, 1],
			["admin/commerce/ticket-settings-form.tsx", "tickets-", /key: "(\w+)"/g],
			[
				"admin/commerce/withdrawal-settings-form.tsx",
				"withdrawals-",
				/key: "(\w+)"/g,
			],
			[
				"admin/ban-reviews/review-settings-form.tsx",
				"ban-reviews-",
				/key: "(\w+)"/g,
			],
			[
				"supply/admin/rotation/settings-form.tsx",
				"rotation-",
				/\{top\(\s*"(\w+)"/g,
			],
			["commerce/admin-console/admin-console.tsx", "", /id="(commerce-\w+)"/g],
		];
		const anchors = new Set(hrefs("root").map((h) => h.split("#")[1]));
		for (const [file, prefix, fields, least = 2] of forms) {
			const source = readFileSync(join(COMPONENTS, file), "utf8");
			const ids = [...source.matchAll(fields)].map((m) => `${prefix}${m[1]}`);
			expect(ids.length).toBeGreaterThanOrEqual(least);
			expect(ids.filter((id) => !anchors.has(id))).toEqual([]);
		}
	});
});
