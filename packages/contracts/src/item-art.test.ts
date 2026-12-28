/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	chemistrySetOf,
	type DrawableItem,
	generatedArtKind,
	inkOn,
	itemArtColour,
	itemArtKind,
	itemPaintwork,
	songInitials,
	TAG_FACE,
	tagWords,
} from "./item-art";

const TAG_IMAGE = "images/items/name_tag.png";

/** The paint of an item as both the site and the app draw it. */
function paintOf(item: DrawableItem, qualityColor?: string) {
	const kind = itemArtKind(item);
	return kind
		? itemPaintwork({
				color: itemArtColour(item, kind),
				kind,
				name: item.name,
				qualityColor,
			})
		: null;
}

describe("itemArtKind", () => {
	test("the generic pictures are drawn, at any address", () => {
		for (const image of [TAG_IMAGE, `/assets/${TAG_IMAGE}`]) {
			expect(itemArtKind({ image, type: "Name Tag" })).toBe("tag");
		}
		expect(generatedArtKind("images/items/rem.png")).toBe("music");
	});

	test("an item with its own picture keeps it", () => {
		expect(itemArtKind({ image: "images/items/hat.png", type: "Hat" })).toBe(
			null
		);
	});

	test("a title is a tag whatever its picture (#1171)", () => {
		expect(itemArtKind({ image: "", type: "Player Title" })).toBe("tag");
	});
});

describe("itemPaintwork", () => {
	test("a tag takes its own colour, then its rarity's", () => {
		const tag = { image: TAG_IMAGE, name: "Name Tag: Boss", type: "Name Tag" };
		expect(paintOf({ ...tag, effect: "FF8800" }, "#111111")?.fill).toBe(
			"#FF8800"
		);
		expect(paintOf(tag, "#111111")?.fill).toBe("#111111");
	});

	test("a tag whose words change colour shows each colour (#1534)", () => {
		const paint = paintOf({
			colouredName: "Name Tag: #ff0000Red#0000ffBlue",
			image: TAG_IMAGE,
			name: "Name Tag: RedBlue",
			type: "Name Tag",
		});
		expect(paint?.fade).toEqual(["#ff0000", "#0000ff"]);
	});

	test("a painted copy shows its paint (#1357)", () => {
		const paint = paintOf({
			function: "FF8800",
			image: TAG_IMAGE,
			name: "Name Tag: Boss",
			paint: { spec: "sweep 7 4FE3D0 B48CFF" },
			type: "Name Tag",
		});
		expect(paint?.gradient?.stops).toHaveLength(2);
		expect(paint?.fill.toLowerCase()).toBe("#4fe3d0");
		expect(paint?.fade).toBeUndefined();
	});

	test("a name dye has two cans, a chat dye one bubble", () => {
		const dye = { name: "Name Dye: Team", type: "Name Dye" };
		expect(
			paintOf({
				...dye,
				effect: "#aa0000,#0000aa",
				image: "images/items/name_paint.png",
			})
		).toMatchObject({ fill: "#aa0000", second: "#0000aa" });
		expect(
			paintOf({
				effect: "#aa0000",
				image: "images/items/chat_paint.png",
				name: "Chat Dye: Red",
				type: "Chat Dye",
			})
		).toMatchObject({ fill: "#aa0000", second: undefined });
	});

	test("a sound has a colour from its name, never from its function", () => {
		const horn = {
			effect: "#aa0000",
			image: "images/items/battle_cry.png",
			name: "Battle Cry: Charge",
		};
		const paint = paintOf(horn);
		expect(paint?.fill).not.toBe("#aa0000");
		expect(paintOf(horn)).toEqual(paint);
	});
});

describe("words", () => {
	test("one line stands in the middle of the tag, two around it", () => {
		const one = tagWords("Name Tag: Boss");
		expect(one.lines.map((line) => line.text)).toEqual(["Boss"]);
		expect(one.lines[0]?.y).toBeGreaterThan(TAG_FACE.y);
		const two = tagWords("Name Tag: The Most Honourable Gentleman").lines;
		expect(two).toHaveLength(2);
		expect(two[0]?.y).toBeLessThan(TAG_FACE.y);
		expect(two[1]?.y).toBeGreaterThan(TAG_FACE.y);
	});

	test("a Chemistry Set says the words of the item it makes", () => {
		const set = tagWords("Holy Chemistry Set: Name Tag: Heartless");
		expect(set).toEqual(tagWords("Name Tag: Heartless"));
		expect(songInitials("Grand Chemistry Set: REM: a-ha - Take On Me")).toBe(
			"AH"
		);
	});

	test("a Chemistry Set is known by its name", () => {
		expect(chemistrySetOf("Sacred Chemistry Set: Trail: One Piece")).toEqual({
			rarity: "Sacred",
			target: "Trail: One Piece",
		});
		expect(chemistrySetOf("Trail: One Piece")).toBeNull();
	});

	test("a record shows the song's initials", () => {
		expect(songInitials("REM: a-ha - Take On Me")).toBe("AH");
		expect(songInitials("REM: ???")).toBe("♪");
	});

	test("dark ink on a light tag, light ink on a dark one", () => {
		expect(inkOn("#ffffff")).not.toBe(inkOn("#000000"));
	});
});
