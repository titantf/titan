import { describe, expect, test } from "bun:test";

import { isLateProfile } from "./profile-visit";

const CHROME =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";

const visit = (agent: string | null, dest: string | null = "document") => {
	const headers = new Headers();
	if (agent !== null) {
		headers.set("user-agent", agent);
	}
	if (dest !== null) {
		headers.set("sec-fetch-dest", dest);
	}
	return headers;
};

describe("a profile without the parts below the first screen (#4196)", () => {
	test("for the first page of a signed-out visit", () => {
		expect(isLateProfile(visit(CHROME), false)).toBe(true);
		// Crawlers that send no such header, or no browser at all.
		expect(isLateProfile(visit(CHROME, null), false)).toBe(true);
		expect(isLateProfile(visit(null, null), false)).toBe(true);
	});

	test("not for a signed-in player", () => {
		expect(isLateProfile(visit(CHROME), true)).toBe(false);
	});

	test("not for a move inside the site", () => {
		expect(isLateProfile(visit(CHROME, "empty"), false)).toBe(false);
	});

	test("not for a search engine or a link preview", () => {
		for (const agent of [
			"Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
			"Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
		]) {
			expect(isLateProfile(visit(agent), false)).toBe(false);
		}
	});
});
