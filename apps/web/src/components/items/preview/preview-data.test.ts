/// <reference types="bun" />

/** The item preview card's lines: every line from a real field, none made up. */
import { describe, expect, test } from "bun:test";
import { ITEM_QUALITIES } from "@hype/contracts/items";

import { itemSound } from "@/lib/item-sounds";
import { contrastRatio, MIN_CONTRAST } from "@/lib/name-color";

import {
	mergeCatalog,
	needsCatalog,
	previewDescription,
	previewKindLine,
	previewLines,
	previewNameColor,
	previewNameInk,
	previewTitle,
	TF2_UNIQUE,
} from "./preview-data";

describe("title and name colour", () => {
	test("quality goes in front, except Common", () => {
		expect(previewTitle({ name: "Party Hat", quality: "Rare" })).toBe(
			"Rare Party Hat"
		);
		expect(previewTitle({ name: "Party Hat", quality: "Common" })).toBe(
			"Party Hat"
		);
	});

	test("an Unusual title says so, with its effect (#1449)", () => {
		const unusual = { id: 13, name: "Burning Flames" };
		expect(
			previewTitle({ name: "Title: Boss", quality: "Rare", unusual })
		).toBe("Unusual Rare Title: Boss");
		expect(
			previewTitle({ name: "Title: Boss", quality: "Common", unusual })
		).toBe("Unusual Title: Boss");
		expect(
			previewLines({ name: "Title: Boss", type: "Player Title", unusual })
		).toContainEqual({
			text: "Unusual Effect: Burning Flames",
			tone: "unusual",
		});
	});

	test("a resized title says its size, after its paint (#1676)", () => {
		const lines = previewLines({
			name: "Title: Boss",
			paint: { key: "custom", spec: "FF0000" },
			titleSize: { at: "2026-12-23T00:00:00.000Z", percent: 125 },
			type: "Player Title",
		}).map((line) => line.text);
		expect(lines.at(-1)).toBe("Title Size: 125%");
		expect(lines.at(-2)).toStartWith("Paint Color: ");
		expect(
			previewLines({ name: "Title: Boss", type: "Player Title" }).some((line) =>
				line.text.startsWith("Title Size")
			)
		).toBe(false);
	});

	test("a name its owner gave a copy is in quotes, and its real name is a line (#1358)", () => {
		const item = {
			customName: "Old Faithful",
			name: "Party Hat",
			quality: "Rare",
			type: "Trail",
		};
		expect(previewTitle(item)).toBe('"Old Faithful"');
		expect(previewLines(item)[0]?.text).toBe("Item: Party Hat");
		expect(previewTitle({ ...item, customName: null })).toBe("Rare Party Hat");
	});

	test("a Strange copy has its rank before the name and its kills as a line (#316)", () => {
		const item = {
			name: "Party Hat",
			quality: "Rare",
			strange: { kills: 1234 },
			type: "Trail",
		};
		expect(previewTitle(item)).toBe("Face-Melting Rare Party Hat");
		expect(previewLines(item)[0]?.text).toBe("Face-Melting, Kills: 1,234");
		expect(previewTitle({ ...item, customName: "Old Faithful" })).toBe(
			'"Old Faithful"'
		);
	});

	test("a name that already starts with its quality is not doubled", () => {
		expect(previewTitle({ name: "Rare Crate", quality: "Rare" })).toBe(
			"Rare Crate"
		);
	});

	test("TF2 items use TF2's Unique yellow and keep their name", () => {
		const item = {
			name: "Rocket Launcher",
			quality: "Rare",
			tf2: { icon: "x", slot: "Primary" },
		};
		expect(previewNameColor(item)).toBe(TF2_UNIQUE);
		expect(
			previewNameColor({ ...item, tf2: { ...item.tf2, color: "#cf6a32" } })
		).toBe("#cf6a32");
		expect(previewTitle(item)).toBe("Rocket Launcher");
		expect(previewKindLine(item)).toBe("Primary weapon");
		const kindIn = (slot: string | null) =>
			previewKindLine({ ...item, tf2: { ...item.tf2, slot } });
		expect(kindIn("Cosmetic 2")).toBe("Cosmetic item");
		expect(kindIn("Taunt")).toBe("Taunt");
		expect(kindIn("Watch")).toBe("Watch");
		// A trade does not know it (#5071).
		expect(kindIn(null)).toBeNull();
	});

	test("every name reads on the card, which is dark in both themes", () => {
		// `--tip-bg` in item-preview.css.
		const card = "#24201c";
		const tf2 = (color: string) => ({
			name: "Rocket Launcher",
			tf2: { color, icon: "x", slot: "Primary" },
		});
		const items = [
			...ITEM_QUALITIES.map((quality) => ({ name: "Party Hat", quality })),
			// Collector's, Valve, Vintage and Unusual.
			...["#aa0000", "#a50f79", "#476291", "#8650ac"].map(tf2),
		];
		for (const item of items) {
			const ratio = contrastRatio(previewNameInk(item), card);
			expect(ratio).toBeGreaterThanOrEqual(MIN_CONTRAST);
		}
		// A colour that already reads is not touched.
		expect(previewNameInk({ name: "Hat", quality: "Mythic" })).toBe("#ffd700");
	});

	test("a level range is spelled out, a set level and the type are kept", () => {
		expect(
			previewKindLine({
				levelRange: { max: 100, min: 1 },
				name: "Name Tag: Flowers",
				type: "Name Tag",
			})
		).toBe("Level 1 to 100 Name Tag");
		expect(
			previewKindLine({ level: 42, name: "a", type: "50-50 Ticket" })
		).toBe("Level 42 50-50 Ticket");
	});

	test("a copy never shows the range of its item (#1621)", () => {
		const item = {
			levelRange: { max: 100, min: 1 },
			name: "Name Tag: Flowers",
			serial: 7,
			type: "Name Tag",
		};
		expect(previewKindLine(item)).toBe("Name Tag");
		expect(previewKindLine({ ...item, level: 42 })).toBe("Level 42 Name Tag");
		// Several copies in one tile: no serial, and no range either.
		const def = { levelRange: item.levelRange };
		const stack = { levelRange: null, name: item.name };
		expect(mergeCatalog(stack, def).levelRange).toBeNull();
		expect(mergeCatalog({ name: item.name }, def).levelRange).toEqual(
			item.levelRange
		);
	});
});

