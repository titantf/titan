// Who a wave and a mission are recorded for (#3538): the humans on RED, and those on BLU when Attack on
// Teufort has all humans there. Source pins: AOT is not on the test server. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");
const body = (source: string, head: string) => {
	const start = source.indexOf(`${head}\n{`);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}", start));
};

describe("the humans who fight a wave", () => {
	const globals = read("titan-mvm/globals.sp");
	const novus = read("titan-mvm/novus.sp");

	test("are on RED, or on BLU when Attack on Teufort says so", () => {
		const team = body(globals, "int Mvm_HumanTeam()");
		expect(team).toContain("AOT_GetHumanTeam() == view_as<int>(TFTeam_Blue)");
		expect(team.trimEnd()).toEndWith("return view_as<int>(TFTeam_Red);");
	});

	test("a server without Attack on Teufort loads the plugin", () => {
		expect(globals).toContain('MarkNativeAsOptional("AOT_GetHumanTeam");');
		expect(body(globals, "int Mvm_HumanTeam()")).toContain(
			'GetFeatureStatus(FeatureType_Native, "AOT_GetHumanTeam") == FeatureStatus_Available\n\t\t&&'
		);
		expect(read("titan-mvm.sp")).toContain("\tMvm_MarkOptional();");
	});

	test("are in the records, with their class and their AFK seconds", () => {
		expect(body(novus, "bool Novus_Participant(int client)")).toContain(
			"Mvm_IsDefender(client)"
		);
		expect(body(novus, "void Novus_AddClass(int client)")).toContain(
			"if (Mvm_IsDefender(client))"
		);
		expect(
			body(
				read("titan-mvm/wave-afk.sp"),
				"public Action Timer_WaveAfk(Handle timer)"
			)
		).toContain("if (Mvm_IsDefender(client))");
	});

	test("their kills and damage count on the robots of the other team", () => {
		expect(body(novus, "bool Novus_IsRobot(int client)")).toContain(
			"GetClientTeam(client) == Mvm_RobotTeam()"
		);
	});
});

