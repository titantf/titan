// What a Mythic or Exotic weapon gives its holder (#1657), and that the site's
// list and limits are the game's (include/titan/weapon-powers-rules.inc and
// weapon-body-rules.inc).
//
// Run: bun test src/services/inventory/weapon-held.test.ts
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	givesBody,
	givesStats,
	HELD_BODY,
	HELD_ON_WEAPON,
	HELD_STATS,
	type HeldWeapon,
	heldStats,
	weaponBody,
} from "./weapon-held";

const INCLUDE = join(
	import.meta.dir,
	"../../../../..",
	"game/tf/addons/sourcemod/scripting/include/titan"
);
const POWERS = readFileSync(join(INCLUDE, "weapon-powers-rules.inc"), "utf8");
const BODY = readFileSync(join(INCLUDE, "weapon-body-rules.inc"), "utf8");

const ROW_RE =
	/\{ (\d+)\.0, TITAN_POWER_(TIMES|ADD|ON), (-?[\d.]+), (-?[\d.]+) \}/gu;
const DEFINE_RE = /#define (TITAN_\w+)\s+([\d.]+)/gu;

const HEAVY = 6;
const MINIGUN = 15;

const heavy = (fields: Partial<HeldWeapon> = {}): HeldWeapon => ({
	attrs: [{ id: 2, value: 1.5 }],
	classType: HEAVY,
	defindex: MINIGUN,
	robot: { attrs: [], health: 5000, scale: 1.75 },
	tier: "mythic",
	...fields,
});

const withPowers = (
	attrs: { id: number; value: number }[],
	fields: Partial<HeldWeapon> = {}
) =>
	heldStats(
		heavy({ robot: { attrs, health: 5000, scale: 1.75 }, ...fields })
	).map((line) => line.text);

describe("the game's list", () => {
	test("has the same stats, order and limits", () => {
		const rows = [...POWERS.matchAll(ROW_RE)].map(
			([, id, counts, low, high]) => [
				Number(id),
				counts?.toLowerCase(),
				Number(low),
				Number(high),
			]
		);
		expect(rows.length).toBeGreaterThan(50);
		expect(rows).toEqual(HELD_STATS.map((row) => [...row]));
	});

	test("has the same limits of health and size", () => {
		const defines = Object.fromEntries(
			[...`${POWERS}\n${BODY}`.matchAll(DEFINE_RE)].map(([, name, value]) => [
				String(name),
				Number(value),
			])
		);
		expect(defines).toMatchObject({
			TITAN_BODY_GIANT: HELD_BODY.giant,
			TITAN_BODY_HEALTH_MAX: HELD_BODY.healthMax,
			TITAN_BODY_HEALTH_PVP: HELD_BODY.healthPvp,
			TITAN_BODY_SCALE_MAX: HELD_BODY.scaleMax,
			TITAN_BODY_SCALE_MIN: HELD_BODY.scaleMin,
			TITAN_BODY_SCALE_PVP: HELD_BODY.scalePvp,
			TITAN_POWERS_ON_WEAPON: HELD_ON_WEAPON,
		});
	});
});

describe("heldStats", () => {
	test("a Base weapon and one kept before the tiers give nothing", () => {
		expect(heldStats(heavy({ tier: "base" }))).toEqual([]);
		expect(heldStats(heavy({ tier: null }))).toEqual([]);
		expect(heldStats(heavy({ robot: null }))).toEqual([]);
	});

	test("a Mythic gives the robot's stats and not its body", () => {
		expect(
			heldStats(
				heavy({
					robot: {
						attrs: [
							{ id: 107, value: 1.2 },
							{ id: 57, value: 5 },
						],
						health: 5000,
						scale: 1.75,
					},
				})
			)
		).toEqual([
			{ text: "+20% faster move speed on wearer", tone: "good" },
			{ text: "+5 health regenerated per second on wearer", tone: "good" },
		]);
	});

	test("each stat stays within its limit", () => {
		expect(withPowers([{ id: 107, value: 4 }])).toEqual([
			"+30% faster move speed on wearer",
		]);
	});

	test("what would make the holder worse off or means nothing is left out", () => {
		expect(
			withPowers([
				{ id: 107, value: 0.5 },
				{ id: 54, value: 0.5 },
				{ id: 330, value: 7 },
			])
		).toEqual([]);
	});

	test("counts with the weapon's own stat, together within the limit", () => {
		// 1.5 of its own and the robot's 2.0 make 2.0, the limit: a third more.
		expect(withPowers([{ id: 2, value: 2 }])).toEqual(["+33% damage bonus"]);
		// Over the limit by itself: the robot's adds nothing.
		expect(
			withPowers([{ id: 2, value: 2 }], { attrs: [{ id: 2, value: 3 }] })
		).toEqual([]);
	});

	test("an Exotic also gives the robot's health, size and look", () => {
		const robot = { attrs: [], health: 132_000, scale: 5 };
		expect(heldStats(heavy({ robot, tier: "exotic" }))).toEqual([
			{ text: "Max health 10,000 (450 against players)", tone: "good" },
			{ text: "Body size 2× (1.25× against players)", tone: "plain" },
			{ text: "You look like a giant robot Heavy", tone: "plain" },
		]);
	});

	test("a small robot's Exotic never takes health away", () => {
		const robot = { attrs: [], health: 220, scale: 0.5 };
		expect(heldStats(heavy({ robot, tier: "exotic" }))).toEqual([
			{ text: "Body size 0.75×", tone: "plain" },
			{ text: "You look like a robot Heavy", tone: "plain" },
		]);
	});
});

describe("a robot the site drew (#2929)", () => {
	const named = { attrs: [], health: 5000, name: "Giant Heavy", scale: 1.75 };

	test("is named first, and on the 3D view of an Exotic", () => {
		const exotic = heavy({ robot: named, tier: "exotic" });
		expect(heldStats(exotic)[0]?.text).toBe("Robot: Giant Heavy");
		expect(weaponBody(exotic)?.name).toBe("Giant Heavy");
	});

	test("a robot that only makes the holder worse off has none to give", () => {
		expect(givesStats([{ id: 107, value: 0.5 }])).toBe(false);
		expect(givesStats([{ id: 107, value: 1.25 }])).toBe(true);
	});

	test("a plain robot has no body to give, a bigger or tougher one has", () => {
		expect(givesBody(6, { health: 300, scale: 1 })).toBe(false);
		expect(givesBody(6, { health: 60, scale: 0.75 })).toBe(false);
		expect(givesBody(6, { health: 900, scale: 1 })).toBe(true);
		expect(givesBody(6, { health: 300, scale: 1.5 })).toBe(true);
	});
});

describe("weaponBody", () => {
	const body = (scale: number, tier: HeldWeapon["tier"] = "exotic") =>
		weaponBody(heavy({ robot: { attrs: [], health: 5000, scale }, tier }));

	test("is the robot's size within the game's limits, and a giant's look", () => {
		expect(body(1)).toEqual({ giant: false, scale: 1 });
		expect(body(1.75)).toEqual({ giant: true, scale: 1.75 });
		expect(body(5)).toEqual({ giant: true, scale: 2 });
		expect(body(0.5)).toEqual({ giant: false, scale: 0.75 });
	});

	test("only an Exotic gives it", () => {
		expect(body(1.75, "mythic")).toBeNull();
		expect(body(1.75, "base")).toBeNull();
		expect(weaponBody(heavy({ robot: null, tier: "exotic" }))).toBeNull();
	});
});
