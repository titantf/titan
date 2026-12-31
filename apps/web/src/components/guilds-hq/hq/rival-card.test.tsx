/// <reference types="bun" />
// The rival card speaks to the guild's members as "you"; root reads the card
// of every guild and is not one of them (#5083). Every name here is made up.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import type { Rival } from "../types";
import { RivalCard } from "./rival-card";

const YOU = /\byou(r|rs)?\b/i;

const flag = (id: string, tag: string) => ({
	color: "#3b82f6",
	emblem: "shield",
	id,
	name: `Guild ${tag}`,
	tag,
});

const rival = (ourScore: number, theirScore: number): Rival => ({
	guild: flag("0123456789abcdef01234568", "THEM"),
	matchedOn: {
		ourActive: 3,
		ourAverage: 100,
		theirActive: 4,
		theirAverage: 110,
	},
	memberCount: 5,
	ourScore,
	theirScore,
});

/** The words of the card, without its tags. */
const card = (own: boolean, against: Rival | null) =>
	renderToStaticMarkup(
		<RivalCard
			flag={flag("0123456789abcdef01234567", "OURS")}
			nowMs={Date.parse("2026-12-22T00:00:00.000Z")}
			own={own}
			rival={against}
			weekEndsAt="2026-12-28T00:00:00.000Z"
		/>
	).replaceAll(/<[^>]*>/g, " ");

test("a member reads it as their own guild", () => {
	expect(card(true, rival(300, 200))).toContain("You lead by 100");
	expect(card(true, rival(200, 300))).toContain("Behind by 100");
	expect(card(true, rival(200, 300))).toContain("It goes on your trophy shelf");
	expect(card(true, null)).toContain("Your rival is being picked");
});

test("root in a guild of somebody else is never spoken to as a member", () => {
	expect(card(false, rival(300, 200))).toContain("OURS leads by 100");
	expect(card(false, rival(200, 300))).toContain("OURS is behind by 100");
	expect(card(false, null)).toContain("The rival is being picked");
	const gone = { ...rival(300, 0), memberCount: 0 };
	for (const against of [rival(300, 200), rival(200, 200), gone, null]) {
		expect(card(false, against)).not.toMatch(YOU);
	}
});

test("a rival that was disbanded this week is said to be gone", () => {
	const gone = { ...rival(300, 0), memberCount: 0 };
	expect(card(true, gone)).toContain("[THEM] was disbanded");
	expect(card(false, gone)).toContain("[THEM] was disbanded");
	expect(card(true, rival(300, 0))).not.toContain("disbanded");
});
