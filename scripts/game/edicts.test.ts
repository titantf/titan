// Edict watchdog (#730): source pins. The engine reuses a freed edict only
// about a second later, so at 32 slots on x1000 the recently freed ones can
// fill the 2,048 limit and crash the server ("ED_Alloc: no free edicts").
// `bun run game:test`.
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

describe("edict watchdog", () => {
	test("titan-server loads the watchdog and feeds it destroyed entities", () => {
		const server = read("titan-server.sp");
		expect(server).toContain('#include "titan-server/edicts.sp"');
		expect(server).toContain("Edicts_Init();");
		expect(server).toContain("Edicts_OnEntityDestroyed(entity);");
	});

	test("the watchdog publishes the locked count and refuses short-lived spawns near the limit", () => {
		const edicts = read("titan-server/edicts.sp");
		expect(edicts).toContain('"titan_edicts_locked"');
		expect(edicts).toContain(
			'DynamicDetour.FromConf(conf, "CreateEntityByName")'
		);
		expect(edicts).toContain('strncmp(classname, "tf_projectile_", 14)');
		const gamedata = readFileSync(
			join(SCRIPTING, "..", "gamedata", "tf2.titan.txt"),
			"utf8"
		);
		expect(gamedata).toContain("@_Z18CreateEntityByNamePKci");
		// CBaseNPC replaces this one: a detour there is never reached (#1289).
		expect(gamedata).not.toContain("@_ZN24CEntityFactoryDictionary6Create");
	});

	test("a burst of frees sets the ConVar in steps, never too low (#2632)", () => {
		const edicts = read("titan-server/edicts.sp");
		expect(edicts).toContain("if (++g_iEdLockedNow > g_iEdPublished)");
		expect(edicts).toContain(
			"Edicts_Publish(g_iEdLockedNow + EDICTS_PUBLISH_STEP - 1);"
		);
	});

	test("the engine hands out waiting edicts before it gives up (#1289)", () => {
		const edicts = read("titan-server/edicts.sp");
		expect(edicts).toContain("alloc.Enable(Hook_Pre, Detour_EdictsAlloc)");
		expect(edicts).toContain("SDKCall(g_hEdReuse);");
		const gamedata = readFileSync(
			join(SCRIPTING, "..", "gamedata", "tf2.titan.txt"),
			"utf8"
		);
		expect(gamedata).toContain("@_Z8ED_Alloci");
		expect(gamedata).toContain("@_Z22ED_AllowImmediateReusev");
	});

	test("a map that stays full is logged once, not every 30 seconds (#5303)", () => {
		expect(read("titan-server/edicts.sp")).toContain(
			"g_iEdUsed >= g_iEdLoggedUsed + EDICTS_LOG_STEP || g_iEdRefused > g_iEdLoggedRefused"
		);
	});

	test("Titan_EntityRoom counts recently freed edicts as used", () => {
		const entity = read("include/titan/common/entity.inc");
		expect(entity).toContain('FindConVar("titan_edicts_locked")');
		expect(entity).toContain(
			"GetMaxEntities() - Titan_GetEntityCount() - Titan_LockedEdicts() > reserve"
		);
	});
});
