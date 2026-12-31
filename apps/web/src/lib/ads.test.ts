/// <reference types="bun" />

// Which visitors get a website ad, and where (titantf/titan#953). If the page
// list fails: a new page with a slot also needs its line in `AD_PLACES`, and
// a page about money, an account or staff never gets one.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { AD_PLACES, type AdRequest, adFor, adNetwork, adPlaceOf } from "./ads";

const NITRO = { ADS_NITRO_SITE_ID: "1234" };
const ADSENSE = {
	ADS_ADSENSE_CLIENT: "ca-pub-1234567890123456",
	ADS_ADSENSE_UNIT: "1234567890",
};

describe("adNetwork", () => {
	test("none while nothing is set", () => {
		expect(adNetwork({})).toBeNull();
		expect(
			adNetwork({
				ADS_ADSENSE_CLIENT: "",
				ADS_ADSENSE_UNIT: "",
				ADS_NITRO_SITE_ID: " ",
			})
		).toBeNull();
	});

	test("none for a value that is not an id", () => {
		for (const ADS_NITRO_SITE_ID of ["abc", "12/../x", "1234.js", "-1"]) {
			expect(adNetwork({ ADS_NITRO_SITE_ID })).toBeNull();
		}
		expect(
			adNetwork({ ...ADSENSE, ADS_ADSENSE_CLIENT: "pub-1234567890123456" })
		).toBeNull();
		expect(adNetwork({ ...ADSENSE, ADS_ADSENSE_UNIT: "x&y" })).toBeNull();
	});

	test("AdSense needs both of its ids", () => {
		expect(adNetwork({ ...ADSENSE, ADS_ADSENSE_UNIT: "" })).toBeNull();
		expect(adNetwork({ ...ADSENSE, ADS_ADSENSE_CLIENT: "" })).toBeNull();
		expect(adNetwork(ADSENSE)).toEqual({
			client: ADSENSE.ADS_ADSENSE_CLIENT,
			kind: "adsense",
			unit: ADSENSE.ADS_ADSENSE_UNIT,
		});
	});

	test("Nitro wins, so a page never loads both", () => {
		expect(adNetwork({ ...ADSENSE, ...NITRO })).toEqual({
			kind: "nitro",
			siteId: "1234",
		});
	});

	test("the running container's setting wins over the build's", () => {
		expect(adNetwork({ ADS_NITRO_SITE_ID: "" }, NITRO)).toEqual({
			kind: "nitro",
			siteId: "1234",
		});
		expect(adNetwork(NITRO, { ADS_NITRO_SITE_ID: "" })).toBeNull();
	});
});

/** A request that gets an ad; each test changes one thing. */
const SHOWN: AdRequest = {
	ingame: false,
	launcher: false,
	network: { kind: "nitro", siteId: "1234" },
	requestPath: "/updates",
	viewer: { showAds: true },
};

describe("adFor", () => {
	test("an ad on a page with a slot, for a viewer the server allows", () => {
		expect(adFor(SHOWN)).toEqual({
			id: "titan-updates",
			network: { kind: "nitro", siteId: "1234" },
		});
	});

	test("nothing while no network is set up", () => {
		expect(adFor({ ...SHOWN, network: null })).toBeNull();
	});

	test("nothing in the launcher or the in-game panel", () => {
		expect(adFor({ ...SHOWN, launcher: true })).toBeNull();
		expect(adFor({ ...SHOWN, ingame: true })).toBeNull();
	});

	test("nothing for Titan+ and under 18, which the server answers with no", () => {
		expect(adFor({ ...SHOWN, viewer: { showAds: false } })).toBeNull();
	});

	test("nothing while the viewer is unknown", () => {
		// Signed out, or the API did not answer.
		expect(adFor({ ...SHOWN, viewer: null })).toBeNull();
		// An API from before this setting.
		expect(adFor({ ...SHOWN, viewer: {} })).toBeNull();
	});

	test("nothing for a banned account", () => {
		const ban = {
			createdAt: "2026-12-01T00:00:00.000Z",
			expiresAt: null,
			id: "1",
			permanent: true,
			reason: "Cheating",
		};
		expect(adFor({ ...SHOWN, viewer: { ban, showAds: true } })).toBeNull();
	});

	test("nothing on another page, or when the page is not known", () => {
		expect(adFor({ ...SHOWN, requestPath: "/bank" })).toBeNull();
		expect(adFor({ ...SHOWN, requestPath: null })).toBeNull();
	});
});

describe("adPlaceOf", () => {
	test("the pages with a slot", () => {
		expect(adPlaceOf("/updates")).toBe("titan-updates");
		expect(adPlaceOf("/updates?page=2")).toBe("titan-updates");
		expect(adPlaceOf("/blog?year=2018")).toBe("titan-updates");
		expect(adPlaceOf("/updates/winter-update")).toBe("titan-update");
		expect(adPlaceOf("/blog/abc123")).toBe("titan-blog-post");
		expect(adPlaceOf("/stats?range=week")).toBe("titan-stats");
		expect(adPlaceOf("/stats/chat?range=week")).toBe("titan-stats");
		expect(adPlaceOf("/maps")).toBe("titan-maps");
	});

	test("never staff, money, sign-in, ban, legal or account pages", () => {
		for (const path of [
			"/",
			"/admin",
			"/admin/updates",
			"/bank",
			"/bank/history",
			"/banned",
			"/bans",
			"/blog/abc123/edit",
			"/blog/drafts",
			"/blog/drafts/new",
			"/blog/new",
			"/gifts",
			"/login",
			"/market/orders",
			"/orders",
			"/plus",
			"/privacy",
			"/servers/sponsored/billing",
			"/servers/sponsored/order",
			"/settings",
			"/settings/security",
			"/shop",
			"/stats/research",
			"/supply/orders",
			"/terms",
			"/two-step",
			// A query cannot make another page look like one with a slot.
			"/bank?next=/updates",
		]) {
			expect(adPlaceOf(path)).toBeNull();
		}
	});

	test("few places, each with its own id", () => {
		expect(AD_PLACES.length).toBeLessThanOrEqual(5);
		expect(new Set(AD_PLACES.map(({ id }) => id)).size).toBe(AD_PLACES.length);
	});
});

describe("the pages", () => {
	const SOURCE = join(import.meta.dir, "..");
	const count = (file: string) =>
		readFileSync(join(SOURCE, file), "utf8").split("<AdSlot").length - 1;

	test("only the pages in the list have a slot, one each", () => {
		const withSlot = readdirSync(SOURCE, { encoding: "utf8", recursive: true })
			.map((file) => file.replaceAll("\\", "/"))
			.filter((file) => file.endsWith(".tsx") && count(file) > 0)
			.sort();
		expect(withSlot).toEqual([
			"app/(site)/blog/[id]/page.tsx",
			"app/(site)/maps/page.tsx",
			"app/(site)/updates/[slug]/page.tsx",
			"components/stats/statistics-page.tsx",
			"components/updates/hub-page.tsx",
		]);
		expect(withSlot.map(count)).toEqual(withSlot.map(() => 1));
	});
});
