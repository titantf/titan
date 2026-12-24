// Golden and Ice skins cover weapons (game/tf/addons/sourcemod/scripting/
// titan-cosmetics/skin_weapons.sp and skin_copy.sp, issue #1549): the switch is
// a saved setting that is on by default; a weapon is never hidden and a weapon
// switch makes no new entity; the gold comes off at a disguise, a cloak, a
// death, a loadout change and the map end. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PLAYER_SETTINGS } from "../../packages/contracts/src/player-settings";

const SETTING_ROW = /\{ "skinWeapons", "Skin Covers Weapons", .*\},/u;
const HIDDEN_END =
	/if \(Titan_IsHidden\(client\)\)\s*\{\s*SkinCopy_RemoveFor\(client, SKIN_END_HIDE\);/u;
const TAUNT_END =
	/if \(!added\)\s*\{\s*SkinCopy_RemoveFor\(client, SKIN_END_TAUNT\);/u;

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
const MAIN = read("titan-cosmetics.sp");
const APPLY = read("titan-cosmetics", "skin_apply.sp");
const GLOBALS = read("titan-cosmetics", "globals.sp");
const MENU = read("titan-cosmetics", "skin_menu.sp");
const SKIN = read("titan-cosmetics", "skin.sp");
const STATUE = read("titan-cosmetics", "skin_statue.sp");
const WEAPONS =
	read("titan-cosmetics", "skin_weapons.sp") +
	read("titan-cosmetics", "skin_weapons_check.sp");
const WORN = read("titan-cosmetics", "skin_worn.sp");
const STOCK = read("titan-cosmetics", "skin_stock.sp");
const GOLD_ITEMS = read("include", "titan", "gold-items.inc");
const COPY = read("titan-cosmetics", "skin_copy.sp");
const COVERS = read("titan-cosmetics", "skin_covers.sp");
const ROBOT = read("titan-cosmetics", "skin_robot.sp");
const MVM_LOOK = read("titan-mvm", "charge-look.sp");
const numbers = (name: string): string[] =>
	(new RegExp(`${name}\\[\\] = \\{([^}]*)\\}`, "u").exec(GOLD_ITEMS)?.[1] ?? "")
		.split(",")
		.map((item) => item.trim());

/** The text of a function, up to the brace that closes it at column 0. */
function body(source: string, signature: string): string {
	const start = source.indexOf(signature);
	const end = source.indexOf("\n}", start);
	if (start < 0 || end < 0) {
		throw new Error(`missing ${signature}`);
	}
	return source.slice(start, end);
}

describe("skin covers weapons (#1549)", () => {
	test("the switch is a saved setting, on by default, and a row in !skins", () => {
		const setting = PLAYER_SETTINGS.find((row) => row.key === "skinWeapons");
		expect(setting?.default).toBe(true);
		expect(read("include", "titan", "settings.inc")).toMatch(SETTING_ROW);
		expect(body(WEAPONS, "void SkinWeapons_Load(")).toContain(
			'TitanAPI_GetSetting(client, "skinWeapons", value) && value == 0'
		);
		expect(body(WEAPONS, "void SkinWeapons_Toggle(")).toContain(
			'TitanAPI_SetSetting(client, "skinWeapons",'
		);
		expect(body(MENU, "void Skin_Menu(")).toContain(
			"menu.AddItem(SKIN_WEAPONS_ROW,"
		);
		expect(body(MENU, "public int Menu_Skins(")).toContain(
			"SkinWeapons_Toggle(client)"
		);
	});

	test("a weapon is never hidden: it draws the first person view", () => {
		expect(WEAPONS).not.toContain("SKIN_COPY_HIDE");
		expect(WEAPONS).not.toContain("RENDER_TRANSCOLOR");
	});

	test("a copy in gold metal is not tinted: a tint darkens it", () => {
		const make = body(
			read("titan-cosmetics", "skin_copy.sp"),
			"int SkinCopy_Make("
		);
		expect(make).not.toContain("SkinCopy_Tint(");
		expect(make).toContain("SetEntityRenderColor(copy, 255, 255, 255, 255)");
	});

	test("a weapon switch points the same copy at the next weapon", () => {
		const aim = body(WEAPONS, "static int SkinWeapons_Aim(");
		const reuse = aim.indexOf("SkinCopy_Retarget(");
		expect(reuse).toBeGreaterThan(0);
		expect(aim.indexOf("SkinCopy_Make(")).toBeGreaterThan(reuse);
		expect(aim).toContain('"m_hWeaponAssociatedWith", weapon');
	});

	test("no weapon stays plain: TF2's gold, else our own model, else the paint, else the metal", () => {
		const look = body(WEAPONS, "int SkinWeapons_Look(");
		const stock = look.indexOf("SkinStock_Item(weapon, model)");
		const cast = look.indexOf("SkinCast_Of(weapon, model)");
		expect(stock).toBeGreaterThan(0);
		expect(cast).toBeGreaterThan(stock);
		const paint = look.indexOf(
			"return SkinPaint_On() ? SKIN_WEAPON_PAINT + SkinWeapons_Slot(weapon) : SKIN_WEAPON_METAL;"
		);
		expect(paint).toBeGreaterThan(look.indexOf("return SKIN_WEAPON_CAST;"));
		// Only a weapon that is gold by itself has no copy.
		expect(look.match(/return -1;/gu)).toHaveLength(1);
		expect(look).toContain("if (SkinWeapons_IsOwnGold(weapon))");
		expect(WEAPONS).not.toContain("SkinWeapons_Fits");
	});

	test("boots, shields and backpacks get a copy too, within the entity limit", () => {
		const worn = body(WORN, "void SkinWorn_Cover(");
		expect(worn).toContain("SKIN_WORN_MAX");
		expect(worn).toContain("SkinCopy_Of(client, entity)");
		expect(worn).toContain("SkinCopy_Make(");
		expect(body(APPLY, "int SkinApply_GiveItem(")).toContain(
			"!Titan_CanSpawnEntity()"
		);
	});

	test("a copy is not drawn while the game hides the weapon", () => {
		const cover = body(WEAPONS, "void SkinWeapons_Cover(");
		expect(cover).toContain("SkinWeapons_Bare(client, weapon, model");
		expect(cover).toContain("SkinWeapons_Look(weapon, model, shown)");
		const bare = body(WEAPONS, "\nvoid SkinWeapons_Bare(");
		expect(bare).toContain("SkinWeapons_Stowed(client)");
		expect(bare).toContain("SKIN_EF_NODRAW) != 0");
		// The check follows the same rule, so it says why there is no gold.
		expect(body(WEAPONS, "bool SkinWeapons_Shows(")).toContain(
			"SkinWeapons_Bare(client, weapon, model"
		);
		expect(body(WEAPONS, "static int SkinWeapons_Aim(")).toContain(
			"SkinCopy_Show(copy, false)"
		);
	});

	test("copies end with the skin, a disguise or cloak, death, loadout and map", () => {
		expect(GLOBALS).toContain(
			"#define SKIN_END_ALWAYS (SKIN_END_SKIN | SKIN_END_HIDE | SKIN_END_DEATH | SKIN_END_LOADOUT)"
		);
		expect(WEAPONS).toContain("(SKIN_END_ALWAYS | SKIN_END_SWITCH)");
		const condition = body(APPLY, "void SkinApply_OnCondition(");
		expect(condition).toMatch(HIDDEN_END);
		expect(condition).toMatch(TAUNT_END);
		expect(body(STATUE, "void SkinStatue_Remove(")).toContain("SKIN_END_SKIN");
		expect(body(STATUE, "void SkinStatue_OnDeath(")).toContain(
			"SKIN_END_DEATH"
		);
		expect(body(SKIN, "void Skin_OnInventory(")).toContain("SKIN_END_LOADOUT");
		expect(body(MAIN, "public void OnMapEnd(")).toContain(
			"SkinCopy_OnMapEnd()"
		);
		expect(body(MAIN, "public void OnEntityDestroyed(")).toContain(
			"SkinCopy_OnDestroyed(entity)"
		);
	});

	test("on a disguise (#1841) they end with it too, and nothing hides the Spy", () => {
		expect(GLOBALS).toContain(
			"#define SKIN_ENDS_DISGUISE (SKIN_END_DISGUISE | SKIN_END_HIDE | SKIN_END_DEATH)"
		);
		const skin = read("titan-cosmetics", "disguise_skin.sp");
		expect(skin).not.toContain("m_nRenderFX");
		expect(skin).not.toContain("SetCustomModel");
		// Every part is one the game draws for the enemies of the Spy alone.
		expect(body(skin, "static int DisguiseSkin_Body(")).toContain(
			"SkinCopy_Disguise(body);"
		);
		expect(body(COPY, "int SkinCopy_Make(")).toContain(
			"SkinCopy_Disguise(copy);"
		);
		expect(body(COPY, "void SkinCopy_Disguise(")).toContain(
			'"m_bDisguiseWearable", 1)'
		);
	});

	test("sm_golden_check and sm_ice_check log the weapon, on and off", () => {
		expect(body(STATUE, "public Action Timer_SkinStatueWatch(")).toContain(
			"SkinWeapons_Shows("
		);
		expect(body(STATUE, "public Action Timer_SkinStatueCheckOff(")).toContain(
			"SkinWeapons_Clean("
		);
	});
});

describe("TF2's own gold on weapons (#1659)", () => {
	test("it is on, and a server switch turns it off", () => {
		expect(STOCK).toContain('CreateConVar("titan_gold_stock", "1"');
		expect(body(MAIN, "public void OnPluginStart(")).toContain(
			"SkinStock_Init();"
		);
		expect(body(WEAPONS, "int SkinWeapons_Look(")).toContain(
			"SkinStock_On() ? SkinStock_Item(weapon, model)"
		);
	});

	test("a server without tf2attributes shows the wrench metal: TF2's own gold needs a style", () => {
		expect(body(STOCK, "bool SkinStock_On(")).not.toContain("g_bAttrib");
		expect(body(STOCK, "int SkinStock_Item(")).toContain("if (!g_bAttrib ||");
	});

	test("the copy is the Australium item in its gold style; the real weapon keeps its item", () => {
		expect(body(COPY, "int SkinCopy_Make(")).toContain(
			"TF2Attrib_SetByDefIndex(copy, SKIN_ATTRIB_STYLE, SKIN_STOCK_STYLE)"
		);
		expect(GOLD_ITEMS).toContain("#define SKIN_ATTRIB_STYLE 542");
		expect(WEAPONS).not.toContain("TF2Attrib_");
		for (const source of [WEAPONS, STOCK]) {
			expect(source).not.toContain(
				'SetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex"'
			);
		}
	});

	test("the copy has no link to the weapon: the game would take the weapon's skin", () => {
		expect(body(WEAPONS, "static int SkinWeapons_Aim(")).toContain(
			"(flags & SKIN_COPY_STOCK) == 0 && GetEntPropEnt("
		);
		expect(body(COPY, "bool SkinCopy_DrawsStock(")).toContain(
			'"m_hWeaponAssociatedWith") != -1'
		);
	});

	test("hats get the gold tint and no wrench metal while it is on", () => {
		const dress = body(COVERS, "static void SkinCovers_Dress(");
		const tint = dress.indexOf("SkinCovers_TintOnly(kind)");
		expect(tint).toBeGreaterThan(0);
		expect(dress.indexOf("SkinCopy_Make(")).toBeGreaterThan(tint);
	});

	test("sm_golden_check logs the item, the style and the model", () => {
		expect(body(WEAPONS, "bool SkinWeapons_Shows(")).toContain(
			"as item %d style 1 on %s"
		);
	});
});

describe("an Australium robot's weapon (#1763)", () => {
	test("titan-mvm turns it on with the look and off with it", () => {
		expect(body(MVM_LOOK, "void Look_Refresh(")).toContain(
			"Titan_GoldRobotWeapon(client, true)"
		);
		expect(body(MVM_LOOK, "void Look_Clear(")).toContain(
			"Titan_GoldRobotWeapon(client, false)"
		);
		expect(MAIN).toContain(
			'CreateNative("TitanSkin_GoldRobot", Native_GoldRobot)'
		);
	});

	test("every plain weapon has a twin, and that twin has a gold style", () => {
		const twins = numbers("TITAN_GOLD_TWIN");
		expect(twins.length).toBeGreaterThan(5);
		expect(twins).toHaveLength(numbers("TITAN_GOLD_PLAIN").length);
		const styled = new Set(numbers("TITAN_GOLD_STYLED"));
		expect(twins.filter((item) => !styled.has(item))).toEqual([]);
	});

	test("the weapon is itself again before the robot drops it, and the style is no stat", () => {
		expect(body(ROBOT, "public Action SkinRobot_OnHurt(")).toContain(
			"SkinRobot_Restore(victim)"
		);
		const restore = body(ROBOT, "static void SkinRobot_Restore(");
		expect(restore).toContain("SkinRobot_Untint(client);");
		expect(body(ROBOT, "void SkinRobot_Look(")).toContain(
			"SkinRobot_Tint(client, weapon);"
		);
		expect(restore).toContain('"m_iItemDefinitionIndex", s_iRealItem[client]');
		expect(restore).toContain(
			"TF2Attrib_RemoveByDefIndex(weapon, SKIN_ATTRIB_STYLE)"
		);
		expect(
			body(
				read("include", "titan", "found-weapon-rules.inc"),
				"stock bool TitanFound_IsLook("
			)
		).toContain("attr == 542");
	});

	test("the log names every such robot's weapon and whether it is gold", () => {
		expect(body(ROBOT, "static void SkinRobot_Log(")).toContain(
			"holds %s (item %d), gold %s%s%s"
		);
	});
});
