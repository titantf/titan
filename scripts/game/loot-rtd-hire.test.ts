// Supply drops between MvM waves (#3692), one collector per loot (#3693), capped boss
// hits (#3694), event lines on Idle servers (#3695), refused RTD rolls (#3696) and the
// wait of a farm market job (#3697). Source pins: there is no SourcePawn VM in CI.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HIRE_LIMITS } from "../../packages/contracts/src/hire-rules";

const DIR = join(import.meta.dir, "../../game/tf/addons/sourcemod/scripting");
const read = (path: string) =>
	readFileSync(join(DIR, path), "utf8").replaceAll("\r\n", "\n");

/** The body of the function that starts with `head`. */
function body(path: string, head: string): string {
	const source = read(path);
	const start = source.indexOf(head);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}\n", start));
}

test("a supply drop shot between two MvM waves gives its loot", () => {
	expect(body("titan-supply/util.sp", "bool Util_IsLootTime()")).toContain(
		"RoundState_BetweenRounds"
	);
	for (const [path, head] of [
		["supplydrop.sp", "void SupplyDrop_OnDestroyed("],
		["floor.sp", "static int Floor_CreatePickup("],
		["floor.sp", "void Floor_SpawnGold("],
		["magnet.sp", "public any Native_PullLoot("],
		["radar.sp", "public any Native_RevealLoot("],
	] as const) {
		const source = body(`titan-supply/${path}`, head);
		expect(source).toContain("!Util_IsLootTime()");
		expect(source).not.toContain("!Util_IsRoundActive()");
	}
});

test("a chest, a fragment and an item box have one collector", () => {
	for (const [path, head] of [
		["supplychest.sp", "void SupplyChest_Collect("],
		["fragments.sp", "void Fragments_Collect("],
		["fragments.sp", "void ItemDrop_Collect("],
	] as const) {
		const source = body(`titan-supply/${path}`, head);
		const guard = source.indexOf("Floor_Doomed(pickup)");
		expect(guard).toBeGreaterThan(-1);
		expect(guard).toBeLessThan(source.indexOf("Loot_Emit("));
	}
});

test("a capped hit on a boss still counts", () => {
	const source = body(
		"titan-seasonal/boss.sp",
		"public Action Hook_BossDamage("
	);
	expect(source.indexOf("return")).toBeGreaterThan(
		source.lastIndexOf("LAW_BOSS_DAMAGE")
	);
});

test("Idle servers and Dodgeball do not announce loot that never comes", () => {
	expect(
		body("titan-seasonal/effects.sp", "static bool Effects_WorksHere(")
	).toContain(
		"Effect_LootOnly(kind) && (Seasonal_IsFarmMode() || Seasonal_IsDodgeball())"
	);
});

test("every RTD item asks RTD whether the player rolled", () => {
	expect(body("titan-consumables/rtdall.sp", "bool RtdAll_Force(")).toContain(
		"RTD2_Force(target, token) == RTDALL_FORCE_SUCCESS"
	);
	expect(body("titan-consumables/bridge.sp", "bool Bridge_Apply(")).toContain(
		'return RtdAll_Force(client, "");'
	);
	const all = body("titan-consumables/rtdall.sp", "bool RtdAll_Apply(");
	expect(all.match(/if \(rolled == 0\)/g)).toHaveLength(3);
	expect(all.lastIndexOf("rolled == 0")).toBeLessThan(
		all.indexOf("s_iRtdAllAt = GetTime()")
	);
});

test("the farm market tells the time that is left", () => {
	expect(read("titan-hire/globals.sp")).toContain(
		`#define HIRE_WAIT_SECONDS ${HIRE_LIMITS.awaySeconds} `
	);
	expect(read("titan-hire/clock.sp")).not.toContain("5 minutes to");
});
