// MvM Chaos mode (titantf/titan#693): the !chaos vote (30 s, not voting is a
// no, more than 60% yes), where it may run, the effect round every minute of
// wave time and the hooks in titan-mvm.sp. Source pins; the pure rules
// (vote share, pools, boosts, pulses) are in
// tests/test-titan-mvm-chaos.sp. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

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
const main = read("titan-mvm.sp");
const pure = read("titan-mvm/chaos-pure.sp");
const chaos = read("titan-mvm/chaos.sp");
const effects = read("titan-mvm/chaos-effects.sp");
const mission = read("titan-mvm/chaos-mission.sp");
const sm = read("tests/test-titan-mvm-chaos.sp");
const EM_DASH = "\u2014";

/** The body of the function whose head is `head`, up to its closing brace. */
function body(source: string, head: string) {
	const start = source.indexOf(head);
	expect(start).toBeGreaterThanOrEqual(0);
	return source.slice(start, source.indexOf("\n}\n", start));
}

describe("MvM Chaos mode (#693)", () => {
	test("the effect vote opens by itself, so weapon keys do not vote (#4955)", () => {
		const vote = body(chaos, "static bool Chaos_ShowPick()");
		const keys = vote.indexOf("Titan_MenuOffWeapons(vote);");
		expect(keys).toBeGreaterThan(-1);
		expect(vote.indexOf('vote.AddItem("effect", text);')).toBeGreaterThan(keys);
		expect(vote.indexOf("vote.ExitButton = false;")).toBeGreaterThan(keys);
		expect(body(chaos, "public int Chaos_OnPick(")).toContain(
			"Chaos_Take(param1 - TITAN_MENU_OFF_KEYS, true);"
		);
	});

	test("the Chaos files are included in order and hooked into the plugin", () => {
		const files = [
			"chaos-pure.sp",
			"chaos.sp",
			"chaos-effects.sp",
			"chaos-mission.sp",
		];
		let last = main.indexOf('#include "titan-mvm/vote.sp"');
		expect(last).toBeGreaterThan(0);
		for (const file of files) {
			const at = main.indexOf(`#include "titan-mvm/${file}"`);
			expect({ file, after: at > last }).toEqual({ file, after: true });
			last = at;
		}
		expect(body(main, "public void OnPluginStart()")).toContain(
			"Chaos_Init();"
		);
		expect(body(main, "public void OnMapStart()")).toContain(
			"Chaos_OnMapStart();"
		);
		expect(body(main, "public void OnMapEnd()")).toContain("Chaos_OnMapEnd();");
		expect(body(main, "public void OnClientDisconnect(int client)")).toContain(
			"Chaos_OnDisconnect(client);"
		);
	});

	test("the pure rules have no game state and are in the SourceMod test", () => {
		expect(sm).toContain('#include "../titan-mvm/chaos-pure.sp"');
		for (const word of ["ConVar", "GetEntProp", "GetClient", "TF2_"]) {
			expect({ word, used: pure.includes(word) }).toEqual({
				word,
				used: false,
			});
		}
		for (const source of [pure, chaos, effects, mission, sm]) {
			expect(source.includes(EM_DASH)).toBe(false);
		}
	});

	test("every MvM game, whatever the map or mission is called (#1645)", () => {
		// The game mode decides: community missions run on koth_, pl_ and cp_ maps too.
		expect(body(mission, "bool Chaos_Here()")).toContain(
			"return g_cvChaos.BoolValue && Mvm_Playing();"
		);
		for (const source of [pure, chaos, mission]) {
			expect(source).not.toContain("mvm_ma_");
			expect(source).not.toContain("Nightmare");
		}
		// Looked at again whenever the popfile changes (a mission switch, #1291).
		const reads = body(mission, "static bool Chaos_ReadMission()");
		expect(reads).toContain("Mvm_Popfile(popfile, sizeof(popfile));");
		expect(reads).toContain("Catalog_Find(popfile, entry)");
		expect(body(mission, "void Chaos_LogCheck(")).toContain(
			'"Chaos mode %s: %s (%s) [%s on %s, %s]", ok ? "allowed" : "refused"'
		);
		expect(body(chaos, "public Action Timer_Chaos(")).toContain(
			'Chaos_LogCheck("new mission");'
		);
		// !chaos refuses elsewhere, but always lets a running Chaos be voted off.
		expect(body(chaos, "public Action Command_Chaos(")).toContain(
			"if (!g_bChaosOn && !Chaos_Here())"
		);
		expect(body(chaos, "public Action Timer_Chaos(")).toContain(
			"if (!Chaos_Here())"
		);
	});

	test("!chaos is a 30 s yes/no vote; silence is a no; more than 60% passes", () => {
		expect(chaos).toContain('RegConsoleCmd("sm_chaos", Command_Chaos,');
		expect(chaos).toContain("#define CHAOS_VOTE_TIME 30");
		expect(chaos).toContain(
			'CreateConVar("titan_mvm_chaos_vote_percent", "0.6",'
		);
		expect(body(pure, "stock bool Chaos_VotePasses(")).toContain(
			"float(yes) / float(voters) > needed"
		);
		// The share is of the defenders who are not AFK, counted again at the end (#1408).
		expect(body(chaos, "static void Chaos_CountVoters(")).toContain(
			"g_iChaosVoters = active > cast ? active : cast;"
		);
		expect(body(chaos, "static void Chaos_StartVote(")).toContain(
			"g_iChaosVoters = count;"
		);
		expect(body(chaos, "static void Chaos_VoteResult(")).toContain(
			"Chaos_VotePasses(yes, g_iChaosVoters, needed)"
		);
		// The same command votes Chaos off while it is on.
		expect(body(chaos, "static void Chaos_StartVote(")).toContain(
			"g_bChaosVoteTurnsOn = !g_bChaosOn;"
		);
	});

	test("turned on in a wave it takes the run off the boards at once", () => {
		const on = body(chaos, "static void Chaos_TurnOn()");
		const check = on.indexOf(
			"if (g_bWaveActive)\n\t{\n\t\tTimes_CheckSettings();"
		);
		expect(check).toBeGreaterThan(on.indexOf("g_bChaosOn = true;"));
		expect(
			body(read("titan-mvm/times-cheats.sp"), "\nvoid Times_CheckSettings()")
		).toContain("g_bChaosOn");
	});

	test("players are told about !chaos once a map", () => {
		const spawn = body(chaos, "public void Event_ChaosSpawn(");
		expect(spawn).toContain("g_bChaosTold[client] = true;");
		expect(spawn).toContain("type !chaos");
		expect(body(chaos, "void Chaos_OnMapStart()")).toContain(
			"g_bChaosTold[client] = false;"
		);
	});

	test("a round every cycle of wave time: robots roll 1, defenders vote on 3", () => {
		const tick = body(chaos, "public Action Timer_Chaos(");
		expect(tick).toContain("if (Mission_BetweenWaves())");
		expect(tick).toContain(
			"Chaos_CycleDue(g_iChaosSeconds, g_cvChaosCycle.IntValue)"
		);
		expect(chaos).toContain('CreateConVar("titan_mvm_chaos_cycle", "60",');
		expect(pure).toContain("#define CHAOS_PICKS 3");
		const round = body(chaos, "static void Chaos_Round()");
		expect(round).toContain("g_iChaosBots |= 1 << effect;");
		expect(round).toContain("g_iChaosOverclock++;");
		expect(round).toContain("g_iChaosSurge++;");
		expect(round).toContain("Chaos_ShowPick()");
	});

	test("the effects work through the damage hook and the wave tick", () => {
		expect(body(chaos, "public void Event_ChaosSpawn(")).toContain(
			"ChaosFx_Hook(client);"
		);
		const hook = body(effects, "public Action ChaosFx_OnTakeDamage(");
		expect(hook).toContain("if (!g_bChaosOn ");
		expect(hook).toContain("Chaos_BoostFactor(g_iChaosSurge)");
		expect(hook).toContain("Chaos_BoostFactor(g_iChaosOverclock)");
		expect(body(chaos, "static void Chaos_Reset()")).toContain(
			"Chaos_ClearEffects();"
		);
		expect(body(chaos, "static void Chaos_ClearEffects()")).toContain(
			"ChaosFx_Clear();"
		);
	});
});
