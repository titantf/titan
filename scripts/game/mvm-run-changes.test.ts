// A mode, modifier or perk that changes while an MvM run counts (titantf/titan#3255
// to #3260). Source pins. The pure rules are in tests/test-titan-mvm-perks.sp, and
// `game/tests/mvm-midwave.sh <out> modes` plays the runs. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TITAN_MVM = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting/titan-mvm"
);
const read = (file: string) =>
	readFileSync(join(TITAN_MVM, file), "utf8").replaceAll("\r\n", "\n");

/** The body of the function whose head starts with `head`, up to its closing brace. */
function body(file: string, head: string) {
	const source = read(file);
	const start = source.indexOf(`\n${head}`);
	expect(start, `${head} in ${file}`).toBeGreaterThanOrEqual(0);
	return source.slice(start, source.indexOf("\n}\n", start));
}

describe("records and rating (#3255)", () => {
	test("Fast mode counts until its extra cash is gone, everywhere the same", () => {
		expect(body("fast.sp", "bool Fast_Counts()")).toContain("g_bFastGiven");
		expect(body("fast.sp", "public any Native_FastMission(")).toContain(
			"return Fast_Counts();"
		);
		expect(body("times-cheats.sp", "void Times_CheckSettings()")).toContain(
			"Fast_Counts()"
		);
		expect(read("rating-load.sp")).not.toContain("Fast_On()");
	});
});

describe("Chaos", () => {
	test("the same mission from the start ends the effects, a wave jump does not (#3256)", () => {
		expect(body("chaos.sp", "void Chaos_Init()")).toContain(
			"ChaosMission_Init();"
		);
		expect(body("chaos-mission.sp", "public void Event_ChaosReset(")).toContain(
			"if (g_bChaosOn && !CashCarry_Jumping())"
		);
		expect(body("chaos.sp", "public Action Timer_Chaos(")).toContain(
			"if (ChaosMission_NewRun("
		);
		expect(body("chaos-mission.sp", "bool ChaosMission_NewRun(")).toContain(
			"g_bChaosRestarted || !StrEqual(popfile, last, false)"
		);
	});

	test("the chat says that the Low Gravity modifier waits (#3774)", () => {
		expect(body("mods.sp", "static void Mods_SyncGravity()")).toContain(
			"Mods_Has(MODS_GRAVITY) && !g_bChaosOn"
		);
		expect(body("mods.sp", "void Mods_Announce(")).toContain(
			"if (mod == MODS_GRAVITY && g_bChaosOn)"
		);
	});

	test("Low Gravity leaves who is lower already (#3260)", () => {
		expect(
			body("chaos-effects.sp", "static void ChaosFx_TickDefender(")
		).toContain("gravity <= 0.0 || gravity > CHAOS_RED_GRAVITY_SCALE");
	});
});

describe("votes", () => {
	test("a Fast mode vote that ends in a wave changes nothing (#3257)", () => {
		const result = body("fast.sp", "static void Fast_Result(");
		const check = result.indexOf("if (!Mission_BetweenWaves())");
		expect(check).toBeGreaterThan(0);
		expect(check).toBeLessThan(result.indexOf("g_cvFast.SetBool("));
	});

	test("who does not vote on a mode says no (#3773)", () => {
		const places: [file: string, head: string][] = [
			["fast.sp", "static bool Fast_VotePassed("],
			["mods-menu.sp", "static bool Mods_VotePassed("],
			["chaos.sp", "static void Chaos_CountVoters("],
		];
		for (const [file, head] of places) {
			expect(body(file, head)).toContain("Vote_Active(afk, true)");
		}
	});

	test("only defenders vote on a mode, and AFK ones do not count (#3259)", () => {
		expect(body("vote.sp", "bool Vote_IsDefender(")).toContain(
			"Mvm_HumanTeam()"
		);
		const places: [file: string, head: string][] = [
			["chaos.sp", "public Action Command_Chaos("],
			["chaos.sp", "static int Chaos_Voters("],
			["fast.sp", "public Action Command_FastMode("],
			["mods-menu.sp", "static void Mods_Refusal("],
			["mods-menu.sp", "static bool Mods_StartVote("],
		];
		for (const [file, head] of places) {
			expect(body(file, head)).toContain("Vote_IsDefender(");
		}
		for (const file of ["chaos.sp", "fast.sp", "mods-menu.sp"]) {
			expect(read(file)).toContain("Vote_Active(afk, true)");
			expect(read(file)).not.toContain("Vote_Active(afk)");
		}
	});
});

describe("a mission that ends or changes during a vote (#3588)", () => {
	const before = (source: string, first: string, then: string) => {
		const at = source.indexOf(first);
		expect(at, first).toBeGreaterThan(0);
		expect(at, `${first} before ${then}`).toBeLessThan(source.indexOf(then));
	};

	test("a passed mission vote says what a won mission means for it", () => {
		expect(body("vote.sp", "public void Vote_OnMissionWon(")).toContain(
			"if (g_bVotePending)\n\t{\n\t\tVote_SayWon();"
		);
		before(
			body("vote.sp", "static void Vote_Result("),
			"if (g_bVoteWon)",
			"the mission switches when it ends"
		);
	});

	test("a modifier vote counts for its own mission only", () => {
		expect(body("mods-menu.sp", "static bool Mods_StartVote(")).toContain(
			"Mvm_Popfile(g_sModsVoteFor"
		);
		before(
			body("mods-menu.sp", "static void Mods_VoteResult("),
			"if (!Mods_VoteHolds())",
			"Mods_Set("
		);
	});

	test("a wave vote jumps in its own mission only", () => {
		const plugin = readFileSync(
			join(TITAN_MVM, "../../../../../server/plugins/mvm_jumptowave.sp"),
			"utf8"
		);
		before(
			plugin,
			"!StrEqual(sMission, g_sJumpMission, false)",
			"MvM_JumpToWave(g_iJumpWave);"
		);
	});
});

test("who watches a wave is away in it, and who comes back keeps their stats (#3585, #3587)", () => {
	expect(body("wave-afk.sp", "public Action Timer_WaveAfk(")).toContain(
		"s_WaveAway[client].Watch();"
	);
	expect(body("wave-afk.sp", "void WaveAfk_Forget(")).toContain(
		"WaveStats_Leaves(s_StatsLeft"
	);
	expect(body("wave-afk.sp", "static void WaveAfk_Back(")).toContain(
		"WaveStats_ComesBack(s_StatsLeft"
	);
});

test("a perk that does nothing in this run is not given or picked (#3258)", () => {
	const close = body("perks-menu.sp", "void PerksMenu_Close()");
	expect(close.match(/Perks_DefaultSlot\(/gu)).toHaveLength(2);
	expect(body("perks-menu.sp", "static void PerksMenu_Choose(")).toContain(
		"Perks_IsWasted("
	);
	for (const head of [
		"public int PerksMenu_OnPick(",
		"public Action Command_Perk(",
	]) {
		expect(body("perks-menu.sp", head)).toContain("PerksMenu_Choose(");
	}
});
