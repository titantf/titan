// Weapons without an Australium look under the Golden skin (titantf/titan#1659):
// a plain war paint of TF2 in the gold tint (titan-cosmetics/skin_paint.sp), and
// the bows in first person (skin_bow.sp). `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game",
	"tf",
	"addons",
	"sourcemod",
	"scripting"
);
const read = (...path: string[]): string =>
	readFileSync(join(SCRIPTING, ...path), "utf8");
const PAINT = read("titan-cosmetics", "skin_paint.sp");
const COPY = read("titan-cosmetics", "skin_copy.sp");
const WEAPONS = read("titan-cosmetics", "skin_weapons.sp");
const WORN = read("titan-cosmetics", "skin_worn.sp");
const BOW = read("titan-cosmetics", "skin_bow.sp");
const GLOBALS = read("titan-cosmetics", "globals.sp");
const MAIN = read("titan-cosmetics.sp");
const GOLD_ITEMS = read("include", "titan", "gold-items.inc");

const MODEL_ROWS = /s_sPaintModel\[\]\[\] = \{([^}]*)\}/u;
const ITEM_ROWS = /s_iPaintItem\[[^=]*= \{([^}]*)\}/u;
const GOLD_MODEL = /"models\/[^"]*\/(c_[a-z_]+)\.mdl"/gu;
const COMMA = /,\s*/u;

/** The text of a function, up to the brace that closes it at column 0. */
function body(source: string, signature: string): string {
	const start = source.indexOf(signature);
	const end = source.indexOf("\n}", start);
	if (start < 0 || end < 0) {
		throw new Error(`missing ${signature}`);
	}
	return source.slice(start, end);
}

const rows = (pattern: RegExp): string[] =>
	(pattern.exec(PAINT)?.[1] ?? "")
		.split(COMMA)
		.map((row) => row.trim())
		.filter((row) => row !== "");

describe("the gold paint on weapons without an Australium look (#1659)", () => {
	const models = rows(MODEL_ROWS).map((row) => row.replaceAll('"', ""));
	const items = rows(ITEM_ROWS).map(Number);

	test("every model of the table has its item, once", () => {
		expect(models.length).toBeGreaterThan(30);
		expect(items).toHaveLength(models.length);
		expect(items.every((item) => Number.isInteger(item) && item > 0)).toBe(
			true
		);
		expect(new Set(models).size).toBe(models.length);
		expect(new Set(items).size).toBe(items.length);
	});

	test("no model of the table has TF2's own gold: that one comes first", () => {
		const gold = new Set(
			[...GOLD_ITEMS.matchAll(GOLD_MODEL)].map((match) => match[1] ?? "")
		);
		expect(gold.has("c_knife")).toBe(true);
		expect(models.filter((model) => gold.has(model))).toEqual([]);
	});

	test("any other model gets the Knife's paint, see-through over the tinted weapon", () => {
		const item = body(PAINT, "int SkinPaint_Item(");
		expect(item).toContain("alpha = SKIN_PAINT_THIN;");
		expect(item).toContain("return SKIN_PAINT_KNIFE;");
		expect(item).not.toContain("return 0;");
	});

	test("the copy gets the paint before its level, and the gold tint", () => {
		const make = body(COPY, "int SkinCopy_Make(");
		const put = make.indexOf("SkinPaint_Put(copy);");
		expect(put).toBeGreaterThan(make.indexOf("SkinApply_GiveItem("));
		expect(make.indexOf("SkinApply_HideName(copy);")).toBeGreaterThan(put);
		expect(make).toContain("g_iStatueTint[kind][2], alpha);");
		const attributes = body(PAINT, "void SkinPaint_Put(");
		// The number of the paint is a whole number: its bits, not a float.
		expect(attributes).toContain(
			"SKIN_ATTRIB_PAINT, view_as<float>(SKIN_PAINT_KIT)"
		);
		expect(attributes).toContain("SKIN_ATTRIB_WEAR, SKIN_PAINT_WEAR");
	});

	test("first person has the metal: the game does not tint it", () => {
		expect(body(WEAPONS, "int SkinWeapons_First(")).toContain(
			"look >= SKIN_WEAPON_PAINT ? SKIN_WEAPON_METAL : look"
		);
		expect(body(WEAPONS, "void SkinWeapons_Cover(")).toContain(
			"SkinWeapons_First(look) : -1, SKIN_COPY_VIEW"
		);
	});

	test("another weapon in the same slot gets a new copy: an item can not change", () => {
		const aim = body(WEAPONS, "static int SkinWeapons_Aim(");
		const drop = aim.indexOf("SkinCopy_Remove(client, copy);");
		expect(drop).toBeGreaterThan(
			aim.indexOf("!SkinPaint_Fits(copy, weapon, model)")
		);
		expect(aim.indexOf("SkinCopy_Make(")).toBeGreaterThan(drop);
	});

	test("boots and shields have it too, and a server without tf2attributes the metal", () => {
		expect(body(WORN, "void SkinWorn_Cover(")).toContain(
			"SkinPaint_On() ? SKIN_COPY_OVER | SKIN_COPY_PAINT : SKIN_COPY_OVER"
		);
		expect(body(PAINT, "bool SkinPaint_On(")).toContain(
			"return g_bAttrib && SkinStock_On();"
		);
	});
});

describe("the bows in first person (#1659)", () => {
	test("the three items TF2 draws the other way round, and no copy over them", () => {
		expect(body(BOW, "static bool SkinBow_IsItem(")).toContain(
			"item == 56 || item == 1005 || item == 1092"
		);
		expect(body(WEAPONS, "void SkinWeapons_Cover(")).toContain(
			"!SkinBow_Is(weapon)"
		);
	});

	test("a bow goes out as the Golden Wrench and is always a bow again", () => {
		expect(body(BOW, "static void SkinBow_Dress(")).toContain(
			'"m_iItemDefinitionIndex", SKIN_BOW_GOLD_ITEM'
		);
		expect(body(BOW, "static void SkinBow_Dress(")).toContain(
			"CreateTimer(SKIN_BOW_SECONDS, Timer_SkinBowBack"
		);
		const back = body(BOW, "static void SkinBow_Back(");
		expect(back).toContain('"m_iItemDefinitionIndex", s_iBowItem[client]');
		expect(back).toContain('"m_bBeingRepurposedForTaunt", 0');
		expect(body(BOW, "public Action SkinBow_OnHurt(")).toContain(
			"SkinBow_Back(victim);"
		);
		expect(body(MAIN, "public void OnPluginEnd(")).toContain(
			"SkinBow_OnPluginEnd();"
		);
	});

	test("a bow is not made again over a weapon found in the fight", () => {
		const can = body(BOW, "static bool SkinBow_CanMake(");
		expect(can).toContain("TitanRobotWeapons_HeldSlots(client) == 0");
		expect(can).toContain("TitanLegends_HeldSlots(client) == 0");
		for (const native of [
			"TitanRobotWeapons_HeldSlots",
			"TitanLegends_HeldSlots",
		]) {
			expect(GLOBALS).toContain(`MarkNativeAsOptional("${native}");`);
		}
	});
});
