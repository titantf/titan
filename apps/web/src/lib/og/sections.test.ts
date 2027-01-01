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
import { SUB_CARDS } from "./sections-sub";

const PUBLIC = join(import.meta.dir, "../../../public");
const STAGE_ADDRESS = /^\/section-card\/studio\/film\?v=\d+$/;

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

	test("the Advent card is read all year, so it names the days of the doors", () => {
		expect(SECTION_CARDS.advent.line).toContain("from 1 to 25 December");
	});

	test("a path takes the card of the longest section it is under", () => {
		expect(sectionOf("/shop")).toBe("shop");
		expect(sectionOf("/leaderboards/hours/abc")).toBe("leaderboards");
		expect(sectionOf("/arcade/giveaways/abc")).toBe("arcade/giveaways");
		expect(sectionOf("/arcade/jackpot/12")).toBe("arcade/jackpot");
		expect(sectionOf("/leaderboards?region=eu")).toBe("leaderboards");
		expect(sectionOf("/market/posts?page=2")).toBe("market/posts");
		expect(sectionOf("/workshop/balance")).toBe("workshop/balance");
		expect(sectionOf("/forum/votes/abc")).toBe("forum/votes");
		expect(sectionOf("/forum/thread/abc")).toBe("forum");
		expect(sectionOf("/loadout/shared")).toBe("loadout");
		expect(sectionOf("/studio/hud")).toBe("studio/hud");
		expect(sectionOf("/studio/missions?m=abc")).toBe("studio/missions");
	});

	test("pages that shared the default picture have a card of their own", () => {
		expect(sectionOf("/support/topics/abc")).toBe("support/topics");
		expect(sectionOf("/apply/card-designer")).toBe("apply");
		expect(sectionOf("/blog?page=2")).toBe("blog");
		expect(sectionOf("/plus/perks")).toBe("plus");
		expect(sectionOf("/titan-2")).toBe("titan-2");
		expect(sectionOf("/missions?map=mvm_decoy")).toBe("missions");
		expect(sectionOf("/missions/runs")).toBe("missions/runs");
		expect(sectionOf("/pets?group=animals")).toBe("pets");
		expect(sectionOf("/pets/stadiums/ctf_2fort")).toBe("pets");
		expect(sectionOf("/bank/exchange")).toBe("bank");
		expect(sectionOf("/weapons/scattergun")).toBe("weapons");
		expect(sectionOf("/login/link")).toBe("login");
	});

	test("a page below a section says its own name on its section's picture", () => {
		expect(sectionCard("arcade/farm")).toMatchObject({
			alt: "Titan Farm on titan.tf",
			kind: SECTION_CARDS.arcade.kind,
			picture: SECTION_CARDS.arcade.picture,
			stage: true,
			title: "Titan Farm",
		});
		for (const [key, { line }] of Object.entries(SUB_CARDS)) {
			const card = sectionCard(key);
			expect({ card: card?.line, key }).toEqual({ card: line, key });
			expect(line.length).toBeLessThanOrEqual(150);
			expect(existsSync(join(PUBLIC, card?.picture ?? "none"))).toBe(true);
			expect(key in SECTION_CARDS).toBe(false);
		}
	});

	test("the home page, unknown pages and look-alike paths get no section", () => {
		expect(sectionOf("/")).toBeNull();
		expect(sectionOf("/u/76561197960287930")).toBeNull();
		expect(sectionOf("/shopping")).toBeNull();
		expect(sectionOf("/constructor")).toBeNull();
		expect(sectionCard("toString")).toBeNull();
		expect(sectionCard("arcade/nothing")).toBeNull();
	});

	test("the image points at the card route at 1200x630", () => {
		expect(sectionImage("secret-santa")).toEqual({
			alt: SECTION_CARDS["secret-santa"].alt,
			height: 630,
			url: "/section-card/secret-santa",
			width: 1200,
		});
	});

	test("a stage card's address names its pictures' version", () => {
		expect(sectionImage("studio/film").url).toMatch(STAGE_ADDRESS);
	});
});
