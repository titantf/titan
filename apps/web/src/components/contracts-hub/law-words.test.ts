import { describe, expect, test } from "bun:test";

import { ruleNotes } from "./law-notes";
import { describeRule, weaponName } from "./law-words";
import type { LawFilter, LawRule } from "./types";

const rule = (
	module: string,
	filter: LawFilter | null = null,
	extra: Partial<LawRule> = {}
): LawRule => ({
	filter,
	module,
	moduleClass: "count",
	moduleDescription: "",
	...extra,
});

describe("describeRule", () => {
	test("writes the sentence from module, target and actor", () => {
		const words = describeRule(
			rule("kill", {
				self: { classes: ["soldier"] },
				target: { classes: ["medic"] },
			}),
			25
		);
		expect(words.sentence).toBe("Kill 25 Medics as Soldier");
		expect(words.classes).toEqual(["soldier"]);
		expect(words.counted).toEqual([
			"Adds 1 each time it happens.",
			"You play Soldier.",
			"The target is a Medic.",
		]);
	});

	test("one is singular, large numbers get separators", () => {
		expect(describeRule(rule("kill"), 1).sentence).toBe("Kill 1 enemy");
		expect(describeRule(rule("capture_point"), 4).sentence).toBe(
			"Capture 4 control points"
		);
		expect(
			describeRule(rule("damage", null, { moduleClass: "amount" }), 20_000)
				.sentence
		).toBe("Deal 20,000 damage to enemies");
	});

	test("robots, teammates and several classes", () => {
		expect(
			describeRule(rule("kill", { target: { kind: "robot" } }), 300).sentence
		).toBe("Kill 300 robots");
		expect(
			describeRule(rule("kill", { target: { classes: ["sniper", "spy"] } }), 10)
				.sentence
		).toBe("Kill 10 Snipers or Spies");
		expect(
			describeRule(
				rule("kill_crit", {
					self: {
						classes: ["soldier", "demoman"],
						weaponClasses: { any: ["tf_weapon_rocketlauncher"] },
					},
				}),
				5
			).sentence
		).toBe(
			"Kill 5 enemies with critical hits as Soldier or Demoman with the Rocket Launcher"
		);
	});

	test("an unknown module falls back to its public description", () => {
		const words = describeRule(
			rule("collect_soul", null, {
				moduleClass: "amount",
				moduleDescription: "Collect souls",
			}),
			500
		);
		expect(words.sentence).toBe("Collect souls: 500 points");
		expect(describeRule(rule("pumpkin_grab"), 3).sentence).toBe(
			"pumpkin_grab: 3 times"
		);
	});
});

describe("ruleNotes", () => {
	test("maps and modes", () => {
		expect(
			ruleNotes({
				gamemodes: { none: ["mvm"] },
				maps: {
					any: [
						{ match: "contains", pattern: "pl_" },
						{ match: "exact", pattern: "cp_dustbowl" },
					],
				},
			})
		).toEqual(["Payload maps or cp_dustbowl", "Not in Mvm"]);
		expect(
			ruleNotes({
				maps: { any: [{ match: "contains", pattern: "mvm_", wave: 3 }] },
			})
		).toEqual(["Mann vs. Machine maps, wave 3"]);
	});

	test("a streak counts the event that goes past the number", () => {
		expect(ruleNotes({ streak: { kind: "onelife", max: 3 } })).toEqual([
			"Counts once for every 4 in one life",
		]);
		expect(ruleNotes({ timer: { count: 1, seconds: 10 } })).toEqual([
			"Counts once for every 2 within 10 s",
		]);
	});

	test("player counts, kill types and conditions", () => {
		expect(
			ruleNotes({
				counts: { total: { op: "gte", value: 12 } },
				killTypes: { any: [1] },
				self: { conditions: { all: [81] } },
			})
		).toEqual([
			"At least 12 players on the server",
			"While blast jumping",
			"Kill type: headshot",
		]);
	});

	test("no filter, no notes", () => {
		expect(ruleNotes(null)).toEqual([]);
	});
});

describe("weaponName", () => {
	test("known and unknown weapon classes", () => {
		expect(weaponName("tf_weapon_sniperrifle")).toBe("Sniper Rifle");
		expect(weaponName("tf_weapon_laser_pointer")).toBe("laser pointer");
	});
});
