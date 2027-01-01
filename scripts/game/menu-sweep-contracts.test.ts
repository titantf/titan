// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the finding it pins
// The menu sweep of the contract, challenge, MvM and raid menus (#2029): a
// button does what it says, and what it changed shows in place. Source pins:
// there is no SourcePawn VM in CI.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dir, "../../game/tf/addons/sourcemod/scripting");
const read = (path: string) =>
	readFileSync(join(DIR, path), "utf8").replaceAll("\r\n", "\n");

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

describe("contracts", () => {
	const actions = read("titan-contracts/actions.sp");
	const turnin = read("titan-contracts/actions_turnin.sp");

	test("a taken or finished contract opens its own page", () => {
		expect(fn(actions, "Actions_ShowTaken")).toMatch(
			/MenuSource_None\)\s*\{\s*Actions_OpenHeld\(client, runId\);/u
		);
		// On key 7 of a panel: 1 to 6 are weapon keys.
		expect(fn(actions, "Actions_OnCompleted")).toContain(
			"Actions_ShowDone(client, runId, name);"
		);
		expect(fn(turnin, "Actions_DoneHandler")).toContain(
			"Actions_OpenHeld(client, s_sDoneRun[client]);"
		);
	});

	test("a refusal shows a page, not an empty screen", () => {
		expect(fn(actions, "Actions_OnAcceptResult")).toMatch(
			/TitanEvent_Rejected && !late\)\s*\{\s*Actions_RefusedPage\(/u
		);
	});

	test("turn in all leaves out a contract with an open bonus", () => {
		expect(fn(turnin, "Actions_IsReady")).toContain(
			"Contracts_BonusOpen(client, n) == 0"
		);
		expect(fn(turnin, "Actions_AddTurnInAll")).toContain("ready > 1");
	});

	test("turn in all waits for each answer, and stops at a failure", () => {
		const result = fn(turnin, "Actions_OnTurnInResult");
		expect(result).toContain("!late && Actions_TurnInNext(client)");
		expect(result.indexOf("s_bTurnInAll[client] = false;")).toBeLessThan(
			result.indexOf("Actions_Unavailable(client, status);")
		);
	});

	test("an entry fee still asks first", () => {
		const offers = read("titan-contracts/offers.sp");
		expect(fn(offers, "Offers_ConfirmHandler")).toContain(
			"Offers_Detail(client);"
		);
	});
});

describe("team contracts", () => {
	test("a menu the player has open stays (#4290)", () => {
		const hud = fn(read("titan-missions/hud.sp"), "Hud_ShowStartPanel");
		expect(hud).toContain("GetClientMenu(client) == MenuSource_None");
		const ask = read("titan-missions/sidequest-ask.sp");
		expect(fn(ask, "SideQuestAsk_OnSay")).toContain(
			"if (s_bSqAskPanel[client] || s_bSqAskMenu[client])"
		);
	});
});

describe("daily contracts", () => {
	const menu = read("titan-quests/menu.sp");
	const report = read("titan-quests/report.sp");

	test("a row stands for its contract, not for its place in the list (#4291)", () => {
		expect(fn(menu, "Menu_DrawQuests")).toContain(
			"menu.AddItem(g_Quest[index].id, text);"
		);
		for (const [source, handler] of [
			[menu, "Menu_QuestsHandler"],
			[read("titan-quests/search.sp"), "Search_Handler"],
		] as const) {
			expect(fn(source, handler)).toContain("Menu_OpenQuest(client, info);");
		}
	});

	test("one question replaces a contract", () => {
		expect(menu).not.toContain("Menu_ShowReplaceGamemode");
		expect(fn(menu, "Menu_ShowReplaceConfirm")).toContain("No, keep it");
		expect(fn(menu, "Menu_ReplaceConfirmHandler")).toContain(
			"Actions_Replace(client, slot, info[0] == 's');"
		);
	});

	test("the next chat line is the report, a command is not", () => {
		expect(fn(report, "Report_Begin")).toContain("TitanChat_CaptureInput(");
		const input = fn(report, "Report_OnInput");
		expect(input.indexOf("message[0] == '!'")).toBeLessThan(
			input.indexOf("Report_Send(client, message);")
		);
	});
});

describe("challenges", () => {
	const menus = read("titan-challenges/menus.sp");

	test("a list of one pack is skipped, forward and back", () => {
		expect(fn(menus, "Menus_Categories")).toContain("Packs_Skip(");
		expect(fn(menus, "Menus_Sets")).toContain("Packs_Skip(");
		expect(fn(menus, "Menus_SetsHandler")).toContain(
			"Menus_Categories(client, true);"
		);
		expect(fn(menus, "Menus_SetChallengesHandler")).toContain(
			"Menus_Sets(client, true);"
		);
	});

	test("the tracked list and the search name a goal's mission (#3760)", () => {
		expect(fn(menus, "Menus_List")).toContain(
			"line, sizeof(line), view == CHALLENGES_VIEW_PINNED);"
		);
		expect(fn(read("titan-challenges/search.sp"), "Search_Draw")).toContain(
			"Challenges_FormatLine(client, slot, line, sizeof(line), true);"
		);
	});

	test("a refused card action shows the card again", () => {
		const cards = read("titan-challenges/cards_actions.sp");
		for (const name of ["OnStarted", "OnStopped", "OnRated", "OnDeleted"]) {
			expect(fn(cards, `CardsAction_${name}`)).toContain(
				"CardsAction_ShowAgain(userid, status);"
			);
		}
	});
});

describe("MvM and raids", () => {
	test("a refused vote keeps its menu", () => {
		const menu = read("titan-mvm/menu.sp");
		expect(fn(menu, "Menu_OnMissionPick")).toContain(
			"Menu_ShowMissions(client, entry.tier, menu.Selection);"
		);
		expect(fn(read("titan-mvm/mods-menu.sp"), "Mods_OnPick")).toMatch(
			/if \(!Mods_Ask\([^\n]*\)\s*\{\s*Mods_ShowMenu\(client\);/u
		);
	});

	test("!times opens the records", () => {
		expect(fn(read("titan-mvm/times-menu.sp"), "Times_OnMenu")).toContain(
			"Records_OpenHere(client);"
		);
	});

	test("!times never rates a run of another mission (#6379)", () => {
		const menu = fn(read("titan-mvm/times-menu.sp"), "Times_Menu");
		const plain = menu.indexOf("if (shown && other)");
		expect(plain).toBeGreaterThan(-1);
		expect(menu.indexOf("Rating_WaveLine(")).toBeGreaterThan(plain);
		expect(menu).toContain("!(shown && other) && Rating_Times(");
	});

	test("two team sizes or difficulties switch in place", () => {
		const records = read("titan-mvm/records-menu.sp");
		const handler = fn(records, "Menu_RecordsMission");
		expect(handler).toContain("Records_OtherTeam(client)");
		expect(handler).toContain("Records_OtherGroup(client)");
	});

	test("the raid line waits until a player is in the game (#4046)", () => {
		const raids = read("titan-legends/raids.sp");
		expect(raids).toContain('HookEvent("player_spawn", Raids_OnPlayerSpawn);');
		expect(fn(raids, "Raids_Tell")).toContain("GetClientTeam(client) <= 0");
		expect(fn(raids, "Raids_Update")).not.toContain("is on this server");
	});

	test("a raid with nothing to join can not be picked", () => {
		expect(fn(read("titan-legends/raids.sp"), "Command_Raids")).toContain(
			"stay ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT"
		);
	});
});
