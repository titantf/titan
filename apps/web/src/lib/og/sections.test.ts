/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

import {
	SECTION_CARDS,
	sectionCard,
	sectionImage,
	sectionOf,
} from "./sections";

const PUBLIC = join(import.meta.dir, "../../../public");

describe("section share cards", () => {
	test("every card has its picture in public/ and filled text", () => {
		for (const [key, card] of Object.entries(SECTION_CARDS)) {
			expect({ key, found: existsSync(join(PUBLIC, card.picture)) }).toEqual({
				found: true,
				key,
			});
			expect(card.title.length).toBeGreaterThan(0);
			expect(card.line.length).toBeGreaterThan(0);
			expect(card.line.length).toBeLessThanOrEqual(150);
			expect(card.alt.length).toBeGreaterThan(0);
		}
	});

	test("a path takes the card of the longest section it is under", () => {
		expect(sectionOf("/shop")).toBe("shop");
		expect(sectionOf("/leaderboards/playtime")).toBe("leaderboards");
		expect(sectionOf("/arcade/giveaways/abc")).toBe("arcade/giveaways");
		expect(sectionOf("/arcade/jackpot")).toBe("arcade");
		expect(sectionOf("/leaderboards?tab=couples")).toBe("leaderboards");
		expect(sectionOf("/market/posts?page=2")).toBe("market/posts");
	});

	test("the home page, unknown pages and look-alike paths get no section", () => {
		expect(sectionOf("/")).toBeNull();
		expect(sectionOf("/u/76561197960287930")).toBeNull();
		expect(sectionOf("/shopping")).toBeNull();
		expect(sectionOf("/constructor")).toBeNull();
		expect(sectionCard("toString")).toBeNull();
	});

	test("the image points at the card route at 1200x630", () => {
		expect(sectionImage("arcade/giveaways")).toEqual({
			alt: SECTION_CARDS["arcade/giveaways"].alt,
			height: 630,
			url: "/section-card/arcade/giveaways",
			width: 1200,
		});
	});
});
