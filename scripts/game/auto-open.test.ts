// Chests and Pet Eggs that open by themselves (#2281), the game's side: no
// question about a chest that opens itself, and a row in the result menu that
// turns the setting on. Source pins: there is no SourcePawn VM in CI. The
// openings are tested in apps/server/src/services/bulk-jobs/auto.test.ts.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const RETURNS_FIRST = /^[^}]*return;/u;
const DRAWS_ON_SCREEN = /if \(onScreen\)\s*\{\s*LevelChest_Draw\(/u;
const CANCEL_LEAVES_SCREEN =
	/MenuAction_Cancel\)\s*\{\s*s_LevelChest\[client\]\.onScreen = false;/u;
const PRIVATE_LINE =
	/if \(!shown && !told\)\s*\{\s*Boosts_OnWelcome\(client, data\);/u;
const OPENS_A_CHEST = /TitanItems_Open|ChestOpen_/u;

const SCRIPTING = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting"
);
const read = (path: string) =>
	readFileSync(join(SCRIPTING, path), "utf8").replaceAll("\r\n", "\n");

/** From the first line with `start` to the closing brace in column 0. */
function fn(source: string, start: string): string {
	const from = source.indexOf(start);
	expect(from).toBeGreaterThan(-1);
	return source.slice(from, source.indexOf("\n}", from));
}

describe("chests that open by themselves", () => {
	const offer = read("titan-items/chestoffer.sp");
	const open = read("titan-items/chestopen.sp");
	const level = read("titan-economy/levelreward.sp");
	const chest = read("titan-economy/levelchest.sp");

	test("the game does not ask about them", () => {
		expect(fn(offer, "void ChestOffer_Show(")).toContain(
			"if (ChestOffer_OpensItself(client, name))"
		);
		const itself = fn(offer, "static bool ChestOffer_OpensItself(");
		expect(itself).toContain('"autoOpenChests"');
		expect(itself).toContain("!ChestOpen_IsFragment(name)");
	});

	test("the level-up panel has no button for it and waits for the result (#7029)", () => {
		const reward = fn(level, "void LevelUp_OnReward(");
		// Also without a panel: the log names the chest and its item.
		const waits = reward.indexOf("LevelChest_Await(client,");
		expect(waits).toBeGreaterThan(-1);
		expect(reward.indexOf("g_iLevelUpMode[client]")).toBeGreaterThan(waits);
		const panel = reward.indexOf("LevelChest_Panel(client, title, body);");
		expect(panel).toBeGreaterThan(-1);
		expect(reward.slice(panel)).toMatch(RETURNS_FIRST);
		expect(reward.indexOf("bool offer =")).toBeGreaterThan(panel);
		expect(fn(chest, "void LevelChest_Panel(")).toContain(
			'"Opening your chest..."'
		);
	});

	test("the result changes the panel only while it is on the screen, else it is a chat line", () => {
		const end = fn(chest, "static bool LevelChest_End(");
		expect(end).toMatch(DRAWS_ON_SCREEN);
		expect(end).toContain("return onScreen;");
		expect(fn(chest, "public int LevelChest_PanelHandler(")).toMatch(
			CANCEL_LEAVES_SCREEN
		);
		expect(fn(chest, "void LevelChest_OnOpened(")).toMatch(PRIVATE_LINE);
	});

	test("everyone reads the line of a chest opened by hand, once (#7055)", () => {
		const all = fn(chest, "static bool LevelChest_TellAll(");
		expect(all).toContain('opened.GetInt("count") > 0');
		expect(all).toContain('"hatched" : "unboxed"');
		expect(all).toContain('" and %d more"');
		// Not again for the player whose panel shows it.
		expect(all).toContain("i == client ? !shown : g_bItemNotify[i]");
		expect(all).toContain("Display_RarityColor(quality,");
		expect(all).toContain('LogMessage("[auto-open] %L has %s: %s (%s)%s');
		const phrases = readFileSync(
			join(SCRIPTING, "../translations/titan-store.phrases.txt"),
			"utf8"
		);
		expect(phrases).toContain('"{1} has unboxed: {2}"');
	});

	test("the plugin only shows what the server opened, and logs it", () => {
		expect(chest).not.toMatch(OPENS_A_CHEST);
		expect(fn(chest, "static bool LevelChest_Result(")).toContain(
			'LogMessage("[level-reward] %L level %d: %s gave %s (%s)%s"'
		);
		const economy = read("titan-economy.sp");
		for (const start of [
			"public void OnClientPutInServer(",
			"public void OnClientDisconnect(",
		]) {
			expect(fn(economy, start)).toContain("LevelChest_Reset(client);");
		}
	});

	test("the result menu offers to turn it on, only while it is off", () => {
		const menu = fn(open, "static void ChestOpen_ResultMenu(");
		expect(menu).toContain("on == 0");
		expect(menu).toContain('menu.AddItem("auto"');
		expect(fn(open, "public int ChestOpen_ResultHandler(")).toContain(
			'TitanAPI_SetSetting(client, "autoOpenChests", 1);'
		);
	});
});

test("a found egg says that it hatches by itself", () => {
	const found = fn(read("titan-players/eggs.sp"), "void Eggs_OnFound(");
	expect(found).toContain('Setting_Get(client, "autoHatchEggs", 0)');
	expect(found).toContain("It hatches by itself.");
});
