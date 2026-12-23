import { describe, expect, test } from "bun:test";

import { WEBSITE_PERKS } from "./plus-perks";
import {
	bannerPicture,
	MAP_BANNERS,
	profileUrlName,
	URL_MAX,
	WEBSITE_CAPTIONS,
	WEBSITE_START,
} from "./plus-website";

describe("the website perks to try", () => {
	test("each one is a perk of the Titan+ page", () => {
		const titles = WEBSITE_PERKS.map(({ title }) => title);
		for (const title of Object.keys(WEBSITE_CAPTIONS)) {
			expect(titles).toContain(title);
		}
	});

	test("the first look is one a player could save", () => {
		expect(bannerPicture(WEBSITE_START.banner)).toBe(WEBSITE_START.banner);
		expect(profileUrlName(WEBSITE_START.url)).toBe(WEBSITE_START.url);
	});
});

describe("bannerPicture", () => {
	test("shows a map or a whole https address", () => {
		for (const { value } of MAP_BANNERS) {
			expect(bannerPicture(value)).toBe(value);
		}
		expect(bannerPicture("https://example.com/a.png")).toBe(
			"https://example.com/a.png"
		);
	});

	test("shows nothing for a part of an address or another kind", () => {
		for (const value of [
			"",
			"https://",
			"https://example",
			"http://example.com/a.png",
			"/other.webp",
			"ftp://example.com/a.png",
		]) {
			expect(bannerPicture(value)).toBeNull();
		}
	});
});

test("a profile address keeps letters and numbers, up to its length", () => {
	expect(profileUrlName("Sandvich 4 you!")).toBe("Sandvich4you");
	expect(profileUrlName("a".repeat(50))).toHaveLength(URL_MAX);
});