// The same side for what players do on Attack on Teufort (#3560): votes, buffs, MvM items, the Amplifier.
describe("the players' side on Attack on Teufort", () => {
	const PLUGINS = join(SCRIPTING, "../../../../server/plugins");
	const plugin = (rel: string) =>
		readFileSync(join(PLUGINS, rel), "utf8").replaceAll("\r\n", "\n");

	test("is RED unless AOT runs this map and has the humans on BLU", () => {
		const include = read("include/titan/common/aot-side.inc");
		const side = body(include, "stock int Titan_AotSide()");
		expect(side).toContain("|| !AOT_IsActive())");
		expect(side.trimEnd()).toEndWith("return AOT_GetHumanTeam();");
		expect(body(include, "stock int Titan_HumanTeam()")).toContain(
			"return Titan_AotSide() == 3 ? 3 : 2;"
		);
	});

	test("every plugin that asks for it loads without AOT", () => {
		const users = [
			read("titan-chat.sp"),
			read("titan-consumables/gamemode.sp"),
			read("titan-economy.sp"),
			read("titan-law.sp"),
			read("titan-players.sp"),
			read("titan-robotweapons.sp"),
			read("titan-server.sp"),
			plugin("Amplifier.sp"),
			plugin("mvm_jumptowave.sp"),
			plugin("mvm_restart_wave.sp"),
			plugin("mvm_speedmode.sp"),
		];
		for (const source of users) {
			expect(source).toContain("\tTitan_MarkAotOptional();");
		}
	});

	test("can call the wave and ready votes, build an Amplifier and use the MvM items", () => {
		for (const vote of ["mvm_jumptowave.sp", "mvm_restart_wave.sp"]) {
			expect(plugin(vote)).toContain(
				"if (GetClientTeam(iClient) != Titan_HumanTeam())"
			);
		}
		const ready = plugin("mvm_speedmode.sp");
		expect(body(ready, "static bool Player_OnSide(int client)")).toContain(
			"GetClientTeam(client) == Titan_HumanTeam()"
		);
		expect(body(ready, "bool Player_IsDefender(int client)")).toContain(
			"Player_OnSide(client)"
		);
		expect(body(plugin("Amplifier.sp"), "bool MayBuild(int client)")).toContain(
			"GetClientTeam(client) == Titan_HumanTeam()"
		);
		for (const item of ["cashpack.sp", "tourticket.sp"]) {
			const source = read(`titan-consumables/${item}`);
			expect(source).toContain("GetClientTeam(client) != Titan_HumanTeam()");
			expect(source).not.toContain("TFTeam_Red");
		}
	});

	test("alone votes on a wave jump or restart, spectators do not (#4794)", () => {
		for (const vote of ["mvm_jumptowave.sp", "mvm_restart_wave.sp"]) {
			const source = plugin(vote);
			expect(source).not.toContain("NativeVotes_DisplayToAll(");
			expect(source).toContain("int iCount = GetDefenders(iVoters);");
			const defenders = body(source, "int GetDefenders(int[] iPlayers)");
			expect(defenders).toContain("int iTeam = Titan_HumanTeam();");
			expect(defenders).toContain("GetClientTeam(i) == iTeam");
		}
	});

	test("has its robots on the other team: Saxton Hale Egg and stall alert", () => {
		const saxton = read("titan-consumables/saxton_mvm.sp");
		expect(saxton).toContain("GetClientTeam(robot) == Titan_HumanTeam()");
		expect(saxton).toContain("GetClientTeam(client) == Titan_HumanTeam()");
		expect(saxton).not.toContain("TFTeam_Blue");
		const stall = read("titan-mvm/stall.sp");
		expect(stall.split("== Mvm_RobotTeam()")).toHaveLength(3);
		expect(stall).not.toContain("TFTeam_Blue");
	});

	// AOT ends a lost wave as TF2 does: a round won for BLU, whoever plays there.
	test("loses the wave when BLU wins the round (#4155)", () => {
		const quests = read("titan-missions/sidequest-lifecycle.sp");
		expect(
			body(quests, "static bool SideQuest_TeamWon(Event event)")
		).toContain("(Titan_IsMvM() ? SQ_TEAM_RED : g_iSqTeam)");
		expect(quests.split('event.GetInt("team")')).toHaveLength(2);
		expect(read("titan-economy/progression.sp")).toContain(
			"if (mvm && Titan_HumansOnBlu())"
		);
	});

	test("gets the weapons its robots drop (#4887)", () => {
		const drop = read("titan-robotweapons/drop.sp");
		expect(drop).toContain(
			"!RobotWeapon_IsRobotSide(GetClientTeam(victim), Titan_HumanTeam())"
		);
		const take = body(drop, "static bool Drop_CanTake(int i, int client)");
		expect(take).toContain("? Titan_HumanTeam() : s_Drops[i].item.team");
		expect(take).toContain("humans, IsPlayerAlive(client)");
	});

	test("buys the buffs and gets them", () => {
		expect(
			body(read("titan-mvm/buffs.sp"), "bool Buffs_IsBuyer(int client)")
		).toContain("return Mvm_IsDefender(client);");
		const effects = read("titan-mvm/buffs-effects.sp");
		expect(effects).not.toContain("TFTeam_Red");
		expect(effects).not.toContain("Mods_IsRobot");
		expect(
			body(read("titan-mvm/cash-keep.sp"), "bool CashKeep_Can(int client)")
		).toContain("GetClientTeam(client) == Mvm_HumanTeam()");
	});
});

