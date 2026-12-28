// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the finding it pins
// Small faults that a player meets in chat: who may ask for a hint, a vote that
// nobody answers, shots that count again on a new map, a "saved" for nothing, "1
// seconds", party items without XP and a line that ignores Tips. Source pins: there
// is no SourcePawn VM in CI.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dir, "../../game/tf/addons/sourcemod/scripting");
const read = (path: string) =>
	readFileSync(join(DIR, path), "utf8").replaceAll("\r\n", "\n");

test("only a player on the team moves the hint on (#4306)", () => {
	const ask = read("titan-mvm/guide-ask.sp");
	const command =
		/Action Command_GuideHint\([^)]*\)\n\{[\s\S]*?^\}/mu.exec(ask)?.[0] ?? "";
	const check = command.search(/if \(!Guide_Plays\(client\)\)/u);
	expect(check).toBeGreaterThan(-1);
	expect(check).toBeLessThan(command.search(/s_fGuideAskOwn\[client\]/u));
});

test("a Fast mode vote that nobody answers says so (#4308)", () => {
	const fast = read("titan-mvm/fast.sp");
	expect(fast).toMatch(
		/new Menu\(Fast_OnMenu, MenuAction_VoteCancel \| MenuAction_VoteEnd/u
	);
	// The panel of NativeVotes, then the menu.
	expect(fast).toMatch(
		/action == MenuAction_VoteCancel\)\s*\{[^}]*Fast_Result\(false\);/u
	);
	expect(fast).toMatch(
		/VoteCancel \|\| action == MenuAction_VoteEnd\)\s*\{\s*Fast_Result\(action == MenuAction_VoteEnd && /u
	);
});

test("a shot on a new map wears the weapon from the first one (#4307)", () => {
	expect(read("titan-robotweapons/wear.sp")).toMatch(
		/if \(now < s_fLastUse\[client\] \|\| now - s_fLastUse\[client\] >= ROBOTHOLD_USE_GAP\)/u
	);
});

test('"Your settings have been saved." needs a change (#4457)', () => {
	const settings = read("titan-players/settings.sp");
	const prefix = settings.indexOf('StrEqual(key, "chatPrefix")');
	const changed = settings.indexOf("g_bChanged[client] = true;", prefix);
	expect(prefix).toBeGreaterThan(-1);
	expect(settings.slice(prefix, changed)).toContain("return;");
	expect(read("titan-players/settings_search.sp")).toMatch(
		/void Settings_OnDisconnect\(int client\)\n\{[^}]*g_bChanged\[client\] = false;/u
	);
});

test('one second is not "1 seconds" (#4470)', () => {
	const fun = read("titan-server/fun.sp");
	const words = /seconds == 1\.0 \? "second" : "seconds"/gu;
	expect(fun.match(words)).toHaveLength(3);
	expect(fun).not.toContain("%.0f seconds!");
	const server = "../../../../server/plugins";
	expect(read(`${server}/titan-mapfetch.sp`)).toContain(
		'wait == 1 ? "second" : "seconds"'
	);
	expect(read(`${server}/votemute.sp`)).toContain(
		'delay == 1 ? "second" : "seconds"'
	);
});

test("an XP item is not spent where play pays nothing (#4500)", () => {
	for (const [file, check] of [
		["balloon", "Balloon"],
		["trivia", "Trivia"],
		["medal", "Medal"],
		["duckrain", "DuckRain"],
	]) {
		expect(read(`titan-consumables/${file}.sp`)).toMatch(
			new RegExp(
				`bool ${check}_CheckUsable\\(int client\\)\\n\\{\\n\\tif \\(Cons_RefusePayless\\(client, `,
				"u"
			)
		);
	}
	expect(read("titan-consumables/pinata.sp")).toContain(
		"bool spilled = !TitanNoPay_Is() && "
	);
	const conga = read("titan-consumables/conga.sp");
	expect(conga.match(/TitanNoPay_Is\(\) \? "" : " and XP"/gu)).toHaveLength(2);
	expect(conga).not.toMatch(/Titan_PrintPlainAll\("[^"]*and XP/u);
	expect(read("titan-chat/tips_data.sp")).toMatch(
		/\{\{not:IDLE\}\}[^"\n]*\{\{cmd:sm_conga\}\}/u
	);
});

test("the line about the busiest other server follows Tips (#4501)", () => {
	const advert = read("titan-hop/advert.sp");
	expect(advert).toContain("!Advert_WantsTips(client)");
	expect(advert).toContain('TitanAPI_GetSetting(client, "tips", on)');
	expect(advert).not.toContain("Titan_PrintPlainAll");
});
