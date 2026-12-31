// Maps an idle server only borrows (titan-server/idle-maps.sp). `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const source = readFileSync(
	join(
		import.meta.dir,
		"../../game/tf/addons/sourcemod/scripting/titan-server/idle-maps.sp"
	),
	"utf8"
).replaceAll("\r\n", "\n");

/** The function that starts with `start`, to its last line. */
function block(start: string) {
	const from = source.indexOf(start);
	expect(from, start).toBeGreaterThan(-1);
	return source.slice(from, source.indexOf("\n}\n", from));
}

describe("gmodtech_hotel_v1 on an idle server (titantf/titan#5089)", () => {
	test("only the push points in the two cabinets go off", () => {
		expect(source).toContain("s_IdleHotelPush[] = { 7615072, 7615104 };");
		const stop = block("static bool IdleMaps_StopPush(");
		expect(stop).toContain('"m_iHammerID"');
		expect(stop).toContain('AcceptEntityInput(push, "Disable")');
	});

	test("they stay off when a new round makes them again, and other servers keep them", () => {
		const created = block("void IdleMaps_OnEntityCreated(");
		expect(created.indexOf("!g_cvIdle.BoolValue")).toBeLessThan(
			created.indexOf('"point_push"')
		);
		expect(created).toContain("IdleMaps_OnPushSpawned");
		expect(block("public void IdleMaps_OnPushSpawned(")).toContain(
			"IdleMaps_StopPush(entity);"
		);
	});
});

describe("spinning parts of a map on an idle server (titantf/titan#6246)", () => {
	const spin = block("public Action Timer_IdleMapsSpin(");

	test("full turns come off long before the engine refuses the angle", () => {
		const number = (name: string) =>
			Number(source.match(new RegExp(`#define ${name} ([\\d.]+)`))?.[1]);
		const limit = 360_000;
		// Room for a part that turns 10 times a second.
		expect(
			number("IDLE_MAPS_SPIN_MAX") + number("IDLE_MAPS_SPIN_EVERY") * 3600
		).toBeLessThan(limit);
		expect(spin).toContain(
			"angles[i] -= 360.0 * RoundToFloor(angles[i] / 360.0);"
		);
	});

	test("on every map, with one timer that ends with the idle settings", () => {
		const apply = block("void IdleMaps_Apply(");
		expect(apply.indexOf("if (s_hIdleSpin == null)")).toBeLessThan(
			apply.indexOf("return;")
		);
		expect(apply).toContain("Timer_IdleMapsSpin, _, TIMER_REPEAT");
		expect(spin).toContain("s_hIdleSpin = null;");
	});
});
