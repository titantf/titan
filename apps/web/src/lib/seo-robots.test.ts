// robots.txt (app/robots.ts, lib/seo-robots.ts): the old rules stay, the new
// ones keep crawlers off the renderer, design previews and re-sorted lists,
// noindex pages stay crawlable, and the sitemap line points at the index.
import { describe, expect, test } from "bun:test";

import { SAMPLE_CATALOG_PAGE } from "@/components/item-catalog/samples";

import { isDisallowed, ROBOTS_DISALLOW, robotsFor } from "./seo-robots";

describe("robots.txt", () => {
	test("keeps the old rules and adds the new ones", () => {
		const { rules, sitemap } = robotsFor("https://titan.tf/");
		const rule = Array.isArray(rules) ? rules[0] : rules;
		expect(rule?.userAgent).toBe("*");
		expect(rule?.allow).toBe("/");
		for (const path of [
			"/admin",
			"/api/",
			"/settings",
			"/tickets",
			"/billing",
			"/orders",
			"/cart",
			"/notifications",
			"/messages",
			"/insights",
			"/login",
			"/servers/sponsored/invoices",
			"/apply/candidates/",
			"/render/",
			"/*-preview",
		]) {
			expect(rule?.disallow).toContain(path);
		}
		expect(rule?.disallow).toEqual([...ROBOTS_DISALLOW]);
		expect(sitemap).toBe("https://titan.tf/sitemap.xml");
	});

	test("asks crawlers to stay under the 60 reads a minute of one visitor", () => {
		const { rules } = robotsFor("https://titan.tf");
		const rule = Array.isArray(rules) ? rules[0] : rules;
		expect(60 / (rule?.crawlDelay ?? 0)).toBeLessThan(60);
	});

	test("the made-up links of a loading screen are not followed", () => {
		for (const path of [
			"/forum/category/000000000000000000000090",
			"/forum/thread/000000000000000000000001",
			"/profiles/000000000000000000000000",
			"/u/76561190000000001",
			"/u/sample-0",
			"/market/sample-gift-common",
			"/missions/run/sample-run-1",
			...SAMPLE_CATALOG_PAGE.items.map(({ slug }) => `/items/${slug}`),
		]) {
			expect(isDisallowed(path)).toBe(true);
		}
		// Real pages that look a little like them.
		for (const path of [
			"/events/000000000000000016112026",
			"/forum/thread/5f0000000000000000000001",
			"/items/12-free-sample",
			"/u/76561197960265729",
		]) {
			expect(isDisallowed(path)).toBe(false);
		}
	});

	test("matches paths the way crawlers read the patterns", () => {
		for (const path of [
			"/admin/users",
			"/api/auth/callback/steam",
			"/settings/profile",
			"/market-preview",
			"/achievements-preview",
			"/forum?sort=top",
			"/forum?tab=new&sort=top",
			"/market/listings?page=2&cursor=abc",
			"/render/worn",
			"/servers/sponsored/invoices/12",
			"/servers/sponsored/invoices/12/print",
			"/apply/candidates/5f0000000000000000000001",
		]) {
			expect(isDisallowed(path)).toBe(true);
		}
		for (const path of [
			"/",
			"/forum",
			"/forum?page=2",
			"/market/5f0000000000000000000001",
			"/u/76561198000000001",
			"/maps/cp_badlands",
			"/blog",
			"/preview-notes",
			"/docs/getting-started",
			"/apply",
			"/apply/candidates",
			"/apply/candidates?position=hero",
			"/servers/sponsored",
			// noindex pages: crawlers must fetch them to read the tag.
			"/search?q=hat",
			"/inventory/76561198000000001",
			"/loadout",
			"/success",
		]) {
			expect(isDisallowed(path)).toBe(false);
		}
	});
});
