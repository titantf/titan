// "Challenge now" on the game servers (titantf/titan#1894): only an empty
// server changes its map, and the mission asked for is the one that loads.
// Source pins. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	ANSWERS,
	loadCommand,
	readAnswer,
} from "../../apps/server/src/services/servers/challenge-now/rules";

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
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");
const server = read("titan-server/challenge.sp");
const mvm = read("titan-mvm/challenge.sp");

const ANSWER_CALL_RE = /Challenge_Answer\(id, "(\w+)"/g;

/** The body of the function whose head is `head`, up to its closing brace. */
function body(source: string, head: string) {
	const start = source.indexOf(head);
	expect(start).toBeGreaterThanOrEqual(0);
	return source.slice(start, source.indexOf("\n}\n", start));
}

describe("sm_challenge_load", () => {
	const load = body(server, "public Action Command_ChallengeLoad(");

	test("nothing changes before the time and the players were checked", () => {
		const order = [
			"MapPool_ValidName(map, false)",
			"GetTime() > StringToInt(until)",
			"Server_CountConnectedHumans() != 0",
			"IsMapValid(map)",
			"s_cvChallenge.SetString(wanted)",
			"ForceChangeLevel(map",
		].map((text) => load.indexOf(text));
		expect(order[0]).toBeGreaterThan(0);
		expect(order).toEqual([...order].sort((a, b) => a - b));
		// The only map change of the file.
		expect(server.split("ForceChangeLevel(")).toHaveLength(2);
	});

	test("the website knows every answer", () => {
		const said = [...load.matchAll(ANSWER_CALL_RE)].map((match) => match[1]);
		expect(said.sort()).toEqual([...ANSWERS].sort());
		expect(server).toContain('PrintToServer("[challenge] %s %s", id, word)');
		expect(readAnswer("[challenge] 0a1b2c busy\n")).toBe("busy");
		expect(readAnswer('Unknown command "sm_challenge_load"')).toBe("refused");
	});

	test("the command has the four parts the plugin reads", () => {
		const at = new Date(1_800_000_000_500);
		expect(loadCommand("0a1b", at, "mvm_decoy", "mvm_decoy_advanced")).toBe(
			"sm_challenge_load 0a1b 1800000000 mvm_decoy mvm_decoy_advanced"
		);
		expect(loadCommand("0a1b", at, "cp_dustbowl", null)).toEndWith(
			" cp_dustbowl -"
		);
		expect(server).toContain("#define CHALLENGE_PARTS 4");
	});
});

describe("the mission asked for", () => {
	test("is loaded instead of a random one, from the list of this server", () => {
		const random = body(
			read("titan-mvm/mission.sp"),
			"void Mission_LoadRandom()"
		);
		expect(random).toContain("int wanted = Challenge_MissionIn(list);");
		expect(random).toContain("wanted == -1 ? Pool_Pick(list) : wanted");
		const find = body(mvm, "int Challenge_MissionIn(");
		expect(find).toContain("StrEqual(map, parts[2], false)");
		expect(find).toContain("Mission_FindName(list, parts[3])");
	});

	test("loads while nobody is on, when the game clock stands still", () => {
		const wait = read("titan-mvm/mission-wait.sp");
		const later = body(wait, "Action Mission_LoadWaiting(");
		expect(later).toContain("GetGameTime() < RAFMOD_VOTE_WINDOW");
		expect(later).toContain("Mission_ShortName(g_sWaitingPopfile");
		expect(body(wait, "Action Mission_OnPopfileCommand(")).toContain(
			"StrEqual(popfile, g_sLetThrough)"
		);
		// The seconds in the log are real ones.
		expect(server).not.toContain("GetGameTime()");
	});

	test("never loads Attack on Teufort's mission of the same short name (#4649)", () => {
		const short = body(
			read("titan-mvm/mission-wait.sp"),
			"static bool Mission_ShortName("
		);
		const guard = short.indexOf("FileExists(path, true)");
		expect(guard).toBeGreaterThan(0);
		expect(guard).toBeLessThan(
			short.indexOf("strcopy(name, maxlen, popfile[len + 1]);")
		);
	});

	test("is reported again once it is loaded", () => {
		const loaded = body(server, "public Action Timer_ChallengeLoaded(");
		expect(loaded.indexOf("StrEqual(popfile, mission, false)")).toBeLessThan(
			loaded.indexOf("Status_SendMap();")
		);
		expect(body(read("titan-server.sp"), "public void OnMapStart()")).toContain(
			"Challenge_OnMapStart();"
		);
	});
});