// Random team contracts are for the side the players are on, and against the robots of the other one.
describe("team contracts on Attack on Teufort (#3606)", () => {
	const kinds = (file: string) => read(`titan-missions/${file}.sp`);

	test("belong to the players' side", () => {
		expect(
			body(read("titan-quests-law/shared.sp"), "stock int QL_SingleTeam()")
		).toContain("if (QL_IsMvM())\n\t{\n\t\treturn Titan_HumanTeam();");
		expect(read("titan-missions.sp")).toContain("\tTitan_MarkAotOptional();");
	});

	test("take their robots from the other side", () => {
		expect(kinds("sidequest-state")).toContain(
			"return SideQuest_Enemy(Titan_HumanTeam());"
		);
		for (const file of [
			"sidequest-fort",
			"sidequest-kinds",
			"sidequest-last-robots",
			"sidequest-mvm",
		]) {
			expect(kinds(file), file).not.toContain("TFTeam_");
		}
	});
});

// Attack on Teufort starts every mission on RED, so each one the players win on BLU had a side change.
describe("a change of side on Attack on Teufort", () => {
	const cheats = read("titan-mvm/times-cheats.sp");

	test("does not make the run invalid (#4897)", () => {
		const next = body(
			cheats,
			"static bool Times_IsNextWave(int client, const char[] command, int args)"
		);
		expect(next).toContain(
			'client != 0 || args != 1 || g_bWaveActive || !StrEqual(command, "tf_mvm_jump_to_wave", false)'
		);
		expect(next).toContain("return !Times_JumpSkips(");
		const skip = body(
			cheats,
			"public Action Times_OnSkipCommand(int client, const char[] command, int args)"
		);
		expect(skip.split("Times_Cheat(")).toHaveLength(2);
		expect(skip).toContain(
			"\t\telse\n\t\t{\n\t\t\tTimes_Cheat(CHEAT_SKIPPED, command);"
		);
		// The cash and the mission's XP share still hear of every jump.
		expect(skip).toContain("CashCarry_OnJump();");
		expect(skip).toContain("\n\t\t\tMissionShare_OnJump();");
	});

	test("leaves the marks of the next run as they are (#4897)", () => {
		const times = read("titan-mvm/times.sp");
		const reset = body(
			times,
			"public void Times_OnReset(Event event, const char[] name, bool dontBroadcast)"
		);
		expect(reset.indexOf("if (TimesCheats_NoSkip())")).toBeGreaterThan(-1);
		expect(reset.indexOf("if (TimesCheats_NoSkip())")).toBeLessThan(
			reset.indexOf("s_iTimesCarry =")
		);
		expect(times).toContain(
			"\ts_iTimesWon = wave;\n\tTimesCheats_OnWon(wave);"
		);
	});

	test("keeps the credits back of a class change (#4898)", () => {
		const sweep = body(
			read("titan-mvm/autoupgrade-lost.sp"),
			"static bool AutoLost_Sweep(int client, bool weapons)"
		);
		expect(sweep).toContain("GetClientTeam(client) != Mvm_HumanTeam()");
		expect(sweep).not.toContain("TFTeam_Red");
	});

	test("takes the fireworks and the festive hats along (#4899)", () => {
		expect(read("titan-seasonal.sp")).toContain("\tTitan_MarkAotOptional();");
		const victory = read("titan-seasonal/victory.sp");
		expect(victory).not.toContain("TFTeam_");
		expect(body(victory, "bool Victory_HasHuman()")).toContain(
			"GetClientTeam(client) == Titan_HumanTeam()"
		);
		expect(
			body(victory, "bool Victory_LaunchSpot(float pos[3], float &burstZ)")
		).toContain("int team = Titan_HumanTeam();");
		expect(read("titan-seasonal/halloween.sp")).toContain(
			"Seasonal_IsMvM() && GetClientTeam(client) != Titan_HumanTeam()"
		);
	});

	test("still shows what the players wear (#4899)", () => {
		expect(
			body(
				read("titan-players/look.sp"),
				"static bool Look_CanReport(int client)"
			)
		).toContain(
			"!(Players_IsMvM() && GetClientTeam(client) != Titan_HumanTeam())"
		);
	});
});
