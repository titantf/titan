// Room in the precache tables (#1579): titan-server holds the listed voice lines back until they play, and
// titan-mvm counts a mission file that is in a table already as present. Source pins. `bun run game:test`.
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

describe("precache table room (#1579)", () => {
	test("a listed voice line is precached when it plays, every other listed sound at map start", () => {
		expect(read("titan-server/content.sp")).toContain(
			"if (!VoiceLines_Hold(sound))\n\t\t{\n\t\t\tPrecacheSound(sound, false);"
		);
		const lines = read("titan-server/voicelines.sp");
		expect(lines).toContain("AddNormalSoundHook(Hook_VoiceLineNormal);");
		expect(lines).toContain("AddAmbientSoundHook(Hook_VoiceLineAmbient);");
		expect(lines).toContain("PrecacheSound(sample, false)");
	});

	test("the held lines are cleared before the lists are read on each map", () => {
		const plugin = read("titan-server.sp");
		const reset = plugin.indexOf("\tVoiceLines_OnMapStart();");
		expect(reset).toBeGreaterThan(-1);
		expect(reset).toBeLessThan(plugin.indexOf("\tContent_OnMapStart();"));
	});

	test("a mission file that is in the table already is not left out, and the log names one that is", () => {
		const assets = read("titan-mvm/mission-files-assets.sp");
		expect(assets).toContain("FindStringIndex(index, entry)");
		for (const table of ["downloadables", "soundprecache", "modelprecache"]) {
			expect(assets).toContain(`MissionFiles_Room("${table}", name`);
		}
		expect(read("titan-mvm/mission-files.sp")).toContain(
			'"%d mission files were left out: a table is full, for example %s"'
		);
	});
});
