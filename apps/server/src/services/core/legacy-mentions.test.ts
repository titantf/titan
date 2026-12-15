// @mentions in legacy text: what is looked up, and how resolved mentions are
// linked (the profile lookup itself is two plain indexed queries).
import { describe, expect, test } from "bun:test";
import { fixLegacyText } from "@hype/db/lib/legacy-content";
import { LEGACY_FEED, LEGACY_MENTIONS } from "./legacy-markup.fixtures";
import { linkLegacyMentions, mentionLookups } from "./legacy-mentions";

const href = (steamId: string) => `/u/${steamId}`;

describe("mentionLookups", () => {
	test("names with spaces are looked up word by word, punctuation trimmed", () => {
		const found = mentionLookups([fixLegacyText(LEGACY_FEED.mentionSpaces)]);
		for (const key of [
			"home",
			"home invasion",
			"home invasion for",
			"home invasion for the",
			"mia.",
			"mia",
		]) {
			expect(found.keys.has(key)).toBe(true);
		}
		// Longer than four words is no name.
		expect(found.keys.has("home invasion for the carry!")).toBe(false);
		// Display names are matched exactly, in the usual capitalisations.
		for (const name of ["home invasion", "Home invasion", "Home Invasion"]) {
			expect(found.names.has(name)).toBe(true);
		}
	});

	test("numbers are legacy ids or SteamID64s", () => {
		const found = mentionLookups(["@4821 hi", "@76561198000000009 yo"]);
		expect([...found.legacyIds]).toEqual([4821]);
		expect([...found.steamIds]).toEqual(["76561198000000009"]);
	});

	test("e-mail addresses, code and lone @ are not mentions", () => {
		const found = mentionLookups([
			"mail me at bob@titan.tf",
			"`@home invasion` @ nothing",
			"https://x.com/@titan",
		]);
		expect(found.keys.size).toBe(0);
	});
});

describe("linkLegacyMentions", () => {
	test("the longest name that resolves is linked, the rest stays text", () => {
		expect(
			linkLegacyMentions(
				fixLegacyText(LEGACY_FEED.mentionSpaces),
				LEGACY_MENTIONS,
				href
			)
		).toBe(
			"thanks [@home invasion](/u/76561198000000001) for the carry! and [@Mia](/u/76561198000000003)."
		);
	});

	test("a legacy id links under the player's name", () => {
		expect(
			linkLegacyMentions(
				fixLegacyText(LEGACY_FEED.mentionLegacyId),
				LEGACY_MENTIONS,
				href
			)
		).toBe("[@Hazard](/u/76561198000000002) check your trade offers");
	});

	test("unknown mentions, code and other hosts stay as typed", () => {
		const text = "@nobody here, `@Mia` and mia@titan.tf";
		expect(linkLegacyMentions(text, LEGACY_MENTIONS, href)).toBe(text);
	});

	test("names are escaped in the link label", () => {
		const mentions = new Map([
			["x_y", { name: "[x]_*y*", steamId: "76561198000000004" }],
		]);
		expect(linkLegacyMentions("hi @x_y", mentions, href)).toBe(
			"hi [@\\[x\\]\\_\\*y\\*](/u/76561198000000004)"
		);
	});

	test("a hit without a valid SteamID64 is not linked", () => {
		const mentions = new Map([
			["bob", { name: "Bob", steamId: "javascript:" }],
		]);
		expect(linkLegacyMentions("@bob", mentions, href)).toBe("@bob");
	});
});
