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
/** The chunks of the list of names: each starts with a space. */
const STOCK_NAMES = /^\t(?:\.\.\. )?"( [^"%]+)"/gm;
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

	test("the missions a first join downloads are looked up before the rest of the map's (#1690)", () => {
		const files = read("titan-mvm/mission-files.sp");
		const offered = files.indexOf("int next = MissionFiles_Work(0);");
		expect(files.indexOf("if (MissionOffer_Wants(name))")).toBeLessThan(
			offered
		);
		expect(files.indexOf("g_bMissionFilesOffer = false;")).toBeGreaterThan(
			offered
		);
		expect(read("titan-mvm/mission-files-assets.sp")).toContain(
			"if (!g_bMissionFilesOffer)\n\t{\n\t\tg_iMissionFilesLater++;\n\t\treturn;"
		);
		// The mission is picked before its files are looked up.
		const plugin = read("titan-mvm.sp");
		expect(plugin.indexOf("\tMission_LoadRandom();")).toBeLessThan(
			plugin.indexOf("\tMissionFiles_OnMapStart();")
		);
	});

	test("a map does not start by chance with a mission of many files (#1690)", () => {
		const random = read("titan-mvm/mission.sp");
		const light = random.indexOf(
			"if (wanted == -1)\n\t{\n\t\tMissionOffer_Lighten(list, popfile, sizeof(popfile));"
		);
		expect(light).toBeGreaterThan(-1);
		expect(light).toBeLessThan(random.indexOf("MissionOffer_Picked(popfile);"));
		// Counting a mission's files neither offers nor precaches one.
		const assets = read("titan-mvm/mission-files-assets.sp");
		expect(assets).toContain(
			"if (g_bMissionFilesCount)\n\t{\n\t\tg_iMissionFilesDownloads++;\n\t\treturn;"
		);
		expect(assets).toContain(
			'if (g_bMissionFilesCount || !MissionFiles_Room("soundprecache"'
		);
		expect(assets).toContain(
			'if (!g_bMissionFilesCount && MissionFiles_Room("modelprecache"'
		);
		expect(read("titan-mvm/mission-files.sp")).toContain(
			'MissionFiles_EndsWith(name, ".pcf") && !g_bMissionFilesCount'
		);
	});

	test("a mission of many files leaves its robot pictures out of the download list (#1690)", () => {
		const files = read("titan-mvm/mission-files.sp");
		// After a switch, and for the mission a map starts with. Counting resets the search, so it comes first.
		expect(files).toContain(
			"g_bMissionFilesBare = MissionFiles_Weigh(popfile) > OFFER_MOST;\n\tMissionFiles_Reset();"
		);
		expect(files).toContain(
			"if (MissionOffer_Wants(name) && MissionFiles_Weigh(name) > OFFER_MOST)\n\t\t{\n\t\t\tg_bMissionFilesBare = true;\n\t\t}\n\t}\n\tMissionFiles_Reset();"
		);
		const assets = read("titan-mvm/mission-files-assets.sp");
		const bare = assets.indexOf(
			"if (g_bMissionFilesBare && StrContains(name, STOCK_PICTURE, false) == 0)\n\t{\n\t\tg_iMissionFilesLater++;\n\t\treturn;"
		);
		expect(bare).toBeGreaterThan(-1);
		expect(bare).toBeLessThan(assets.indexOf("AddFileToDownloadsTable(name);"));
	});

	test("the robot pictures TF2 has are not downloads (#1690)", () => {
		const stock = read("titan-mvm/mission-files-stock.sp");
		const names = [...stock.matchAll(STOCK_NAMES)]
			.flatMap((m) => (m[1] ?? "").split(" "))
			.filter(Boolean);
		expect(names).toHaveLength(90);
		expect(new Set(names).size).toBe(90);
		// The first name of a line follows the last of the line before.
		expect(stock).toContain('" critical demo ');
		expect(stock).toContain(' teleporter ";');
		const files = read("titan-mvm/mission-files.sp");
		expect(
			files.indexOf("if (MissionFiles_IsStockPicture(path))")
		).toBeLessThan(
			files.indexOf("int found = MissionFiles_Find(path, disk, name);")
		);
	});
});
