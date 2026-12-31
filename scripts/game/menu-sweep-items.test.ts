// Menus of items, cosmetics, Titan+ and TF2 loadouts do what they say right
// there (#2029): lists reopen where they were, one press does harmless things,
// and what can't be undone asks first. Source pins: CI has no SourcePawn VM.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TF2_LOADOUT_LIST_MAX } from "../../packages/game-contract/src/domains/items-tf2-loadouts";

const SCRIPTING = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting"
);
const read = (path: string) =>
	readFileSync(join(SCRIPTING, path), "utf8").replaceAll("\r\n", "\n");

/** A top-level function of a file, up to the closing brace in column 0. */
function fn(path: string, name: string): string {
	const m = new RegExp(
		`^[a-zA-Z ]*\\b${name}\\([^;]*?\\)\\n\\{[\\s\\S]*?^\\}`,
		"mu"
	).exec(read(path));
	if (!m) {
		throw new Error(`function ${name} not found in ${path}`);
	}
	return m[0];
}

/** The part of `text` from `start` to the next `end`. */
function part(text: string, start: string, end: string): string {
	const from = text.indexOf(start);
	expect({ found: from >= 0, start }).toEqual({ found: true, start });
	return text.slice(from, text.indexOf(end, from));
}

const PANEL = "titan-items/inspect_panel.sp";
const ASKS = "titan-items/asks.sp";
const PLUS = "titan-plus/menu.sp";

describe("titan-items", () => {
	test("after an action the list reopens where it was", () => {
		expect(fn("titan-items/actions.sp", "Timer_ActionsReopen")).toContain(
			"Backpack_ProcessPrevious(client);"
		);
		expect(fn("titan-items/backpack.sp", "Backpack_ProcessPrevious")).toContain(
			"g_Menu[client].page > 0 ? g_Menu[client].page : 1"
		);
	});

	test("a filled loadout slot offers another item", () => {
		expect(fn(PANEL, "Inspect_Panel")).toContain(
			'"[> Pick another]", Action_Swap'
		);
		expect(read(PANEL)).toContain("case Action_Swap:");
	});

	test("the only style of an item switches with one press", () => {
		expect(read(PANEL)).toContain("if (!Style_Switch(client))");
		expect(fn("titan-items/style.sp", "Style_KeyText")).toContain(
			'"Style: %s", words[isOn ? 0 : 1]'
		);
	});

	test("a painted item opens, a refused paint returns to the list", () => {
		const paint = read("titan-items/paint.sp");
		expect(paint).toContain("Inspect_Open(client, targetId);");
		expect(paint).toContain("else if (waiting)\n\t\t{\n\t\t\tPaint_Menu(");
	});

	test("a sale is told in chat, not in a panel the list replaces", () => {
		const sold = part(
			read("titan-items/actions_results.sp"),
			"Item Sold (+%s).",
			"Backpack_ProcessPrevious(client);"
		);
		expect(sold).toContain("PrintToChat(");
		expect(sold).not.toContain("Actions_Flash(");
	});

	test("a sale or delete changes the row of the item in the answer (#5005)", () => {
		const file = "titan-items/actions_results.sp";
		const gone = fn(file, "Actions_ItemGone");
		expect(gone).toContain('Actions_ResultString(result, "inventoryId",');
		expect(gone).toContain("InvCache_Edit(client, Edit_Consume, inventoryId);");
		const success = fn(file, "Actions_OnSuccess");
		const calls = success.split("Actions_ItemGone(client, result);");
		expect(calls).toHaveLength(3); // delete and sell
		expect(success).not.toContain("g_Selected[client]");
	});

	test("Sell is hidden or says why the shop does not take the item", () => {
		expect(fn(PANEL, "Inspect_Panel")).toContain(
			"if (Inspect_NoSale(g_Selected[client]))"
		);
		const sell = fn("titan-items/sell.sp", "Sell_Panel");
		expect(sell).toContain("The shop does not buy this");
		expect(sell).toContain("Unfavourite it first to sell it");
	});

	test("the presets are one menu, not a key that walks through them", () => {
		expect(read("titan-items/loadout_views.sp")).not.toContain(
			"Loadout_NextPreset"
		);
		expect(read("titan-items/loadout.sp")).toContain("Presets_Menu(client);");
		expect(fn(ASKS, "Presets_MenuHandler")).toContain(
			"Actions_SetPreset(client, StringToInt(info))"
		);
	});

	test("!preview of an item you own opens it", () => {
		expect(
			part(
				read("titan-items/preview.sp"),
				'InvCache_FindRow(client, "itemRef", ref)',
				"return Plugin_Handled;"
			)
		).toContain("Inspect_Open(client, id);");
	});

	test("search takes the next chat line", () => {
		expect(read("titan-items/backpack.sp")).toContain("Search_Ask(client);");
		expect(fn(ASKS, "Search_Ask")).toContain("TitanChat_CaptureInput(");
		expect(fn(ASKS, "Search_OnTyped")).toContain(
			"Backpack_Open(client, View_Search, line, 1, true);"
		);
	});

	test("the type and rarity lists keep their page", () => {
		const backpack = read("titan-items/backpack.sp");
		expect(backpack).not.toContain("typePosition = 0;");
		expect(backpack).not.toContain("rarityPosition = 0;");
	});

	test("!titles stays open after a pick", () => {
		expect(read("titan-items/loadout.sp")).toContain(
			"g_Menu[client].titleList = true;"
		);
		expect(fn("titan-items/backpack.sp", "Backpack_ProcessPrevious")).toContain(
			"g_Menu[client].fromLoadout && !g_Menu[client].titleList"
		);
	});

	test("Delete asks first, and only the item it named is deleted", () => {
		expect(read(PANEL)).toContain("Delete_Ask(client);");
		expect(read(PANEL)).not.toContain("Actions_Delete(");
		const answer = fn(ASKS, "Delete_MenuHandler");
		const check = "!StrEqual(inventoryId, g_Selected[client].inventoryId)";
		expect(answer.indexOf(check)).toBeGreaterThan(-1);
		expect(answer.indexOf("Actions_Delete(client);")).toBeGreaterThan(
			answer.indexOf(check)
		);
	});
});

