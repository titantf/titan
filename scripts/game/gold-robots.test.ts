// The gold bodies of titan-mvm's Australium robots (#1711): the list in the plugin, the one in the
// builder and the files the servers fetch are the same, the download stays small, and the body goes on
// without an entity. The rules are in tests/test-titan-gold-robot.sp. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const read = (path: string): string =>
	readFileSync(join(ROOT, path), "utf8").replaceAll("\r\n", "\n");
const SCRIPTING = "game/tf/addons/sourcemod/scripting";
const PARTS = [".mdl", ".vvd", ".dx90.vtx", ".phy"];
/** Not compressed; about 2 MB to download. Every player downloads all of it once: the issue names the size. */
const MAX_BYTES = 5_500_000;
const INCLUDE_LIST = /names\[TITAN_GOLD_ROBOTS\]\[\] = \{([^}]*)\}/u;
const BUILDER_LIST = /^ROBOTS = \(([^)]*)\)$/mu;
const QUOTED = /"([a-z]+)"/gu;

const names = (source: string, list: RegExp): string[] =>
	[...(list.exec(source)?.[1] ?? "").matchAll(QUOTED)].map(
		(match) => match[1] ?? ""
	);
const ROBOTS = names(
	read(`${SCRIPTING}/include/titan/gold-robot.inc`),
	INCLUDE_LIST
);
const ZOMBIES = [
	"scout",
	"soldier",
	"pyro",
	"demo",
	"heavy",
	"engineer",
	"medic",
	"sniper",
	"spy",
];
const FILES = read("game/server/golden-files.txt")
	.split("\n")
	.map((line) => line.split("\t"))
	.filter((row) => row[2]?.startsWith("models/titan/goldbots2/"));

describe("gold Australium robots (#1711)", () => {
	test("the plugin, the builder and the servers have the same robots", () => {
		expect(ROBOTS.length).toBeGreaterThan(0);
		expect(names(read("scripts/game/golden-models.py"), BUILDER_LIST)).toEqual(
			ROBOTS
		);
		const wanted = ROBOTS.flatMap((name) =>
			PARTS.map((part) => `models/titan/goldbots2/bot_${name}${part}`)
		);
		expect(FILES.map((row) => row[2] ?? "").sort()).toEqual(wanted.sort());
	});

	test("the download stays small", () => {
		const bytes = FILES.reduce((sum, row) => sum + Number(row[1]), 0);
		expect(bytes).toBeLessThan(MAX_BYTES);
	});

	test("the body is the robot's own model, never one more entity", () => {
		const gold = read(`${SCRIPTING}/titan-mvm/charge-gold.sp`);
		expect(gold).toContain('AcceptEntityInput(client, "SetCustomModel");');
		expect(gold).not.toContain("CreateEntityByName");
		expect(gold).not.toContain("m_nRenderFX");
	});

	test("a dead robot keeps it on and the next life takes it off", () => {
		const look = read(`${SCRIPTING}/titan-mvm/charge-look.sp`);
		expect(look).toContain(
			"if (IsPlayerAlive(client) && GetClientHealth(client) > 0)"
		);
		expect(read(`${SCRIPTING}/titan-mvm/charge.sp`)).toContain(
			"\tGold_Undress(client); // the gold body it died in"
		);
	});

	test("it has the shade of the Golden skin, and loses it with the body (#1659)", () => {
		const look = read(`${SCRIPTING}/titan-mvm/charge-look.sp`);
		expect(look).toContain(
			"\tTitan_GoldBodyShade(client, true);\n\treturn true;"
		);
		expect(look).toContain("\t\tTitan_GoldBodyShade(client, false);");
		const skin = read(`${SCRIPTING}/titan-cosmetics/skin_statue.sp`);
		expect(skin).toContain("SkinStatue_Shade(wearable, kind);");
		expect(skin).toContain("SkinStatue_Shade(client, kind);");
		expect(read(`${SCRIPTING}/titan-cosmetics/disguise_skin.sp`)).toContain(
			"SkinStatue_Shade(body, s_iKind[spy]);"
		);
	});

	test("a weapon it drops remembers the game's own robot model", () => {
		const found = read(`${SCRIPTING}/include/titan/found-weapon.inc`);
		expect(found).toContain("Titan_StockRobotOf(robot.model");
		expect(found).toContain("Titan_StockZombieOf(robot.model");
	});

	test("a zombie robot's gold body is in the launcher's pack too, and a first join downloads no gold robot (#1846, #1690)", () => {
		const offered = read("game/server/golden-files.txt");
		for (const name of ZOMBIES) {
			for (const part of PARTS) {
				expect(offered).toContain(`models/titan/statue/${name}${part}\n`);
			}
		}
		// So a robot is gold only while nobody without the pack is here or on the way in.
		const gold = read(`${SCRIPTING}/titan-mvm/charge-gold.sp`);
		expect(gold).not.toContain("AddFileToDownloadsTable");
		expect(gold).toContain(
			"IsClientConnected(client) && !IsFakeClient(client) && !Titan_HasLauncherFiles(client)"
		);
		expect(gold).toContain("\tif (!Gold_AllHaveFiles())\n");
	});

	test("the zombie parts are not drawn on gold and go at death", () => {
		const gold = read(`${SCRIPTING}/titan-mvm/charge-gold.sp`);
		expect(gold).toContain("Gold_ShowSoul(soul, false);");
		expect(gold).toContain("TF2_RemoveWearable(client, soul);");
		expect(read(`${SCRIPTING}/titan-mvm/charge-look.sp`)).toContain(
			"\t\t\tGold_OnDeath(client);"
		);
	});
});