describe("description", () => {
	test("legacy filler is never shown", () => {
		expect(
			previewDescription({ description: "No description.", name: "a" })
		).toBe(null);
		expect(previewDescription({ description: "  ", name: "a" })).toBe(null);
	});

	test("a description that only repeats the type line is left out", () => {
		const typeExplanation =
			"Replaces your Battle Cry voice lines. Equip it to a battle cry slot.";
		expect(
			previewDescription({
				description: "Replaces your Battle Cry voicelines.",
				name: "Battle Call: Trager",
				typeExplanation,
			})
		).toBe(null);
		expect(
			previewDescription({
				description: "Recorded by Trager.",
				name: "Battle Call: Trager",
				typeExplanation,
			})
		).toBe("Recorded by Trager.");
	});

	test("a three-line description keeps its lines (#1257)", () => {
		expect(
			previewDescription({
				description: "Line one\r\nLine two\nLine three\n",
				name: "a",
			})
		).toBe("Line one\nLine two\nLine three");
	});

	test("a written backslash-n becomes a line break", () => {
		expect(previewDescription({ description: "a\\nb", name: "a" })).toBe(
			"a\nb"
		);
	});
});

describe("attribute lines", () => {
	test("a chat dye shows its colour as a neutral line with a swatch", () => {
		const lines = previewLines({
			function: "ff8800",
			name: "Chat Dye: Orange",
			type: "Chat Dye",
		});
		const colour = lines.find((l) => l.swatch);
		expect(colour).toEqual({
			swatch: "#FF8800",
			text: "Chat colour: #FF8800",
			tone: "neutral",
		});
	});

	test("a name dye shows both team colours", () => {
		const lines = previewLines({
			function: "aa0000,0000bb",
			name: "Name Dye",
			type: "Name Dye",
		}).filter((l) => l.swatch);
		expect(lines.map((l) => l.text)).toEqual([
			"Name on RED: #AA0000",
			"Name on BLU: #0000BB",
		]);
	});

	test("a name tag of several colours lists each (#1534)", () => {
		const tag = {
			colouredName: "Name Tag: #5773f1Black #6a74eeKnight",
			function: "",
			name: "Name Tag: Black Knight",
			quality: "Rare",
			type: "Name Tag",
		};
		expect(previewTitle(tag)).toBe("Rare Name Tag: #5773f1Black #6a74eeKnight");
		expect(previewLines(tag)).toContainEqual({
			swatch: "linear-gradient(90deg, #5773F1, #6A74EE)",
			text: "Tag colours: #5773F1, #6A74EE",
			tone: "neutral",
		});
		// A painted copy shows its paint instead.
		const painted = { ...tag, paint: { key: "custom", spec: "FF0000" } };
		expect(
			previewLines(painted).some((l) => l.text.startsWith("Tag colour"))
		).toBe(false);
	});

	test("a name tag of one colour shows it", () => {
		expect(
			previewLines({
				function: "ff8800",
				name: "Name Tag: Orange",
				type: "Name Tag",
			})
		).toContainEqual({
			swatch: "#FF8800",
			text: "Tag colour: #FF8800",
			tone: "neutral",
		});
	});

	test("trash reads red, other explanations blue", () => {
		const [trash] = previewLines({ name: "Junk", type: "Trash" });
		const [call] = previewLines({ name: "Call", type: "Battle Call" });
		if (trash) {
			expect(trash.tone).toBe("negative");
		}
		expect(call?.tone).toBe("positive");
	});

	test("no fields, no lines", () => {
		expect(previewLines({ name: "Something" })).toEqual([]);
	});

	test("a painted TF2 item shows the paint", () => {
		expect(
			previewLines({
				name: "Hat",
				tf2: {
					icon: "x",
					paint: { color: 0x7d_40_71, name: "A Deep Commitment to Purple" },
					slot: "Cosmetic 1",
				},
			})
		).toEqual([
			{
				swatch: "#7d4071",
				text: "Paint Color: A Deep Commitment to Purple",
				tone: "neutral",
			},
		]);
	});
});

