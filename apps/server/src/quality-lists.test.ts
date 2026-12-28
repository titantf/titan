// Every list and table of item qualities follows ITEM_QUALITIES of
// @hype/contracts/items, so a new quality (Holy, Divine and Grand came with
// Chemistry Sets) cannot be missed anywhere: the game contract, the server's
// sort orders, the web colours, the SourceMod colour tables and the player
// docs. Pure: no database.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { levelTierRuns } from "@hype/contracts/chat-prefix-look";
import {
	CRAFTED_QUALITIES,
	ITEM_QUALITIES,
	QUALITY_RGB,
	qualityHex,
} from "@hype/contracts/items";
import { ITEM_RARITY_ORDER } from "@hype/game-contract";

import { QUALITY_ORDER_DESC } from "./services/commerce/constants";
import { RARITY_HIGH_FIRST } from "./services/inventory/queries";
import { droppableFilter, isNeverDropped } from "./services/inventory/variants";

const REPO = join(import.meta.dir, "..", "..", "..");
const SCRIPTING = join(REPO, "game/tf/addons/sourcemod/scripting");
const read = (path: string) => readFileSync(path, "utf8");

/** SourcePawn tables: `names[]` (or g_Rarities) and the matching `colors[]`. */
const PLUGIN_TABLES = [
	"include/titan/items.inc",
	"include/titan/challenges.inc",
	"titan-battlepass/globals.sp",
	"titan-consumables/globals.sp",
	"titan-store/globals.sp",
	"titan-items/backpack_filters.sp",
	"titan-economy/pure.sp",
];

const STRING_RE = /"([^"]*)"/g;
const NAMES_RE = /(?:names\[\]\[\] = \{|g_Rarities\[\]\[\] =\s*\{)([^}]*)\}/;
const COLORS_RE = /colors\[\]\[\] = \{([^}]*)\}/;
const TIER_COLORS_RE = /g_sTierColors\[\d*\]\[\] = \{([^}]*)\}/;
const RARE_RE = /rare\[\]\[\] = \{([^}]*)\}/;
const RGB_RE = /^rgb\(\d+ \d+ \d+\)$/;
const HEX_RE = /^[0-9A-F]{6}$/;
const strings = (line: string) =>
	[...line.matchAll(STRING_RE)].map((m) => m[1] ?? "");

function pluginTable(file: string) {
	const text = read(join(SCRIPTING, file));
	const names = text.match(NAMES_RE);
	const colors = text.match(COLORS_RE);
	return {
		colors: colors ? strings(colors[1] ?? "") : null,
		names: strings(names?.[1] ?? ""),
	};
}

