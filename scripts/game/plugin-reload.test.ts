// What a plugin reload in the middle of a game leaves behind (titantf/titan#3335, #3336, #3339),
// and a server crash (#3337).
// Source pins: a reload cannot be run without a game server. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dir, "../../game/tf/addons/sourcemod/scripting");
const read = (path: string) =>
	readFileSync(join(DIR, path), "utf8").replaceAll("\r\n", "\n");

/** The function whose first line contains `head`, to its closing brace. */
function code(source: string, head: string): string {
	const start = source.indexOf(head);
	if (start === -1) {
		throw new Error(`no function ${head}`);
	}
	return source.slice(start, source.indexOf("\n}\n", start));
}

describe("titan-mvm reloaded in the middle of a mission", () => {
	const main = read("titan-mvm.sp");

	test("Fast mode that is on after a late load ends with the map (#3335)", () => {
		expect(code(main, "public APLRes AskPluginLoad2(")).toContain(
			"g_bLate = late;"
		);
		const fast = read("titan-mvm/fast.sp");
		const init = code(fast, "void Fast_Init()");
		const late = init.slice(init.indexOf("if (g_bLate && g_cvFast.BoolValue)"));
		expect(late).toContain("g_bFastVoted = true;");
		expect(late).toContain("g_bFastGiven = true;");
		expect(code(fast, "void Fast_OnMapEnd()")).toContain("Fast_EndVoted();");
		const end = code(fast, "static void Fast_EndVoted()");
		expect(end).toContain("if (g_bFastVoted)");
		expect(end).toContain("g_cvFast.SetBool(false);");
	});

	test("the players are told that the run does not count (#3339)", () => {
		expect(code(main, "public void OnPluginStart()")).toContain(
			"Extras_TellReloaded();"
		);
		const tell = code(
			read("titan-mvm/extras.sp"),
			"void Extras_TellReloaded()"
		);
		expect(tell).toContain("if (!g_bLate ||");
		expect(tell).toContain("Titan_PrintToChatAll(");
	});
});

describe("titan-api started again after a crash (#3337)", () => {
	test("the time the server was down is not play time", () => {
		expect(
			code(read("titan-api/sessions.sp"), "void Players_EndSessionsWhere(")
		).toContain(
			"seconds.Push((ended > 0 ? ended : Clock_LastAlive()) - started);"
		);
		// The saved clock, kept before anything moves the clock on.
		const load = code(read("titan-api/util.sp"), "void Clock_Load()");
		expect(load).toContain("s_iClockAlive = g_iClockLast;");
		expect(load).not.toContain("TitanAPI_NowInternal()");
	});
});

describe("titan-missions reloaded with a team contract running (#3336)", () => {
	test("the contract is called off before its things are cleaned up", () => {
		const end = code(read("titan-missions.sp"), "public void OnPluginEnd()");
		const goal = end.indexOf("Run_Fail(");
		const side = end.indexOf("SideQuest_Finish(SQ_RESULT_OFF,");
		const cleanup = end.indexOf("SideQuest_OnPluginEnd();");
		expect(goal).toBeGreaterThan(-1);
		expect(side).toBeGreaterThan(goal);
		expect(cleanup).toBeGreaterThan(side);
	});
});
