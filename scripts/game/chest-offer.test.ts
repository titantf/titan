// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the finding it pins
// "Open your chest now?" is only asked where the chest opens (#1670): after a
// level-up the question was shown on every server, and Yes answered "This
// isn't available on this server." where the casino gate refused. The question
// and every opening now go through one check (include/titan/chests.inc).
// Source pins: there is no SourcePawn VM in CI. What the API sends per server
// is tested in apps/server/src/services/game/casino/arcade-trust.test.ts.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../..");
const file = (path: string) =>
	readFileSync(join(ROOT, path), "utf8").replaceAll("\r\n", "\n");
const read = (path: string) =>
	file(`game/tf/addons/sourcemod/scripting/${path}`);

const chests = read("include/titan/chests.inc");
const offer = read("titan-items/chestoffer.sp");
const open = read("titan-items/chestopen.sp");
const backpack = read("titan-items/backpack.sp");
const hub = read("titan-items/store.sp");
const use = read("titan-store/use.sp");
const levelreward = read("titan-economy/levelreward.sp");
const loot = read("titan-supply/loot.sp");

/** A top-level function, from its name to the closing brace in column 0. */
function fn(source: string, name: string): string {
	const m = new RegExp(
		`^[a-zA-Z ]*\\b${name}\\([^;]*?\\)\\n\\{[\\s\\S]*?^\\}`,
		"mu"
	).exec(source);
	if (!m) {
		throw new Error(`function ${name} not found`);
	}
	return m[0];
}

describe("the question and the opening share one check", () => {
	test("no question where the opening is refused", () => {
		const show = fn(offer, "ChestOffer_Show");
		expect(show).toMatch(
			/^\tif \(!ChestOffer_CanOffer\(client, name\)[^\n]*\)\n\t\{\n\t\treturn;/mu
		);
		expect(show.indexOf("ChestOffer_CanOffer(")).toBeLessThan(
			show.indexOf("new Menu(")
		);
		expect(fn(offer, "ChestOffer_CanOffer")).toContain(
			"&& TitanChest_CanOffer(client, ChestOpen_IsFragment(name));"
		);
	});

	test("asked only when the check passes or the 18+ question is all that is left", () => {
		expect(fn(chests, "TitanChest_CanOffer")).toContain(
			"return TitanChest_Check(client, fragment, why) || why == TitanArcadeWhy_Ask;"
		);
		expect(fn(chests, "TitanChest_CanOpen")).toContain(
			"if (TitanChest_Check(client, fragment, why))"
		);
	});

	test("every way a chest opens uses it", () => {
		expect(fn(offer, "ChestOffer_Open")).toContain(
			"ChestOpen_ByName(client, g_sChestOfferName[client]);"
		);
		expect(fn(open, "ChestOpen_Start")).toMatch(
			/if \(!TitanChest_CanOpen\(client, s_Open\[client\]\.fragment, "sm_chests " \.\.\. CHEST_OPEN_ARG\)\)\s*\{\s*return;/u
		);
		expect(fn(backpack, "Command_Chests")).toContain(
			"if (!TitanChest_Command(client, gate))"
		);
		expect(fn(hub, "Store_MenuHandler")).toMatch(
			/StrEqual\(parts\[0\], "chests"\)\)\s*\{\s*if \(TitanChest_CanOpen\(client\)\)\s*\{\s*Backpack_Open\(client, View_Chests, ""\);/u
		);
		expect(fn(hub, "Store_IsArcadeEntry")).not.toContain('"chests"');
		expect(fn(use, "Use_Start")).toContain(
			"if ((kind == Use_Chest || kind == Use_Fragment) && !TitanChest_CanOpen(client, kind == Use_Fragment))"
		);
		for (const source of [offer, open, backpack, use]) {
			expect(source).not.toMatch(/TitanArcade_(?:CanPlay|Command)\(/u);
		}
	});

	test("the level-up panel opens the chest itself, Later leaves it (#2029)", () => {
		const panel = fn(levelreward, "LevelUp_PanelHandler");
		expect(panel).toContain(
			"action == MenuAction_Select && key == LEVELUP_KEY_OPEN &&"
		);
		expect(panel).toContain(
			"!TitanItems_OpenOfferedChest(client, g_sLevelUpChest[client])"
		);
		const native = fn(offer, "Native_OpenOfferedChest");
		expect(native.indexOf("!ChestOffer_CanOffer(client, name)")).toBeLessThan(
			native.indexOf("ChestOffer_Open(client);")
		);
	});

	test("supply chests and supply drops ask through titan-items", () => {
		expect(fn(loot, "Loot_OfferChest")).toContain(
			"TitanItems_OfferChest(client, name);"
		);
	});
});

describe("a server without the casino", () => {
	test("the plugin knows every `chests` value the API sends", () => {
		const values = /chests: z\.enum\(\[([^\]]+)\]\)\.optional\(\)/u.exec(
			file("packages/game-contract/src/domains/casino-arcade.ts")
		)?.[1];
		expect(values).toBe('"open", "confirm", "under18", "off"');
		const rule = fn(chests, "TitanChest_RuleSection");
		for (const value of ["open", "confirm", "under18"]) {
			expect(rule).toContain(`StrEqual(rule, "${value}")`);
		}
		expect(rule).toContain(": TitanChestRule_Off;"); // anything else fails closed
	});

	test("where chests can't open, the level-up panel says where the chest is", () => {
		const reward = fn(levelreward, "LevelUp_OnReward");
		expect(reward).toMatch(
			/if \(chest\[0\] != '\\0' && !offer\)\s*\{\s*panel\.DrawText\(chests > 1 \? " \\nYour chests are in your inventory\.\\n \\nOpen them at titan\.tf\/inventory"\s*: " \\nYour chest is in your inventory\.\\n \\nOpen it at titan\.tf\/inventory"\);/u
		);
		expect(reward).toMatch(
			/if \(offer\)\s*\{[^}]*panel\.Send\(client, LevelUp_PanelHandler/u
		);
		expect(fn(levelreward, "LevelUp_CanOfferChest")).toContain(
			"&& TitanItems_CanOfferChest(client, name);"
		);
	});
});

describe("the server log", () => {
	test("a level-up chest opened from the question leaves one line, without the player's name", () => {
		const result = fn(offer, "ChestOffer_OnChestResult");
		expect(result).toContain(
			'LogMessage("[chest-offer] #%d opened a chest from the level-up question: offered %s, opened %s",'
		);
		expect(result).toContain("if (opened && ");
		expect(offer).not.toMatch(/LogMessage\([^;]*%[LN]/u);
		expect(
			fn(read("titan-items/actions_results.sp"), "Actions_OnUseResult")
		).toContain("ChestOffer_OnChestResult(client, applied);");
		expect(fn(open, "ChestOpen_Use")).toContain(
			"ChestOffer_OnChestUsed(client, item.name);"
		);
	});
});
