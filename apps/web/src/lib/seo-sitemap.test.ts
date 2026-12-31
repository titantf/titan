// The chunked sitemap (lib/seo-sitemap.ts): file names and how they read
// back, the section list (no filtered views, no noindex pages, nothing
// robots.txt disallows, the extras of listed sections), the section dates, held-off collections,
// and the XML of the index and of a file.
import { describe, expect, test } from "bun:test";
import {
	type SeoSitemapChunk,
	SITEMAP_COLLECTIONS,
} from "@hype/contracts/seo-sitemap";

import {
	COLLECTION_PAGES,
	collectionFileName,
	collectionListed,
	datedSections,
	parseSitemapFile,
	readLocs,
	renderIndex,
	renderUrlset,
	sectionPaths,
} from "./seo-sitemap";

const BASE = "https://titan.tf";
const BUILT = "2026-12-01T00:00:00.000Z";

describe("sitemap files", () => {
	test("every collection page has a name that reads back", () => {
		for (const type of SITEMAP_COLLECTIONS) {
			for (const page of [1, 2, 48]) {
				expect(
					parseSitemapFile(`${collectionFileName(type, page)}.xml`)
				).toEqual({ kind: "collection", page, type });
			}
		}
		expect(parseSitemapFile("profiles-3.xml")).toEqual({
			kind: "collection",
			page: 3,
			type: "profiles",
		});
		expect(parseSitemapFile("workshop-collections-1.xml")).toEqual({
			kind: "collection",
			page: 1,
			type: "workshop-collections",
		});
		for (const name of ["sections", "docs", "updates"] as const) {
			expect(parseSitemapFile(`${name}.xml`)).toEqual({ kind: "static", name });
		}
	});

	test("anything else is no file", () => {
		for (const file of [
			"profiles.xml",
			"profiles-0.xml",
			"profiles-01.xml",
			"profiles-1",
			"profiles-1.txt",
			"secrets-1.xml",
			"profiles-99999.xml",
			"../sitemap.xml",
		]) {
			expect(parseSitemapFile(file)).toBeNull();
		}
	});
});

describe("sitemap sections", () => {
	test("drops filtered views, noindex and disallowed pages, adds the extras", () => {
		const paths = sectionPaths([
			"/",
			"/search",
			"/chat",
			"/support/report",
			"/admin",
			"/forum",
			"/updates",
			"/updates?year=2025",
			"/leaderboards",
			"/leaderboards/career",
			"/leaderboards/career?region=eu",
			"/arcade/jackpot",
			"/forum",
		]);
		expect(paths).toEqual([
			"/",
			"/forum",
			"/forum/archive",
			"/forum/recent",
			"/forum/solved",
			"/forum/top",
			"/forum/trending",
			"/updates",
			"/blog",
			"/leaderboards/career",
			"/arcade/jackpot",
			"/arcade/jackpot/fair",
			"/arcade/jackpot/history",
		]);
	});

	test("public pages without a menu entry come with their section", () => {
		expect(sectionPaths(["/apply", "/guilds", "/servers"])).toEqual([
			"/apply",
			"/apply/candidates",
			"/guilds",
			"/guilds/discover",
			"/servers",
			"/servers/disconnects",
		]);
	});

	test("the MvM runs, the seasonal shop and the bank come with their section", () => {
		expect(sectionPaths(["/missions", "/shop"])).toEqual([
			"/missions",
			"/missions/runs",
			"/shop",
			"/shop/seasonal",
			"/bank",
		]);
	});

	test("a collection is listed only with its section", () => {
		const sections = new Set(["/forum", "/maps"]);
		expect(collectionListed("forum-threads", sections)).toBe(true);
		expect(collectionListed("forum-categories", sections)).toBe(true);
		expect(collectionListed("maps", sections)).toBe(true);
		expect(collectionListed("catalog-items", sections)).toBe(false);
		expect(collectionListed("guilds", sections)).toBe(false);
		expect(collectionListed("servers", sections)).toBe(false);
	});

	test("sections are dated by what they show, else by the build", () => {
		const chunks: SeoSitemapChunk[] = [
			{ lastModified: "2026-11-02T00:00:00.000Z", page: 1, type: "profiles" },
			{ lastModified: "2026-12-10T00:00:00.000Z", page: 2, type: "profiles" },
			{
				lastModified: "2026-12-12T00:00:00.000Z",
				page: 1,
				type: "forum-threads",
			},
		];
		const dated = datedSections(
			["/", "/profiles", "/forum", "/forum/top", "/updates", "/rules"],
			chunks,
			"2026-12-05T00:00:00.000Z",
			BUILT
		);
		expect(dated).toEqual([
			{ lastModified: "2026-12-12T00:00:00.000Z", path: "/" },
			{ lastModified: "2026-12-10T00:00:00.000Z", path: "/profiles" },
			{ lastModified: "2026-12-12T00:00:00.000Z", path: "/forum" },
			{ lastModified: "2026-12-12T00:00:00.000Z", path: "/forum/top" },
			{ lastModified: "2026-12-05T00:00:00.000Z", path: "/updates" },
			{ lastModified: BUILT, path: "/rules" },
		]);
	});

	test("canonical paths of the listed pages", () => {
		expect(COLLECTION_PAGES.profiles.path("76561198000000001")).toBe(
			"/u/76561198000000001"
		);
		expect(COLLECTION_PAGES.maps.path("cp_badlands rc1")).toBe(
			"/maps/cp_badlands%20rc1"
		);
		expect(COLLECTION_PAGES["forum-threads"].path("abc")).toBe(
			"/forum/thread/abc"
		);
		expect(COLLECTION_PAGES.votes.path("abc")).toBe("/forum/votes/abc");
		expect(COLLECTION_PAGES["mvm-missions"].path("mvm_decoy")).toBe(
			"/missions/mvm_decoy"
		);
	});
});

describe("sitemap XML", () => {
	test("the index lists each file with its date", () => {
		const xml = renderIndex(BASE, [
			{ lastModified: BUILT, name: "sections" },
			{ lastModified: BUILT, name: "profiles-2" },
		]);
		expect(xml).toStartWith('<?xml version="1.0" encoding="UTF-8"?>');
		expect(xml).toContain(
			'<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
		);
		expect(xml).toContain(
			`<sitemap><loc>${BASE}/sitemap/profiles-2.xml</loc><lastmod>${BUILT}</lastmod></sitemap>`
		);
		expect(readLocs(xml)).toEqual([
			`${BASE}/sitemap/sections.xml`,
			`${BASE}/sitemap/profiles-2.xml`,
		]);
	});

	test("a file escapes its URLs and gives each a date", () => {
		const urls = [
			{ lastModified: BUILT, loc: `${BASE}/maps/a&b` },
			{ lastModified: BUILT, loc: `${BASE}/forum` },
		];
		const xml = renderUrlset(urls);
		expect(xml).toContain(`<loc>${BASE}/maps/a&amp;b</loc>`);
		expect(xml.match(/<lastmod>/g)).toHaveLength(2);
		expect(readLocs(xml)).toEqual(urls.map((u) => u.loc));
	});
});
