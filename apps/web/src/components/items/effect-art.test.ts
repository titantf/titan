import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ITEM_EFFECTS } from "@hype/contracts/item-effects";

import { bubbleLines } from "./bubble-art";
import { effectItemOf, namedEffectArt, shownText } from "./effect-art";
import { readable, textPropOf } from "./text-prop-art";

describe("effectItemOf", () => {
	test("reads a text item's colour and text", () => {
		const effect = effectItemOf({ fn: "#FFD700|»", type: "Prefix Divider" });
		expect(effect?.spec.type).toBe("Prefix Divider");
		expect(effect?.color).toBe("#FFD700");
		expect(effect?.text).toBe("»");
	});

	test("a Limited type is its base type", () => {
		const effect = effectItemOf({
			fn: "#FFFFFF|Merry Smissmas!",
			type: "Limited Chat Bubble",
		});
		expect(effect?.spec.kind).toBe("phrase");
	});

	test("a blank item has an empty text", () => {
		expect(effectItemOf({ fn: "#4BDEFF|", type: "Hud Title" })?.text).toBe("");
	});

	test("other items and broken functions draw nothing special", () => {
		expect(effectItemOf({ fn: "Chest", type: "Chest" })).toBeNull();
		expect(effectItemOf({ fn: "#123456|gg", type: "Chat Bubble" })).toBeNull();
		expect(effectItemOf({ fn: null, type: "Hud Title" })).toBeNull();
	});
});

describe("shownText", () => {
	test("a message reads with a player's name and a team in it", () => {
		expect(shownText("{name} is here")).toBe("Heavy is here");
		expect(shownText("{name} is on {team} now")).toBe("Heavy is on BLU now");
		expect(shownText("I was typing")).toBe("I was typing");
	});
});

describe("textPropOf", () => {
	const stone = (quality?: string) =>
		textPropOf("Gravestone Message", quality)?.name;

	test("every text item type has its own picture", () => {
		const names = ITEM_EFFECTS.map(
			(spec) => textPropOf(spec.type, "Common")?.name
		);
		expect(new Set(names).size).toBe(ITEM_EFFECTS.length);
	});

	test("a gravestone is another stone at each rarity", () => {
		const rarities = ["Common", "Uncommon", "Rare", "Epic", "Legendary"];
		expect(new Set(rarities.map(stone)).size).toBe(rarities.length);
		expect(stone("Mythic")).toBe("gravestone-legendary");
		expect(stone()).toBe("gravestone-common");
	});

	test("every picture is in public/art/drawn", () => {
		const types = ITEM_EFFECTS.map((spec) => spec.type);
		for (const quality of ["Common", "Uncommon", "Rare", "Epic", "Legendary"]) {
			for (const type of types) {
				const name = textPropOf(type, quality)?.name;
				const file = join(
					import.meta.dir,
					`../../../public/art/drawn/${name}.webp`
				);
				expect(existsSync(file)).toBe(true);
			}
		}
	});
});

describe("readable", () => {
	test("keeps a light colour and lightens a dark one", () => {
		expect(readable("#FFD700")).toBe("#ffd700");
		expect(readable("#8A45EE")).not.toBe("#8a45ee");
	});
});

describe("namedEffectArt", () => {
	test("draws a text item from its name, and nothing else", () => {
		expect(namedEffectArt("Death Card: I Was Typing")).not.toBeNull();
		expect(namedEffectArt("Limited Hud Title: Elf")).not.toBeNull();
		expect(namedEffectArt("Name Tag: Esquire")).toBeNull();
		expect(namedEffectArt("Strange Part")).toBeNull();
	});
});

describe("bubbleLines", () => {
	test("wraps at word breaks and keeps three lines at most", () => {
		expect(bubbleLines("gg")).toEqual(["gg"]);
		expect(bubbleLines("Need a Medic here")).toEqual(["Need a Medic", "here"]);
		const long = bubbleLines("one two three four five six seven eight nine");
		expect(long).toHaveLength(3);
		expect(long[2]?.endsWith("…")).toBe(true);
	});
});