describe("titan-cosmetics", () => {
	test("a picked respawn effect shows at once", () => {
		expect(read("titan-cosmetics/respawn.sp")).toContain(
			"Respawn_Create(client, !Respawn_UntilDeath(client));\n\t}\n}"
		);
	});

	test("lists open on the page of what you wear", () => {
		expect(read("titan-cosmetics/skin_menu.sp")).toContain(
			"void Skin_List(int client, int group, int position = -1)"
		);
		expect(read("titan-cosmetics/respawn.sp")).toContain(
			"Respawn_Menu(client, Respawn_WornPage(client));"
		);
		expect(fn("titan-cosmetics/choices.sp", "Choices_Menu")).toContain(
			"position == -1 && value == current"
		);
	});

	test("a taunt that does not start says so", () => {
		expect(fn("titan-cosmetics/taunt.sp", "Taunt_Try")).toContain(
			"That taunt can't start right now."
		);
		expect(fn("titan-cosmetics/taunt.sp", "Menu_Taunts")).toContain(
			"Taunt_Try(client, StringToInt(info));"
		);
	});
});

describe("titan-tf2loadout", () => {
	const menu = read("titan-tf2loadout/menu.sp");

	test("the list comes back after a pick, over no other menu", () => {
		expect(menu).toContain("Menu_Request(client, true);");
		expect(menu).toContain(
			"s_bMenuAgain[client] && GetClientMenu(client) != MenuSource_None"
		);
	});

	test("a full list says that the rest is on titan.tf (#4288)", () => {
		expect(menu).toContain(`#define TF2L_MENU_MAX ${TF2_LOADOUT_LIST_MAX}\n`);
		expect(menu).toContain(
			`Shows ${TF2_LOADOUT_LIST_MAX} at most, all on titan.tf`
		);
	});

	test("a row opens the builder", () => {
		expect(menu).toContain('#define TF2L_MENU_PAGE "/loadout"');
		expect(menu).toContain('Titan_ShowSite(client, "TF2 Loadouts", url);');
	});
});

describe("titan-plus", () => {
	test("!plus opens again after a colour, and asks again after a typo", () => {
		const answer = fn(PLUS, "PlusMenu_OnColor");
		expect(answer).toContain("PlusMenu_AskColor(client, color);");
		expect(answer).toContain("PlusMenu_Return(client);");
		expect(fn("titan-plus/tag.sp", "Tag_OnCaptured")).toContain(
			"PlusMenu_Return(client);"
		);
	});

	test("the trail type and HUD status menus stay open", () => {
		expect(fn("titan-plus/trail.sp", "Menu_CustomTrail")).toContain(
			"Trail_Menu(client);"
		);
		expect(fn("titan-plus/hudcolor.sp", "Menu_TargetHudStatus")).toContain(
			"HudStatus_Menu(client, def, menu.Selection);"
		);
	});

	test("the trail gun row shows its state and flips it", () => {
		expect(read(PLUS)).toContain('TrailGun_IsOn(client) ? "on" : "off"');
		expect(fn(PLUS, "Menu_Plus")).toContain("Command_PropGun(client, 0);");
	});

	test("rainbow chat has a menu", () => {
		expect(fn(PLUS, "Menu_Plus")).toContain("Rainbow_Menu(client);");
		expect(fn("titan-plus/rainbow.sp", "Menu_Rainbow")).toContain(
			"Rainbow_Set(client, part, !g_Plus[client].rainbow[part]);"
		);
	});

	test("!lt has a Back to !plus for members only", () => {
		expect(fn("titan-plus/lost_menu.sp", "Lost_Menu")).toContain(
			"menu.ExitBackButton = plus;"
		);
	});

	test("the row for the player you look at says to look first", () => {
		expect(read("titan-plus/lost_menu.sp")).toContain(
			"Look at a player first, then pick this row."
		);
	});

	test("replacing or deleting a !lt preset asks first", () => {
		const file = "titan-plus/lost_presets.sp";
		const preset = fn(file, "Menu_LostPreset");
		expect(preset).toContain("Lost_PresetQuestion(client, info);");
		expect(preset).not.toContain("Lost_SavePreset(");
		const question = fn(file, "Lost_PresetQuestion");
		expect(question).toContain("Yes, delete it");
		expect(question).toContain("Yes, replace it");
	});
});

test("each plugin logs the sweep when it loads", () => {
	for (const [plugin, file] of [
		["titan-items", "titan-items.sp"],
		["titan-cosmetics", "titan-cosmetics/taunt.sp"],
		["titan-tf2loadout", "titan-tf2loadout.sp"],
		["titan-plus", "titan-plus.sp"],
	] as const) {
		expect(read(file)).toContain(`LogMessage("${plugin}: menu sweep, `);
	}
});
