// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the finding it pins
// The 18+ gate never tells a player who confirmed to confirm again (#1447):
// titan-api keeps the live answer and never drops a request for a newer one,
// and a refusal says its real reason. Source pins: there is no SourcePawn VM
// in CI. The lines themselves run in game/tests/titan-livetest.sp (arcade).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dir, "../../game/tf/addons/sourcemod/scripting");
const read = (path: string) =>
	readFileSync(join(DIR, path), "utf8").replaceAll("\r\n", "\n");
const snapshot = read("titan-api/snapshot.sp");
const cache = read("titan-api/snapshot_cache.sp");
const natives = read("titan-api/natives.sp");
const gate = read("include/titan/arcade.inc");
const question = read("include/titan/arcade_question.inc");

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

describe("titan-api holds the live answer", () => {
	test("a 304 without the complete live sections fetches everything instead", () => {
		expect(snapshot).toMatch(
			/if \(status == 304\)\s*\{\s*if \(!s_bWhole\[client\] \|\| g_Sections\[client\] == null\)\s*\{[^}]*Players_FetchSnapshot\(client, ""\);\s*return;\s*\}\s*LoadState_OnLive\(client\);/u
		);
	});

	test("what was asked for during a request is fetched after it, also after a 304", () => {
		expect(snapshot).toMatch(
			/Players_FireSnapshotReady\(client\);\s*Players_FetchQueued\(client\);\s*return;/u
		);
		expect(snapshot).toMatch(
			/g_iSnapshotRetries\[client\] = 0;\s*Players_FetchQueued\(client\);/u
		);
		expect(fn(natives, "Native_RefreshPlayer")).toMatch(
			/if \(g_bSnapshotInFlight\[client\]\)\s*\{[^}]*Players_RefetchAfterInFlight\(client, sections\[0\] == '\\0' \? "\*" : sections\);\s*return 0;\s*\}\s*Players_FetchSnapshot\(client, sections\);/u
		);
	});

	test("a full list of waiting sections becomes a full refresh, never half a name", () => {
		expect(fn(snapshot, "Players_RefetchAfterInFlight")).toMatch(
			/> sizeof\(g_sHotWhileFetching\[\]\)\)\s*\{\s*strcopy\(g_sHotWhileFetching\[client\], sizeof\(g_sHotWhileFetching\[\]\), "\*"\);/u
		);
	});

	test("an error stub never replaces live values", () => {
		expect(
			fn(cache, "Players_KeepSections").split("Players_KeepsHeld(").length - 1
		).toBe(2);
		expect(fn(cache, "Players_KeepsHeld")).toContain('!held.HasKey("error")');
	});
});

describe("a refusal says its real reason", () => {
	test("only a live section that says so asks to confirm", () => {
		expect(fn(gate, "TitanArcade_WhySection")).toMatch(
			/if \(section\.GetBool\("adult"\)\)\s*\{\s*return TitanArcadeWhy_Loading;\s*\}/u
		);
		const why = fn(gate, "TitanArcade_Why").replace(
			/#if defined TITAN_LIVETEST[\s\S]*?#endif/u,
			""
		);
		expect(why).not.toContain("TitanArcadeWhy_Confirm");
		expect(why).toContain("TitanApi_Degraded");
		expect(why).toContain("TitanAPI_IsPlayerFromCache(client)");
	});

	test("each refusal prints and logs one line; a pass is logged once per connection", () => {
		const refuse = fn(gate, "TitanArcade_Refuse");
		expect(refuse.split("Titan_PrintToChat(").length - 1).toBe(1);
		expect(refuse.split("LogMessage(").length - 1).toBe(1);
		expect(fn(gate, "TitanArcade_LogPass")).toMatch(
			/if \(g_iTitanArcadePassLogged\[client\] != user\)/u
		);
	});
});

describe("the in-game 18+ question", () => {
	test("only a live section with no stored answer opens it", () => {
		expect(fn(gate, "TitanArcade_WhySection")).toMatch(
			/return StrEqual\(answer, "none"\) \? TitanArcadeWhy_Ask : TitanArcadeWhy_Minor;/u
		);
		expect(gate.split("TitanArcade_Ask(").length - 1).toBe(1);
		expect(fn(gate, "TitanArcade_Refuse")).toMatch(
			/if \(why == TitanArcadeWhy_Ask\)\s*\{\s*TitanArcade_Ask\(client, command, source\);\s*return;/u
		);
	});

	test("the answer is sent for the player who pressed the key, under 18 after a second question", () => {
		expect(fn(question, "TitanArcade_SendAnswer")).toMatch(
			/TitanAPI_EmitWithCallback\(client, TITAN_EV_CASINO_AGE_ANSWER,/u
		);
		expect(fn(question, "TitanArcade_QuestionHandler")).not.toContain(
			"TitanArcade_SendAnswer(client, false)"
		);
		expect(fn(question, "TitanArcade_MinorHandler")).toContain(
			"TitanArcade_SendAnswer(client, false)"
		);
	});

	test("after a saved 18 or older the typed command runs once the section allows it", () => {
		expect(fn(question, "TitanArcade_OnAnswer")).toMatch(
			/TitanAPI_RefreshPlayer\(client, "arcade"\);[\s\S]*TitanArcade_HoldLine\(client, g_sTitanArcadeAskLine\[client\]/u
		);
		expect(fn(gate, "TitanArcade_HeldTick")).toMatch(
			/TitanArcade_State\(client\) == TitanArcade_Allowed\)[\s\S]*LogMessage\([\s\S]*FakeClientCommand\(client, "%s", line\);/u
		);
	});
});