describe("quality lists", () => {
	test("every quality has a colour and a hex code", () => {
		for (const quality of ITEM_QUALITIES) {
			expect(QUALITY_RGB[quality]).toMatch(RGB_RE);
			expect(qualityHex(quality)).toMatch(HEX_RE);
		}
		expect(qualityHex("Holy")).toBe("1AA691");
		expect(qualityHex("Iconic")).toBe("FF4F9A");
	});

	test("Iconic sits between Lost and Titanium (#299)", () => {
		expect(ITEM_QUALITIES.slice(-3)).toEqual(["Lost", "Iconic", "Titanium"]);
	});

	test("crafted rarities sit just below Sacred, least to most rare", () => {
		const at = (q: string) => (ITEM_QUALITIES as readonly string[]).indexOf(q);
		expect(CRAFTED_QUALITIES).toEqual(["Holy", "Divine", "Grand", "Sacred"]);
		expect(at("Holy")).toBe(at("Mythic") + 1);
		expect(at("Divine")).toBe(at("Holy") + 1);
		expect(at("Grand")).toBe(at("Divine") + 1);
		expect(at("Sacred")).toBe(at("Grand") + 1);
	});

	test("game contract and server sort orders match ITEM_QUALITIES", () => {
		expect([...ITEM_RARITY_ORDER]).toEqual([...ITEM_QUALITIES]);
		expect([...QUALITY_ORDER_DESC]).toEqual([...ITEM_QUALITIES].reverse());
		expect([...RARITY_HIGH_FIRST]).toEqual([...ITEM_QUALITIES].reverse());
	});

	test.each(PLUGIN_TABLES)("%s lists every quality", (file) => {
		const { colors, names } = pluginTable(file);
		expect(names).toEqual([...ITEM_QUALITIES]);
		if (colors) {
			// Every colour, not only the new ones: Lost was 332075 in game and
			// 0BB2D4 on the site until #821.
			expect(colors.map((c) => c.toUpperCase())).toEqual(
				ITEM_QUALITIES.map((q) => qualityHex(q))
			);
		}
	});

	test.each(["titan-chat/format.sp", "titan-economy/levelup.sp"])(
		"%s colours the level tiers, Civilian to Elite, as the site",
		(file) => {
			const text = read(join(SCRIPTING, file));
			// One tier every 25 levels, from level 1.
			const site = [1, 26, 51, 76, 101, 126].map(
				(level) => levelTierRuns(level)[0]?.color
			);
			const plugin = strings(text.match(TIER_COLORS_RE)?.[1] ?? "");
			expect(plugin.map((c) => `#${c}`)).toEqual(site as string[]);
		}
	);

	test("titan-store speaks loot lines for the crafted rarities", () => {
		// The reveal (Use_Reveal) moved out of use.sp into reveal.sp (b25cc683).
		const reveal = read(join(SCRIPTING, "titan-store/reveal.sp"));
		for (const quality of CRAFTED_QUALITIES) {
			expect(reveal).toContain(`StrEqual(rarity, "${quality}")`);
		}
	});

	test("the plugins treat Iconic as rare (#299)", () => {
		const reveal = read(join(SCRIPTING, "titan-store/reveal.sp"));
		expect(reveal).toContain('StrEqual(rarity, "Iconic")');
		const loot = read(join(SCRIPTING, "titan-supply/loot.sp"));
		expect(strings(loot.match(RARE_RE)?.[1] ?? "")).toEqual(
			ITEM_QUALITIES.slice(ITEM_QUALITIES.indexOf("Rare"))
		);
	});

	test("the player docs list every quality", () => {
		const docs = read(
			join(REPO, "apps/fumadocs/content/docs/economy/index.mdx")
		);
		for (const quality of ITEM_QUALITIES) {
			expect(docs).toContain(`**${quality}**`);
		}
	});
});

describe("never dropped", () => {
	const base = { parentId: null, quality: "Sacred", type: "Trail" };
	test("crafted variants, crafted-only qualities, Titanium, Iconic and sets", () => {
		expect(isNeverDropped(base)).toBe(false);
		expect(isNeverDropped({ ...base, parentId: "x" })).toBe(true);
		expect(isNeverDropped({ ...base, quality: "Holy" })).toBe(true);
		expect(isNeverDropped({ ...base, quality: "Titanium" })).toBe(true);
		expect(isNeverDropped({ ...base, quality: "Iconic" })).toBe(true);
		expect(isNeverDropped({ ...base, type: "Chemistry Set" })).toBe(true);
		expect(isNeverDropped({ ...base, type: "Blueprint" })).toBe(true);
		expect(isNeverDropped({ ...base, type: "Hunt Card" })).toBe(true);
		for (const type of ["Art Piece", "Artwork"]) {
			expect(isNeverDropped({ ...base, type })).toBe(true);
		}
		for (const type of ["Pet", "Pet Egg", "Pet Food"]) {
			expect(isNeverDropped({ ...base, type })).toBe(true);
		}
		expect(isNeverDropped({ ...base, parentId: "x", quality: "Rare" })).toBe(
			false
		);
	});

	test("the Mongo filter excludes the same definitions", () => {
		const nor = droppableFilter().$nor as Record<string, unknown>[];
		expect(nor).toContainEqual({
			quality: { $in: ["Titanium", "Iconic", "Holy", "Divine", "Grand"] },
		});
		expect(nor).toContainEqual({ type: "Chemistry Set" });
		expect(nor).toContainEqual({ type: "Blueprint" });
		expect(nor).toContainEqual({ type: "Hunt Card" });
		expect(nor).toContainEqual({ type: { $in: ["Art Piece", "Artwork"] } });
		expect(nor).toContainEqual({
			type: { $in: ["Pet", "Pet Egg", "Pet Food"] },
		});
		expect(nor).toContainEqual({
			parentId: { $type: "objectId" },
			quality: { $in: [...CRAFTED_QUALITIES] },
		});
	});
});