describe("catalog fill", () => {
	test("asks the catalog only when a field is missing and an id is known", () => {
		expect(needsCatalog({ name: "a" })).toBe(false);
		expect(needsCatalog({ itemId: "1", name: "a" })).toBe(true);
		expect(
			needsCatalog({
				description: "",
				function: "",
				itemId: "1",
				name: "a",
				type: "Hat",
			})
		).toBe(false);
	});

	test("keeps what the place had and fills the rest", () => {
		const merged = mergeCatalog(
			{ itemId: "1", name: "Mine", quality: "Rare" },
			{
				description: "From the catalog",
				name: "Other",
				quality: "Common",
				type: "REM",
			}
		);
		expect(merged.name).toBe("Mine");
		expect(merged.quality).toBe("Rare");
		expect(merged.description).toBe("From the catalog");
		expect(merged.type).toBe("REM");
	});
});

describe("in-game previews", () => {
	test("sound items map to their FastDL folder", () => {
		expect(itemSound("Battle Call", "748")?.url).toBe("/item-sounds/6/748.mp3");
		expect(itemSound("REM", "2323")?.url).toBe("/item-sounds/24/2323.mp3");
		expect(itemSound("Hat", "748")).toBe(null);
		expect(itemSound("Battle Call", "../etc/passwd")).toBe(null);
	});
});
