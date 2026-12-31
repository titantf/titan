// The Halloween job "Bone Breaker" asks for robot skeletons: a robot that wears
// the skeleton model counts as one for the player who destroyed it (#3298).
// Every other skeleton counts once too, though two plugins see it fall.
// Static checks of titan-seasonal and titan-law. `bun run game:test`.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (file: string) =>
	readFileSync(
		join(
			import.meta.dir,
			"..",
			"..",
			"game/tf/addons/sourcemod/scripting",
			file
		),
		"utf8"
	).replaceAll("\r\n", "\n");
const HALLOWEEN = read("titan-seasonal/halloween.sp");

/** A function of the file, from its signature to the closing brace. */
function body(signature: string, source = HALLOWEEN): string {
	const start = source.indexOf(signature);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}", start));
}

test("a robot is a skeleton from its model to its next spawn", () => {
	const spawn = body("public void Event_HolidaySpawn(");
	const cleared = spawn.indexOf("s_bSkeletonRobot[client] = false;");
	expect(cleared).toBeGreaterThan(-1);
	expect(cleared).toBeLessThan(spawn.indexOf("return;"));

	const model = body("void Halloween_SkeletonModel(");
	expect(model.indexOf("s_bSkeletonRobot[client] = true;")).toBeGreaterThan(
		model.indexOf('"SetCustomModel"')
	);
});

test("destroying one counts once, and a feigned death does not", () => {
	const death = body("public Action Event_HolidayDeath(");
	const counted = death.indexOf(
		"if (bot && s_bSkeletonRobot[client])\n\t{\n\t\ts_bSkeletonRobot[client] = false;\n\t\tSeasonal_Law(attacker, LAW_KILL_SKELETON);"
	);
	expect(counted).toBeGreaterThan(death.indexOf("death_flags"));
});

test("a skeleton the damage hook reported does not count again by TF2's event", () => {
	expect(
		body("public Action Hook_SkeletonDamage(", read("titan-seasonal/horde.sp"))
	).toContain("Seasonal_Law(attacker, LAW_KILL_SKELETON);");

	const native = body(
		"public any Native_LawProgress(",
		read("titan-law/natives.sp")
	);
	const told = native.indexOf("Misc_SkeletonTold(GetNativeCell(1));");
	expect(told).toBeGreaterThan(native.indexOf("LAW_KILL_SKELETON"));
	expect(told).toBeLessThan(native.indexOf("return Law_Fire("));

	const killed = body(
		"public void Misc_SkeletonKilled(",
		read("titan-law/misc.sp")
	);
	const skipped = killed.indexOf(
		"s_iSkeletonTold[client] == GetGameTickCount()"
	);
	expect(skipped).toBeGreaterThan(-1);
	expect(killed.indexOf("return;")).toBeGreaterThan(skipped);
	expect(killed.indexOf("Law_Fire(")).toBeGreaterThan(
		killed.indexOf("return;")
	);
});
