// The Renown cross-promotion card (renown-promo.ts): link, copy rules,
// dismissal per copy version and the visibility rule.
import { describe, expect, test } from "bun:test";
import type { SitePromos } from "@hype/contracts/admin";

import {
	RENOWN_PROMO_COPY,
	RENOWN_PROMO_STORAGE_KEY,
	renownPromoHref,
	renownPromoVersion,
	showRenownPromo,
} from "./renown-promo";

/** En dash (U+2013) and em dash (U+2014): never in the copy (owner rule). */
const DASHES = [String.fromCharCode(0x20_13), String.fromCharCode(0x20_14)];

const on: SitePromos = {
	renown: { enabled: true, key: "renown", updatedAt: null },
};
const off: SitePromos = {
	renown: { enabled: false, key: "renown", updatedAt: null },
};

describe("renownPromoHref", () => {
	test("links Renown's home page with the campaign parameters", () => {
		expect(renownPromoHref()).toBe(
			"https://renown.tf/?utm_source=titan&utm_medium=banner&utm_campaign=sister-community"
		);
	});

	test("keeps a base's own parameters and replaces stale utm values", () => {
		const url = new URL(
			renownPromoHref("https://renown.tf/play?ref=x&utm_source=old")
		);
		expect(url.pathname).toBe("/play");
		expect(url.searchParams.get("ref")).toBe("x");
		expect(url.searchParams.getAll("utm_source")).toEqual(["titan"]);
		expect(url.searchParams.get("utm_medium")).toBe("banner");
		expect(url.searchParams.get("utm_campaign")).toBe("sister-community");
	});
});

describe("copy", () => {
	test("is short and has no em or en dashes", () => {
		for (const text of Object.values(RENOWN_PROMO_COPY)) {
			for (const dash of DASHES) {
				expect(text.includes(dash)).toBe(false);
			}
			expect(text.length).toBeLessThanOrEqual(100);
		}
		expect(RENOWN_PROMO_COPY.title.length).toBeLessThanOrEqual(32);
	});
});

describe("dismissal", () => {
	test("is stored under its own key, apart from the alerts", () => {
		expect(RENOWN_PROMO_STORAGE_KEY).toBe("hype.promo.dismissed.renown");
		expect(RENOWN_PROMO_STORAGE_KEY.startsWith("hype.alert.")).toBe(false);
	});

	test("the version is stable and follows the copy and the link", () => {
		const version = renownPromoVersion();
		expect(renownPromoVersion()).toBe(version);
		expect(version.startsWith("v1|")).toBe(true);
		expect(version).toContain(RENOWN_PROMO_COPY.title);
		expect(version.endsWith(renownPromoHref())).toBe(true);
		expect(
			renownPromoVersion({ ...RENOWN_PROMO_COPY, cta: "Visit Renown" })
		).not.toBe(version);
		expect(
			renownPromoVersion(
				RENOWN_PROMO_COPY,
				renownPromoHref("https://renown.tf/mvm")
			)
		).not.toBe(version);
	});
});

describe("showRenownPromo", () => {
	const version = renownPromoVersion();

	test("off by default: no switch, no payload or switched off", () => {
		expect(showRenownPromo(undefined, "", version)).toBe(false);
		expect(showRenownPromo(null, "", version)).toBe(false);
		expect(showRenownPromo({}, "", version)).toBe(false);
		expect(showRenownPromo(off, "", version)).toBe(false);
	});

	test("on and not closed: shown", () => {
		expect(showRenownPromo(on, "", version)).toBe(true);
	});

	test("closed this copy: hidden; closed an older copy: shown again", () => {
		expect(showRenownPromo(on, version, version)).toBe(false);
		expect(showRenownPromo(on, "v1|older copy", version)).toBe(true);
	});

	test("defaults to the current copy's version", () => {
		expect(showRenownPromo(on, version)).toBe(false);
		expect(showRenownPromo(on, "")).toBe(true);
	});
});
