// A helper of a team contract who drops out and comes back still counts
// (#3340, titan-missions/helpers.sp). Source pins, SourcePawn has no runner here.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (name: string) =>
	readFileSync(join(SCRIPTING, name), "utf8").replaceAll("\r\n", "\n");

/** The body of the function whose first line starts with `head`. */
function body(source: string, head: string): string {
	const start = source.indexOf(`\n${head}`);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}", start));
}

const plugin = read("titan-missions.sp");
const helpers = read("titan-missions/helpers.sp");

describe("a contract helper who comes back (#3340)", () => {
	test("the help is kept before a leaver's marks are cleared", () => {
		const leave = body(plugin, "public void OnClientDisconnect(");
		const keep = leave.indexOf("Helpers_Keep(client)");
		expect(keep).toBeGreaterThan(-1);
		expect(keep).toBeLessThan(leave.indexOf("SlenderGoal_Forget(client)"));
		expect(keep).toBeLessThan(
			leave.indexOf("SideQuest_OnClientDisconnect(client)")
		);
	});

	test("it is given back on return, by Steam account", () => {
		expect(body(plugin, "public void OnClientPostAdminCheck(")).toContain(
			"Helpers_Restore(client)"
		);
		expect(body(helpers, "static bool Helpers_Account(")).toContain(
			"GetSteamAccountID(client)"
		);
		const restore = body(helpers, "void Helpers_Restore(");
		expect(restore).toContain("g_bSqContributor[client] = true;");
		expect(restore).toContain("g_bHelped[client] = true;");
	});

	test("only for the run it was earned in", () => {
		const restore = body(helpers, "void Helpers_Restore(");
		const check = restore.indexOf("!StrEqual(run, helped)");
		expect(check).toBeGreaterThan(-1);
		expect(check).toBeLessThan(
			restore.indexOf("g_bSqContributor[client] = true;")
		);
		expect(body(plugin, "public void OnMapStart(")).toContain(
			"Helpers_OnMapStart()"
		);
	});
});
