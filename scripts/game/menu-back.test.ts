// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the finding it pins
// Back in menus that one plugin opens for another (#4253): the row sends
// "from:<command>", the menu shows Back and returns with a command.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting"
);
const read = (file: string) => readFileSync(join(SCRIPTING, file), "utf8");

test("Trade Offers goes back to Trade without forgetting the store", () => {
	expect(read("titan-players/offers.sp")).toContain('"sm_to from:sm_offers"');
	const trade = read("titan-items/trade.sp");
	const back = trade.indexOf('StrEqual(name, "from:sm_offers")');
	expect(back).toBeGreaterThan(-1);
	expect(trade.indexOf("storeTrade = false")).toBeGreaterThan(back);
});

test("a menu of !pages goes back to the page of the list it was picked on", () => {
	const pages = read("titan-players/pages.sp");
	const open = pages.indexOf("PlayerMenus_Open(client, own, group)");
	const kept = pages.lastIndexOf("g_iPagesRow[client] = menu.Selection", open);
	expect(kept).toBeGreaterThan(-1);
	expect(read("titan-players/player_menus.sp")).toContain("Pages_Back(client)");
});

test("skins and respawn effects go back to !plus when it opened them", () => {
	const plus = read("titan-plus/menu.sp");
	expect(plus).toContain('"%s from:sm_plus"');
	expect(plus).toContain('StrEqual(arg, "back")');
	expect(read("titan-cosmetics/search.sp")).toContain('"from:sm_plus"');
	for (const file of ["respawn.sp", "skin_menu.sp"]) {
		const source = read(`titan-cosmetics/${file}`);
		expect(source).toContain("Search_MenuArgument(client, typed");
		expect(source).toContain("ExitBackButton = Search_FromPlus(client)");
		expect(source).toContain('"sm_plus back"');
	}
});

test("the shop page of a sound or taunt has no old list behind it (#4295)", () => {
	expect(read("titan-store/natives.sp")).toMatch(
		/g_sCategory\[client\]\[0\] = '\\0';[^\n]*\n\tInspect_Show\(client, id\);/u
	);
});

test("Back from a team buff opens the team buffs (#4295)", () => {
	const buffs = read("titan-mvm/buffs-menu.sp");
	expect(buffs).toMatch(
		/BuffsMenu_ShowPay\(client, item\);\s*s_bPayFromTeam\[client\] = true;/u
	);
	expect(buffs).toMatch(
		/if \(s_bPayFromTeam\[client\][^\n]*\s*\{\s*BuffsMenu_ShowList\(client, true\);/u
	);
});
