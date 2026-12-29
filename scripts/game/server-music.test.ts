// Server Music (titantf/titan#218): `!music` and the synced `music` setting
// silence every track Titan plays, for players who record or stream. A new
// track that forgets the switch would put claimed music back in their videos.
// Source pins. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SETTING_ROW =
	/\{ "music", "Server Music", \d+, TitanSetting_Boolean, TitanAccess_Everyone, 1,/u;
const REFERENCE_LINE = /^!music \[on\/off\]\|\|.*\|Effects$/mu;
const DISPENSER_STOP =
	/EmitSoundToClient\(client, [^;]*SNDCHAN_DISPENSER, _, SND_STOP\)/u;

const ROOT = join(import.meta.dir, "..", "..");
const SCRIPTING = join(ROOT, "game", "tf", "addons", "sourcemod", "scripting");
const read = (rel: string) => readFileSync(join(SCRIPTING, rel), "utf8");
const MUSIC = read("titan-effects/music.sp");
const PLUGIN = read("titan-effects.sp");
const SOUND = read("titan-effects/sound.sp");
const RADIO = read("titan-cosmetics/radio.sp");

/** The function from its signature to the first brace in column 0. */
function body(source: string, signature: string): string {
	const start = source.indexOf(signature);
	if (start < 0) {
		throw new Error(`missing ${signature}`);
	}
	return source.slice(start, source.indexOf("\n}", start));
}

describe("Server Music (#218)", () => {
	test("is one synced setting with a command, on until turned off", () => {
		expect(read("include/titan/settings.inc")).toMatch(SETTING_ROW);
		expect(PLUGIN).toContain("Music_Init();");
		expect(MUSIC).toContain('RegConsoleCmd("sm_music", Command_Music,');
		expect(MUSIC).toContain('TitanAPI_SetSetting(client, "music", on)');
		expect(read("titan-effects/cache.sp")).toContain(
			'Cache_Setting(client, "music", true)'
		);
		const commands = join(ROOT, "docs", "game", "server-commands.txt");
		expect(readFileSync(commands, "utf8")).toMatch(REFERENCE_LINE);
	});

	test("every track asks for it before it plays", () => {
		const spawn = read("titan-effects/spawnmusic.sp");
		const upgrade = read("titan-effects/upgrademusic.sp");
		const rem = read("titan-effects/rem.sp");
		const own = "!g_Settings[client].music";
		const listener = "g_Settings[i].music";
		expect(body(spawn, "static bool SpawnMusic_Track(")).toContain(own);
		expect(body(upgrade, "static bool UpgradeMusic_Track(")).toContain(own);
		expect(body(rem, "static bool Rem_Wants(")).toContain(
			"g_Settings[client].music"
		);
		const round = read("titan-effects/roundmusic.sp");
		const start = read("titan-effects/roundstart.sp");
		expect(body(round, "static bool RoundMusic_MayPlay(")).toContain(
			"g_Settings[client].music"
		);
		expect(body(start, "static bool RoundStart_Wants(")).toContain(
			"g_Settings[client].music"
		);
		expect(body(SOUND, "void Sound_Dispenser(")).toContain(listener);
		expect(body(SOUND, "void Sound_Body(")).toContain(listener);
		expect(read("titan-effects/reactions.sp")).not.toContain("EmitSoundToAll");
		expect(body(RADIO, "bool Radio_Start(")).toContain("Radio_MusicOn(client)");
	});

	test("turning it off stops what is playing, in game and on the website", () => {
		const set = body(MUSIC, "void Music_Set(");
		expect(set).toContain("SpawnMusic_OnLoadoutChanged(client)");
		expect(set).toContain("UpgradeMusic_OnLoadoutChanged(client)");
		expect(set).toContain("RoundStart_OnLoadoutChanged(client)");
		expect(set).toContain("RoundMusic_OnLoadoutChanged(client)");
		expect(set).toContain("Music_Silence(client)");
		expect(read("titan-effects/dispenser.sp")).toMatch(DISPENSER_STOP);
		expect(
			body(PLUGIN, "public void TitanAPI_OnPlayerSectionUpdated(")
		).toContain("Music_Silence(client)");
		expect(body(RADIO, "public void TitanEffects_OnMusicChanged(")).toContain(
			"Radio_Stop(client)"
		);
		expect(body(RADIO, "void Radio_OnSettings(")).toContain(
			"Radio_Stop(client)"
		);
	});
});
