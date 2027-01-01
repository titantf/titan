// MvM robot scaling below 6 defenders (titantf/titan#1073, on top of #615): fewer plain robots
// per wave, fewer alive at once, the wave bar and the chat line. Source pins; the pure cases
// (which robot stays, the alive limit) are in tests/test-titan-mvm.sp. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LEGEND_ROBOT_HEALTH_MAX } from "../../packages/contracts/src/legends-hunt";
import { LEGEND_ROBOT_MAX } from "../../packages/game-contract/src/domains/presentation-gamemodes/legends";

const GAME = join(import.meta.dir, "..", "..", "game");
const SCRIPTING = join(GAME, "tf", "addons", "sourcemod", "scripting");
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");
const main = read("titan-mvm.sp");
const scale = read("titan-mvm/scale.sp");
const wave = read("titan-mvm/scale-wave.sp");
const support = read("titan-mvm/scale-support.sp");
const squad = read("titan-mvm/scale-squad.sp");
const pure = read("titan-mvm/scale-pure.sp");
const x1000 = read("titan-mvm/scale-x1000.sp");
const big = read("titan-mvm/scale-big.sp");
const result = read("titan-mvm/scale-result.sp");
const aot = read("titan-mvm/scale-aot.sp");
const difficulty = read("include/titan/difficulty.inc");
/** A factor that is 1.0 while g_bScaleX1000 is false. */
const X1000_OR_ONE = /return g_bScaleX1000 \? .+ : 1\.0;/u;
/** A CheckHealthCaps call right inside an if that starts with IsValidClient. */
const CAP_GUARDED =
	/if\(IsValidClient\(\w+\)[^\n]*\n\t\{\n\t\tCheckHealthCaps\(/gu;
const LEGENDS_MAX = /#define LEGENDS_ROBOT_MAX (\d+)/u;
const sm = read("tests/test-titan-mvm.sp");
const COUNT_CVAR =
	/CreateConVar\("titan_mvm_scale_count", "10", "[^"]+", _, true, 0\.0, true, 15\.0\)/u;
const ALIVE_CVAR =
	/CreateConVar\("titan_mvm_scale_alive", "10", "[^"]+", _, true, 0\.0, true, 10\.0\)/u;
const DEFENDERS_CVAR =
	/CreateConVar\("titan_mvm_scale_defenders", "0", "Tests: [^"]+", _, true, 0\.0, true, 10\.0\)/u;
const NEW_CVARS = /titan_mvm_scale_(?:count|alive|defenders)\b/u;

/** The body of the function whose head is `head`, up to its closing brace. */
function body(source: string, head: string) {
	const start = source.indexOf(head);
	expect(start).toBeGreaterThanOrEqual(0);
	return source.slice(start, source.indexOf("\n}\n", start));
}

/** Every file under `dir` (recursive). */
function files(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]
	);
}

describe("MvM scale-down below 6 defenders (#1073)", () => {
	test("scale-pure.sp, scale.sp and scale-wave.sp are included in order, the pure part also by the SourceMod test", () => {
		const pureAt = main.indexOf('#include "titan-mvm/scale-pure.sp"');
		expect(pureAt).toBeGreaterThan(0);
		expect(main.indexOf('#include "titan-mvm/scale.sp"')).toBeGreaterThan(
			pureAt
		);
		expect(main.indexOf('#include "titan-mvm/scale-wave.sp"')).toBeGreaterThan(
			main.indexOf('#include "titan-mvm/scale.sp"')
		);
		expect(sm).toContain('#include "../titan-mvm/scale-pure.sp"');
		expect(pure).not.toContain("ConVar");
		expect(pure).not.toContain("GetEntProp");
	});

	test("the convars default in code: 10% fewer robots and alive per missing defender", () => {
		expect(scale).toContain(
			'CreateConVar("titan_mvm_scale_count", "10", "Percent fewer plain robots per wave per defender below 6'
		);
		expect(scale).toMatch(COUNT_CVAR);
		expect(scale).toMatch(ALIVE_CVAR);
		expect(scale).toMatch(DEFENDERS_CVAR);
	});

	test("no map config sets the new convars (plugin-pull does not install configs)", () => {
		const configs = [join(GAME, "custom", "mvm"), join(GAME, "tf", "cfg")];
		for (const dir of configs) {
			for (const file of files(dir).filter((name) => name.endsWith(".cfg"))) {
				expect({
					file,
					set: NEW_CVARS.test(readFileSync(file, "utf8")),
				}).toEqual({
					file,
					set: false,
				});
			}
		}
	});

	test("only plain robots are cut: no giants, tanks, support or mission robots", () => {
		const canCut = body(pure, "bool Scale_CanCut(int flags)");
		for (const flag of [
			"MVM_CLASS_FLAG_SUPPORT",
			"MVM_CLASS_FLAG_MISSION",
			"MVM_CLASS_FLAG_MINIBOSS",
			"MVM_CLASS_FLAG_SUPPORT_LIMITED",
		]) {
			expect(canCut).toContain(flag);
		}
		expect(canCut).toContain("(flags & MVM_CLASS_FLAG_NORMAL) != 0");
		const spawn = body(wave, "public void Frame_ScaleSpawn(any userid)");
		expect(spawn).toContain(
			'GetEntProp(client, Prop_Send, "m_bIsMiniBoss") == 0'
		);
		expect(spawn).toContain(
			"Scale_Keeps(index, g_iScaleKindTotal[kind], g_iScaleKeep)"
		);
		expect(spawn).toContain("ForcePlayerSuicide(client);");
		// An icon a giant, support or mission entry shares is never cut.
		expect(body(wave, "static bool Scale_PlanWave(int defenders)")).toContain(
			"!Scale_CanCut(flags[other]) && StrEqual(icons[other], icons[slot])"
		);
	});

	test("a cut robot has no kill feed line and no ragdoll, and the wave bar shows the robots that stay", () => {
		expect(scale).toContain(
			'HookEvent("player_death", Event_ScaleDeath, EventHookMode_Pre);'
		);
		const death = body(wave, "public Action Event_ScaleDeath(");
		expect(death).toContain("event.BroadcastDisabled = true;");
		expect(death).toContain("TF_DEATHFLAG_DEADRINGER");
		expect(body(wave, "public void Frame_ScaleCutDead(any userid)")).toContain(
			"RemoveEntity(ragdoll);"
		);
		const bar = body(wave, "static void Scale_WriteBar()");
		expect(bar).toContain(
			"Scale_KindStay(g_iScaleKindTotal[kind], g_iScaleKindSpawned[kind], g_iScaleKindKept[kind], g_iScaleKeep) - g_iScaleKindKeptDead[kind]"
		);
		expect(bar).toContain('"m_nMannVsMachineWaveClassCounts"');
		expect(bar).toContain('"m_nMannVsMachineWaveEnemyCount"');
	});

	test("fewer alive at once, never under the mission's biggest group, put back at a map end and unload", () => {
		expect(body(scale, "int Scale_AliveFor(int defenders)")).toContain(
			"Scale_AliveCap(most, defenders, g_cvScaleAlive.FloatValue, Scale_PopLeast() + g_iScaleSupport)"
		);
		expect(body(scale, "int Scale_PopLeast()")).toContain(
			"g_iScalePopLeast = most + 1;"
		);
		expect(body(scale, "void Scale_Reset()")).toContain(
			"Scale_SetAlive(g_iScaleAliveBase);"
		);
		expect(body(main, "public void OnMapEnd()")).toContain("Scale_EndMap();");
		expect(body(main, "public void OnPluginEnd()")).toContain("Scale_Reset();");
		expect(body(main, "public void OnClientDisconnect(int client)")).toContain(
			"Scale_OnDisconnect(client);"
		);
	});

	test("a robot limit that a mission raised ends with its map, so the robots never fill every place (#5834)", () => {
		expect(body(scale, "void Scale_EndMap()")).toContain("Scale_Reset();");
		expect(body(scale, "void Scale_EndMap()")).toContain(
			"g_iScaleAliveBase = limit;\n\tScale_SetAlive(limit);"
		);
		// The next map's mission can set its own limit before OnMapStart runs.
		expect(body(main, "public void OnMapStart()")).not.toContain(
			"Scale_EndMap"
		);
	});

	test("the limit leaves room for the support robots of the wave, which come back when they die (#2084)", () => {
		expect(wave).toContain('#include "scale-support.sp"');
		expect(body(scale, "void Scale_Init()")).toContain("ScaleSupport_Init();");
		const look = body(support, "public void Frame_ScaleSupport(any unused)");
		expect(look).toContain("g_iScaleSupport = support;");
		expect(look).toContain(
			"Scale_SetAlive(Scale_AliveFor(g_iScaleDefenders));"
		);
		// Every wave starts again without them, and so does every map.
		expect(body(scale, "void Scale_Announce()")).toContain(
			"g_iScaleSupport = 0;\n\tScale_Update();"
		);
		expect(body(scale, "void Scale_Reset()")).toContain("g_iScaleSupport = 0;");
	});

	test("the leader of squad robots that ignore the bomb stays, and the wave bar counts it (#5451)", () => {
		expect(wave).toContain('#include "scale-squad.sp"');
		expect(body(wave, "public void Event_ScaleSpawn(")).toContain(
			"ScaleSquad_Spawned(GetClientOfUserId(userid));"
		);
		const spawn = body(wave, "public void Frame_ScaleSpawn(any userid)");
		// Asked before the cut: afterwards the squad has no leader.
		const asked = spawn.indexOf("cut && ScaleSquad_Leads(client)");
		expect(asked).toBeGreaterThan(0);
		expect(spawn.indexOf("if (cut && !leads)")).toBeGreaterThan(asked);
		expect(spawn.indexOf("ForcePlayerSuicide(client);")).toBeGreaterThan(asked);
		expect(spawn.slice(spawn.indexOf("if (leads)"))).toContain(
			"Scale_Recount();\n\t\t\t\tScale_WriteBar();"
		);
		const leads = body(squad, "bool ScaleSquad_Leads(int client)");
		expect(leads).toContain("s_iSquadTick[other] == s_iSquadTick[client]");
		expect(leads).toContain("mate.IsInASquad()");
		// The number the script answers in is put back.
		expect(leads).toContain(
			'SetEntProp(client, Prop_Data, "m_iHammerID", before);'
		);
		expect(squad).toContain("#define SQUAD_IGNORE_FLAG 131072");
	});

	test("the wave size follows defenders who join during the wave, only up", () => {
		expect(body(scale, "void Scale_Update()")).toContain(
			"Scale_WaveDefenders(defenders);"
		);
		const raise = body(wave, "void Scale_WaveDefenders(int defenders)");
		expect(raise).toContain("defenders <= g_iScaleWaveDefenders");
		expect(raise).toContain("keep <= g_iScaleKeep");
		expect(raise).toContain("g_iScaleKeep = keep;");
		expect(raise).toContain("Scale_Recount();");
		expect(raise).toContain("Scale_WriteBar();");
		expect(body(wave, "static void Scale_Recount()")).toContain(
			"g_iScaleEnemies = g_iScaleEnemiesAll - (g_iScalePlain - g_iScaleStay);"
		);
		// Frame_ScaleSpawn asks Scale_Keeps with the percent of the moment.
		expect(body(wave, "public void Frame_ScaleSpawn(any userid)")).toContain(
			"g_iScaleKindKept[kind]++;"
		);
	});

	test("the wave start says what changed and logs it for every defender count", () => {
		const start = body(wave, "void Scale_StartWave(bool retried)");
		// No wave bar even a frame later: no "0 of 0 robots" line.
		expect(start).toContain("defenders < SCALE_BASE && planned");
		expect(start).toContain(
			'"\\x07ADFF2FRobots at %d%% health and %d%% damage, %d of %d robots this wave, at most %d at once, for %d defender%s."'
		);
		expect(start).toContain(
			'LogMessage("MvM scale wave %d start: %d defenders, %d of %d robots'
		);
		expect(wave).toContain(
			'LogMessage("MvM scale wave %d end (%s): %d robots cut at spawn'
		);
	});
});

describe("robots, tanks and Legends with TF2x1000 (#1464, #1466)", () => {
	const DEFAULTS: [string, string][] = [
		["titan_mvm_scale_x1000_health", "20"],
		["titan_mvm_scale_x1000_cut", "14"],
		["titan_mvm_scale_x1000_extra", "5"],
		["titan_mvm_scale_x1000_damage", "1.75"],
		["titan_mvm_scale_extra_damage", "5"],
		["titan_mvm_scale_x1000_tank", "1.5"],
		["titan_mvm_scale_progress_x1000", "1"],
		["titan_mvm_scale_progress_x1000_cap", "1.3"],
		["titan_mvm_difficulty_normal", "1.0"],
		["titan_mvm_difficulty_intermediate", "1.15"],
		["titan_mvm_difficulty_advanced", "1.3"],
		["titan_mvm_difficulty_expert", "1.5"],
		["titan_mvm_difficulty_666", "2.0"],
	];

	test("scale-x1000.sp comes between scale.sp and scale-wave.sp and holds the convars", () => {
		const at = main.indexOf('#include "titan-mvm/scale-x1000.sp"');
		expect(at).toBeGreaterThan(main.indexOf('#include "titan-mvm/scale.sp"'));
		expect(at).toBeLessThan(main.indexOf('#include "titan-mvm/scale-wave.sp"'));
		expect(body(scale, "void Scale_Init()")).toContain("ScaleX1000_Init();");
		for (const [name, value] of DEFAULTS) {
			expect(x1000).toContain(`CreateConVar("${name}", "${value}", `);
		}
	});

	test("a small team's own cut counts with x1000 only, the other maps keep theirs", () => {
		expect(x1000).toContain(
			"return g_bScaleX1000 ? s_cvCut.FloatValue : normal;"
		);
		expect(body(scale, "float Scale_Health(int defenders)")).toContain(
			"Scale_Cut(defenders, ScaleX1000_Cut(g_cvScaleHealth.FloatValue))"
		);
	});

	test("a big team's health has its own step with x1000 only (#1855)", () => {
		expect(x1000).toContain(
			"return g_bScaleX1000 ? s_cvExtra.FloatValue : normal;"
		);
		expect(body(scale, "float Scale_Health(int defenders)")).toContain(
			"Scale_Extra(defenders, ScaleX1000_Extra(g_cvScaleExtra.FloatValue))"
		);
	});

	test("robots with very high mission health take a part of the factor, with x1000 only (#1855)", () => {
		expect(big).toContain(
			'CreateConVar("titan_mvm_scale_x1000_big", "10000", '
		);
		expect(big).toContain(
			'CreateConVar("titan_mvm_scale_x1000_big_share", "25", '
		);
		const frame = body(big, "public void Frame_ScaleBig(any userid)");
		expect(frame).toContain("!g_bScaleX1000");
		expect(frame).toContain("Charge_IsLegendName(title)");
		expect(frame).toContain("Scale_BigHealth(base, factor, ");
	});

	test("Attack on Teufort maps have a scaling of their own with x1000 only, mvm_ maps never (#6343)", () => {
		expect(scale).toContain('#include "scale-aot.sp"');
		expect(aot).toContain('CreateConVar("titan_mvm_scale_aot", "50", ');
		const players = body(aot, "int ScaleAot_Players(bool on)");
		for (const need of ["Scale_X1000()", "Mvm_IsAOT()", "Mvm_Playing()"]) {
			expect(players).toContain(need);
		}
		expect(players).toContain('!Mvm_MapContains("mvm_")');
		expect(body(scale, "bool Scale_Active()")).toContain(
			'Mvm_MapContains("mvm_")'
		);
		// Attack on Teufort multiplies the health a tank spawns with itself.
		const entities = read("titan-mvm/entities.sp");
		expect(entities).toContain("ScaleAot_TankMade();");
		expect(body(entities, "public void Hook_TankSpawn(int entity)")).toContain(
			"ScaleAot_TankOut();"
		);
	});

	test("every wave that ends is logged, scaled or not (#1855)", () => {
		const end = body(result, "public void Event_ScaleResultEnd(");
		expect(end).toContain('LogMessage("MvM wave result: %s wave %d/%d map=%s');
		expect(end).not.toContain("Scale_Active()");
		expect(body(scale, "void Scale_Update()")).toContain("ScaleResult_Look();");
	});

	test("difficulty.inc has the convars' defaults, for servers without titan-mvm", () => {
		expect(difficulty).toContain("{ 1.0, 1.15, 1.3, 1.5, 2.0 }");
		for (const tier of [
			"normal",
			"intermediate",
			"advanced",
			"expert",
			"666",
		]) {
			expect(difficulty).toContain(`"titan_mvm_difficulty_${tier}"`);
		}
	});

	test("titan-mvm and titan-legends read a mission's difficulty in one place", () => {
		expect(
			body(
				read("titan-mvm/catalog.sp"),
				"int Catalog_TierOf(const char[] word)"
			)
		).toContain("Titan_TierOfWord(word, 0)");
		expect(read("titan-legends/scale.sp")).toContain("Titan_CurrentTier()");
		expect(body(scale, "void Scale_Update()")).toContain("Titan_CurrentTier()");
	});

	test("every x1000 factor is 1 while TF2x1000 is off (normal MvM, Machine Attacks)", () => {
		for (const head of [
			"float Scale_X1000Health()",
			"float Scale_X1000Damage()",
			"float ScaleX1000_ExtraDamage(int defenders)",
		]) {
			expect(body(x1000, head)).toMatch(X1000_OR_ONE);
		}
		for (const head of [
			"void ScaleX1000_OnTank(int tank)",
			"void ScaleX1000_UpdateTanks()",
		]) {
			expect(body(x1000, head)).toContain(
				"if (!g_bScaleX1000 || g_iScaleDefenders <= 0)"
			);
		}
		expect(body(x1000, "bool ScaleX1000_Progress()")).toContain(
			"Scale_X1000()"
		);
	});

	test("tanks get their factor at the spawn and follow a change of the scaling", () => {
		expect(
			body(
				read("titan-mvm/entities.sp"),
				"public void Hook_TankSpawn(int entity)"
			)
		).toContain("ScaleX1000_OnTank(entity);");
		expect(body(scale, "void Scale_Update()")).toContain(
			"ScaleX1000_UpdateTanks();"
		);
		expect(body(main, "public void OnEntityDestroyed(int entity)")).toContain(
			"ScaleX1000_OnDestroyed(entity);"
		);
	});

	test("the most robot health of a Legend is the same in the plugin, the API and the game contract", () => {
		const most = Number(LEGENDS_MAX.exec(read("titan-legends/pure.sp"))?.[1]);
		expect(most).toBe(10_000_000);
		expect(LEGEND_ROBOT_HEALTH_MAX).toBe(most);
		expect(LEGEND_ROBOT_MAX).toBe(most);
	});

	test("tf2x1000's health cap is for humans: robots and Legends keep more than 210,000", () => {
		const plugin = readFileSync(
			join(GAME, "server", "plugins", "tf2x1000.sp"),
			"utf8"
		).replaceAll("\r\n", "\n");
		expect(body(plugin, "bool IsValidClient(int client)")).toContain(
			"!IsFakeClient(client)"
		);
		const calls = plugin.split("\tCheckHealthCaps(").length - 1;
		const guarded = plugin.match(CAP_GUARDED) ?? [];
		expect(calls).toBeGreaterThan(0);
		expect(guarded).toHaveLength(calls);
	});
});
