// User text in Discord posts is cut to a length. Discord refuses a whole post
// with half an emoji in it, so a cut never leaves one.
import { describe, expect, test } from "bun:test";

import { cardMessage } from "./card";
import { discordText } from "./text";

const nine = "a".repeat(9);

describe("a cut through an emoji", () => {
	test("leaves the emoji out", () => {
		expect(discordText(`${nine}😀 more`, 11)).toBe(`${nine}…`);
		expect(discordText(`${nine}😀 more`, 12)).toBe(`${nine}😀…`);
	});

	test("made before the text got here is repaired", () => {
		const excerpt = `${`${nine}😀 more`.slice(0, 10)}...`;
		expect(discordText(excerpt, 600)).toBe(`${nine}...`);
	});

	test("does not touch whole emoji", () => {
		expect(discordText("😀 👩‍👧 🇳🇱", 600)).toBe("😀 👩‍👧 🇳🇱");
	});

	test("leaves it out of a card's title and text", () => {
		const title = "a".repeat(255);
		const description = "b".repeat(3999);
		const { embeds } = cardMessage({
			description: `${description}😀`,
			title: `${title}😀`,
		});
		expect(embeds).toEqual([expect.objectContaining({ description, title })]);
	});
});
