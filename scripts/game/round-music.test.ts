// Round Start Music, Round Music and Round End Music (game/tf/addons/sourcemod/
// scripting/titan-effects/roundstart.sp, roundmusic.sp and rem.sp, issues #305
// and #5068): who hears them, when they stop, and that the listener's settings
// are respected. The tracks
// are compared in entrance-spray-sounds.test.ts. `bun run game:test`.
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

const START = read("titan-effects/roundstart.sp");
const MUSIC = read("titan-effects/roundmusic.sp");
const END = read("titan-effects/rem.sp");
const PLUGIN = read("titan-effects.sp");
const CACHE = read("titan-effects/cache.sp");
const START_VOLUME = /#define ROUNDSTART_VOLUME (?<share>[\d.]+)/u;
const END_VOLUME = /#define REM_VOLUME (?<share>[\d.]+)/u;
const STOP_LOOP = /for \([^)]*ROUNDMUSIC_STOPS[^)]*\)\s*\{\s*StopSound\(/u;

/** The text of a function, up to the brace that closes it at column 0. */
function body(source: string, signature: string): string {
	const start = source.indexOf(signature);
	const end = source.indexOf("\n}", start);
	if (start < 0 || end < 0) {
		throw new Error(`missing ${signature}`);
	}
	return source.slice(start, end);
}

describe("round start music (#305)", () => {
	test("a random owner in the round is picked", () => {
		const pick = body(START, "static int RoundStart_RandomOwner(");
		expect(pick).toContain("GetClientTeam(i) > 1");
		expect(pick).toContain("GetRandomInt(0, count - 1)");
	});

	test("it reaches only players who want it, at their volume", () => {
		const wants = body(START, "static bool RoundStart_Wants(");
		expect(wants).toContain("g_Settings[client].roundStartMusic");
		expect(wants).toContain("!g_Settings[client].mute");
		const play = body(START, "static void RoundStart_Play(");
		expect(play).toContain("if (!RoundStart_Wants(i))");
		expect(play).toContain("g_Settings[i].volume * ROUNDSTART_VOLUME");
	});

	test("Round End Music stops when other music of the new round begins (#7064)", () => {
		expect(body(START, "static void RoundStart_Play(")).toContain(
			"Rem_GiveWay(i);"
		);
		expect(body(MUSIC, "static void RoundMusic_Play(")).toContain(
			"Rem_GiveWay(client);"
		);
	});

	test("not while waiting for players, in MvM or in Slender Fortress", () => {
		const timer = body(START, "public Action Timer_RoundStartMusic(");
		expect(timer).toContain("Titan_IsMvM()");
		expect(timer).toContain("TitanSlender_IsRunning()");
		expect(timer).toContain('"m_bInWaitingForPlayers"');
		expect(timer).toContain("s_fRoundStartFreeAt");
	});

	test("it ends by itself, with the round and when turned off", () => {
		expect(body(START, "static void RoundStart_Play(")).toContain(
			"Timer_RoundStartMusicEnd"
		);
		expect(body(START, "public void Event_RoundStartMusicOver(")).toContain(
			"RoundStart_StopAll();"
		);
		expect(body(START, "void RoundStart_OnLoadoutChanged(")).toContain(
			"RoundStart_Stop(client);"
		);
	});

	test("it is off until a player's settings are known", () => {
		expect(body(CACHE, "void Cache_Reset(")).toContain(
			"g_Settings[client].roundStartMusic = false;"
		);
		expect(body(CACHE, "void Cache_Load(")).toContain(
			'Cache_Setting(client, "roundStartMusic", true)'
		);
		expect(read("titan-players/settings.sp")).toContain('"roundStartMusic"');
	});

	test("spawn music gives way", () => {
		expect(
			body(read("titan-effects/spawnmusic.sp"), "void SpawnMusic_Update(")
		).toContain("RoundStart_IsPlaying(client)");
	});
});

describe("round end music (#5068)", () => {
	test("it is no louder than round start music, in every mode", () => {
		const end = Number(END.match(END_VOLUME)?.groups?.share);
		const start = Number(START.match(START_VOLUME)?.groups?.share);
		expect(end).toBeGreaterThan(0);
		expect(end).toBeLessThanOrEqual(start);
		expect(body(END, "static bool Rem_Play(")).toContain(
			"Sound_ToClient(sound, i, _, REM_VOLUME);"
		);
	});

	test("who does not want it gets no sound, no HUD and no chat line", () => {
		const wants = body(END, "static bool Rem_Wants(");
		expect(wants).toContain("!g_Settings[client].mute");
		expect(wants).toContain("g_Settings[client].volume > 0.0");
		const play = body(END, "static bool Rem_Play(");
		const skip = play.indexOf("if (!s_bRemHears[i])");
		expect(play).toContain("s_bRemHears[i] = Rem_Wants(i, client);");
		expect(skip).toBeGreaterThan(0);
		for (const line of [
			"ShowSyncHudText(i,",
			"Effects_PrintItemMessage(i,",
			"Sound_ToClient(sound, i,",
		]) {
			expect(play.indexOf(line)).toBeGreaterThan(skip);
		}
	});

	test("the switch is for the music of others, off until the settings are known", () => {
		expect(body(END, "static bool Rem_Wants(")).toContain(
			"client == owner || g_Settings[client].roundEndMusic"
		);
		expect(body(CACHE, "void Cache_Reset(")).toContain(
			"g_Settings[client].roundEndMusic = false;"
		);
		expect(body(CACHE, "void Cache_Load(")).toContain(
			'Cache_Setting(client, "roundEndMusic", true)'
		);
		expect(read("titan-players/settings.sp")).toContain('"roundEndMusic"');
	});

	test("it starts off once for who is new, on Freak Fortress only", () => {
		const fresh = body(END, "static void Rem_NewPlayer(");
		const off = fresh.indexOf(
			'TitanAPI_SetSetting(client, "roundEndMusic", 0)'
		);
		for (const need of [
			"!s_bRemNew[client]",
			'!TitanMode_Is("freakfortress")',
			"told != 0",
			'TitanAPI_SetSetting(client, "roundEndMusicTold", 1)',
		]) {
			expect(fresh).toContain(need);
			expect(fresh.indexOf(need)).toBeLessThan(off);
		}
		expect(body(END, "void Rem_OnPlayerLoaded(")).toContain(
			"social.discordInvited"
		);
		expect(body(PLUGIN, "public void TitanMode_OnChanged(")).toContain(
			"Rem_OnModeChanged();"
		);
	});

	test("the line that says how to turn it off comes once, for the music of others", () => {
		const tell = body(END, "static void Rem_Tell(");
		expect(tell).toContain("told == 0");
		expect(tell).toContain(
			'TitanAPI_SetSetting(client, "roundEndMusicTold", 1)'
		);
		expect(tell).toContain("!settings round end music");
		expect(body(END, "static bool Rem_Play(")).toContain("if (i != client)");
	});

	test("turned off, it stops at once", () => {
		expect(body(END, "void Rem_OnLoadoutChanged(")).toContain(
			"Rem_Silence(client);"
		);
		for (const changed of [
			"public void TitanAPI_OnPlayerLoaded(",
			"public void TitanAPI_OnPlayerSectionUpdated(",
		]) {
			expect(body(PLUGIN, changed)).toContain("Rem_OnLoadoutChanged(client);");
		}
	});
});

describe("round music (#305)", () => {
	test("it plays to the owner only", () => {
		const play = body(MUSIC, "static void RoundMusic_Play(");
		expect(play).toContain("EmitSoundToClient(client,");
		expect(play).not.toContain("MaxClients");
		expect(play).toContain("g_fRoundMusicVolume[client] * ROUNDMUSIC_VOLUME");
	});

	test("only while they fight and want to hear it", () => {
		const may = body(MUSIC, "static bool RoundMusic_MayPlay(");
		for (const part of [
			"!g_Settings[client].mute",
			"IsPlayerAlive(client)",
			"RoundMusic_RoundRuns()",
			"!UpgradeMusic_IsPlaying(client)",
			"!RoundStart_IsPlaying(client)",
			"!SpawnMusic_InOwnSpawn(client)",
		]) {
			expect(may).toContain(part);
		}
		expect(body(MUSIC, "static bool RoundMusic_RoundRuns(")).toContain(
			"!TitanSlender_IsRunning()"
		);
	});

	test("death, a team change and the round's end stop both copies", () => {
		for (const event of ["Death", "Team"]) {
			expect(body(MUSIC, `public void Event_RoundMusic${event}(`)).toContain(
				"RoundMusic_Stop(client);"
			);
		}
		expect(body(MUSIC, "public void Event_RoundMusicOver(")).toContain(
			"RoundMusic_StopAll();"
		);
		expect(MUSIC).toContain("#define ROUNDMUSIC_STOPS 2\n");
		expect(body(MUSIC, "void RoundMusic_Stop(")).toMatch(STOP_LOOP);
	});

	test("map start, disconnect and plugin end reset it", () => {
		expect(body(PLUGIN, "void OnMapStart(")).toContain(
			"RoundMusic_OnMapStart();"
		);
		expect(body(PLUGIN, "void OnClientDisconnect(")).toContain(
			"RoundMusic_Stop(client);"
		);
		const end = body(PLUGIN, "void OnPluginEnd(");
		expect(end).toContain("RoundMusic_StopAll();");
		expect(end).toContain("RoundStart_StopAll();");
	});
});
