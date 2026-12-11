/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { rankResults, titleScore } from "./search-rank";

interface Result {
	content: string;
	id: string;
	type: "page" | "heading" | "text";
	url: string;
}

const page = (url: string, title: string): Result => ({
	content: title,
	id: url,
	type: "page",
	url,
});
const hit = (url: string, text: string): Result => ({
	content: text,
	id: `${url}-${text}`,
	type: "text",
	url,
});

describe("titleScore", () => {
	test("exact > prefix > word > none", () => {
		expect(titleScore("Titan+", "titan+")).toBe(3);
		expect(titleScore("Rules overview", "rules")).toBe(2);
		expect(titleScore("Community Rules", "rules")).toBe(1);
		expect(titleScore("Titan+", "titan")).toBe(1);
		expect(titleScore("Activity feed", "rules")).toBe(0);
		expect(titleScore("Anything", "  ")).toBe(0);
	});
});

describe("rankResults", () => {
	test("moves the page a query names first, keeping each page's hits", () => {
		const results = [
			page("/docs/progression/challenges", "Challenges"),
			hit("/docs/progression/challenges", "follow the rules"),
			page("/docs/legal/rules", "Community Rules"),
			page("/docs/rules", "Rules overview"),
			hit("/docs/rules", "rules apply everywhere"),
		];
		expect(rankResults(results, "rules").map((r) => r.id)).toEqual([
			"/docs/rules",
			"/docs/rules-rules apply everywhere",
			"/docs/legal/rules",
			"/docs/progression/challenges",
			"/docs/progression/challenges-follow the rules",
		]);
	});

	test("keeps the index order when no title matches", () => {
		const results = [page("/a", "Alpha"), page("/b", "Beta")];
		expect(rankResults(results, "zeta")).toEqual(results);
	});
});
