import { describe, expect, test } from "bun:test";
import { botTask } from "@hype/contracts/law-bots";
import { WINTER_MAPS } from "@hype/contracts/law-notes";

import { mapLabel, modeLabel, ruleNotes } from "./law-notes";
import { contractWords, describeRule, weaponName } from "./law-words";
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
		expect(words.sentence).toBe("Kill 25 Medics as Soldier (bots count)");
		expect(words.classes).toEqual(["soldier"]);
		expect(words.counted).toEqual([
			"Adds 1 each time it happens.",
			"You play Soldier.",
			"The target is a Medic.",
			"Bots count too.",
		]);
	});

	test("one is singular, large numbers get separators", () => {
		expect(describeRule(rule("kill"), 1).sentence).toBe(
			"Kill 1 enemy (bots count)"
		);
		expect(describeRule(rule("capture_point"), 4).sentence).toBe(
			"Capture 4 control points"
		);
		expect(describeRule(rule("destroy_cursed"), 5).sentence).toContain(
			"Destroy 5 Cursed robots"
		);
		expect(describeRule(rule("destroy_legend_4"), 1).sentence).toContain(
			"Help destroy Legend IV"
		);
		expect(
			describeRule(rule("damage", null, { moduleClass: "amount" }), 20_000)
				.sentence
		).toBe("Deal 20,000 damage to enemies (bots count)");
	});

	test("rounds, minutes and damage taken read as a sentence (#5971)", () => {
		expect(describeRule(rule("win_round"), 5).sentence).toBe("Win 5 rounds");
		expect(describeRule(rule("play_time"), 30).sentence).toBe(
			"Play for 30 minutes"
		);
		const human = { target: { kind: "human" as const } };
		expect(describeRule(rule("absorb_damage", human), 2500).sentence).toBe(
			"Take 2,500 damage from real players"
		);
	});

	test("robots, teammates and several classes", () => {
		expect(
			describeRule(rule("kill", { target: { kind: "robot" } }), 300).sentence
		).toBe("Kill 300 robots");
		expect(
			describeRule(rule("kill", { target: { classes: ["sniper", "spy"] } }), 10)
				.sentence
		).toBe("Kill 10 Snipers or Spies (bots count)");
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
			"Kill 5 enemies with critical hits as Soldier or Demoman with the Rocket Launcher (bots count)"
		);
	});

	test("a rule for real players says bots don't count (#1607)", () => {
		const words = describeRule(rule("kill", { target: { kind: "human" } }), 20);
		expect(words.sentence).toBe("Kill 20 real players");
		expect(words.counted).toEqual([
			"Adds 1 each time it happens.",
			"The target is a real player.",
			"Bots don't count.",
		]);
	});

	test("the players-only rule says where nothing counts (#1607)", () => {
		const { filter } = botTask({
			filter: {} as LawFilter,
			module: "assist",
			text: "Get assists",
		});
		const words = describeRule(rule("assist", filter), 10);
		expect(words.sentence).toEndWith("(real players)");
		expect(words.notes).toEqual([]);
		expect(words.counted.at(-1)).toBe(
			"Bots don't count, and nothing counts in MvM, Machine Attacks or Attack on Teufort."
		);
	});

	test("outlive names the modes it counts in, unless the rule does (#1491)", () => {
		const open = describeRule(rule("outlive"), 20);
		expect(open.sentence).toBe("Outlive 20 enemies (bots count)");
		expect(open.notes).toHaveLength(1);
		expect(open.notes[0]).toStartWith("Modes without respawns: ");
		expect(open.notes[0]).toContain("Deathrun");
		expect(open.notes[0]).not.toContain("MvM");
		const named = rule("outlive", { gamemodes: { any: ["Deathrun"] } });
		expect(describeRule(named, 1).notes).toEqual(ruleNotes(named.filter));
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
		).toEqual(["Payload maps or Dustbowl", "Not in MvM"]);
		expect(
			ruleNotes({
				maps: { any: [{ match: "contains", pattern: "mvm_", wave: 3 }] },
			})
		).toEqual(["Mann vs. Machine maps, wave 3"]);
		expect(
			ruleNotes({
				maps: { any: [{ match: "contains", pattern: "mvm_ma_ep10b_" }] },
			})
		).toEqual(["On Machine Attacks Episode 10B"]);
	});

	test("the winter map rules read as one kind of map (#2000)", () => {
		const winter = WINTER_MAPS.map((pattern) => ({
			match: "contains" as const,
			pattern,
		}));
		expect(ruleNotes({ maps: { any: winter } })).toEqual([
			"Christmas and winter maps",
		]);
		expect(ruleNotes({ maps: { any: winter.slice(0, 1) } })).toEqual([
			"Snow maps",
		]);
	});

	test("maps and modes read as players say them, not as file names", () => {
		const names: Record<string, string> = {
			bowl_alley: "Bowl Alley",
			cp_orange_x_7: "Orange X7",
			hightower: "Hightower maps",
			mvm_adventure_of_30wave_ep1: "Adventure of 30 Wave Episode 1",
			mvm_ghost_town: "Ghost Town",
			mvm_ma_ep: "Machine Attacks maps",
			mvm_ma_ep12b1_: "Machine Attacks Episode 12B1",
			mvm_skullcove_ultimate: "Skullcove Ultimate",
			mvm_yiresa_: "Yiresa",
			mvm_yiresa_rc1_adv_Mechanized_Mayhem: "Yiresa Advanced Mechanized Mayhem",
			orange: "Orange maps",
			plr_2xhighertower: "2X Highertower",
			vsh_: "VS Saxton Hale maps",
		};
		for (const [pattern, name] of Object.entries(names)) {
			expect(mapLabel(pattern)).toBe(name);
		}
		expect(modeLabel("*mvm")).toBe("MvM");
		expect(modeLabel("*vs saxton hale")).toBe("VS Saxton Hale");
		expect(modeLabel("Attack on Teufort")).toBe("Attack on Teufort");
	});

	test("a rule for any mode has no mode line, a real mode keeps it", () => {
		expect(ruleNotes({ gamemodes: { any: ["*"] } })).toEqual([]);
		expect(ruleNotes({ gamemodes: { any: ["*mvm*", "*"] } })).toEqual([]);
		expect(ruleNotes({ gamemodes: { any: ["*mvm*"] } })).toEqual(["Mode: MvM"]);
	});

	test("a streak counts the event that goes past the number", () => {
		expect(ruleNotes({ streak: { kind: "onelife", max: 3 } })).toEqual([
			"Counts once for every 4 in one life",
		]);
		expect(ruleNotes({ timer: { count: 1, seconds: 10 } })).toEqual([
			"Counts once for every 2 within 10 s",
		]);
	});

	test("a mission time limit in minutes, or seconds when uneven", () => {
		expect(ruleNotes({ maxDuration: 1200 })).toEqual([
			"Within 20 min of the first wave starting",
		]);
		expect(ruleNotes({ maxDuration: 90 })).toEqual([
			"Within 90 s of the first wave starting",
		]);
	});

	test("a map file reads as the map's name, in a rule and in a text", () => {
		const on = (pattern: string) =>
			ruleNotes({ maps: { any: [{ match: "exact", pattern }] } });
		expect(on("mvm_decoy_Ambush")).toEqual(["On Decoy Ambush"]);
		expect(on("mvm_ma_ep10b_3_v4")).toEqual(["On Machine Attacks Episode 10B"]);
		expect(contractWords("on mvm_skullcove_ultimate")).toBe(
			"on Skullcove Ultimate"
		);
		expect(contractWords("Map: mvm_decoy | Mission: Ambush")).toBe(
			"Map: Decoy | Mission: Ambush"
		);
		expect(contractWords("Win on koth_ maps")).toBe("Win on koth_ maps");
	});

	test("critical hits only", () => {
		expect(ruleNotes({ crit: true })).toEqual(["Critical hits only"]);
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

	test("a map, a team, a named target and players alive", () => {
		expect(
			ruleNotes({
				maps: { any: [{ match: "exact", pattern: "mvm_rottenburg", wave: 2 }] },
				placement: { alive: 1, scope: "my" },
				self: { teams: ["red"] },
				target: {
					name: { caseSensitive: false, match: "contains", value: "Tank" },
				},
			})
		).toEqual([
			"On Rottenburg, wave 2",
			"Exactly 1 player alive on your team",
			"Playing on RED",
			'Target name has "Tank"',
		]);
		expect(
			ruleNotes({
				placement: { alive: 3, scope: "all" },
				target: {
					name: { caseSensitive: true, match: "exact", value: "Hale" },
				},
			})
		).toEqual(["Exactly 3 players alive", 'Target named "Hale"']);
	});

	test("a target by its model and size (#358)", () => {
		expect(
			ruleNotes({
				target: {
					model: {
						caseSensitive: false,
						match: "contains",
						value: "bot_soldier_boss",
					},
					modelScale: { op: "gte", value: 1.5 },
				},
			})
		).toEqual([
			'Target model has "bot_soldier_boss"',
			"Target is at least 1.5x normal size",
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
