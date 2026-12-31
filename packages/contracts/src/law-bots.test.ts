import { describe, expect, test } from "bun:test";

import {
	type BotLaw,
	botTask,
	isPlayersOnly,
	toldTask,
	withoutRobotModes,
} from "./law-bots";

const read = (module: string, text: string, filter: BotLaw = {}) =>
	botTask({ filter, module, text });

const ROBOT_RULES = ["*MvM*", "*Machine Attacks*", "*Attack on Teufort*"];
const PLAYERS_ONLY: BotLaw = {
	gamemodes: { none: ROBOT_RULES },
	target: { kind: "human", sameTeam: false, self: false },
};

describe("who counts in elimination tasks (titantf/titan#1607)", () => {
	test("a rule without a target kind counts real players only", () => {
		expect(read("kill", "Explosive Weapon Eliminations")).toEqual({
			filter: PLAYERS_ONLY,
			text: "Explosive Weapon Eliminations (real players)",
		});
		expect(read("damage", "Deal 500 damage.").text).toBe(
			"Deal 500 damage (real players)."
		);
	});

	test("a weapon in the text is no target", () => {
		expect(read("kill", "Rocket Launcher Eliminations")).toEqual({
			filter: PLAYERS_ONLY,
			text: "Rocket Launcher Eliminations (real players)",
		});
	});

	test("everything done to an enemy follows it", () => {
		for (const module of [
			"assist",
			"assist_sentry",
			"capture_block",
			"destroy_building",
			"dominate",
			"kill_sentry",
			"outlive",
			"sap_building",
			"stomp",
		]) {
			expect(read(module, "Task").filter).toEqual(PLAYERS_ONLY);
		}
		expect(read("destroy_building", "Destroy Buildings").text).toBe(
			"Destroy Buildings (of real players)"
		);
	});

	test("the rest of the rule stays, and the stored one is not touched", () => {
		const filter = {
			gamemodes: { none: ["Zombie Mod"] },
			self: { classes: ["scout"] },
			target: { classes: ["medic"], self: false },
		};
		expect(read("kill", "Kill 25 medics", filter).filter).toEqual({
			gamemodes: { none: ["Zombie Mod", ...ROBOT_RULES] },
			self: { classes: ["scout"] },
			target: {
				classes: ["medic"],
				kind: "human",
				sameTeam: false,
				self: false,
			},
		} as BotLaw);
		expect(filter.gamemodes.none).toEqual(["Zombie Mod"]);
	});

	test("reading it twice changes nothing more", () => {
		const once = read("kill", "Eliminate 20 Players");
		expect(once.text).toBe("Eliminate 20 Real Players");
		expect(read("kill", once.text, once.filter)).toEqual(once);
	});

	test("a task about robots counts them, in their modes only", () => {
		const robots: BotLaw = { target: { kind: "robot" } };
		const placed = { gamemodes: { any: ROBOT_RULES } };
		expect(read("kill", "Get Eliminations", robots)).toEqual({
			filter: { ...robots, ...placed },
			text: "Get Eliminations",
		});
		expect(read("damage", "Damage Robots")).toEqual({
			filter: placed,
			text: "Damage Robots",
		});
	});

	test("a robot task that names its place keeps its whole rule", () => {
		const mode: BotLaw = { gamemodes: { any: ["Machine Attacks"] } };
		expect(read("assist", "Get assists", mode).filter).toBe(mode);
		const map: BotLaw = { maps: { any: [{ pattern: "mvm_ghost_town" }] } };
		expect(read("kill", "Get kills", map)).toEqual({
			filter: map,
			text: "Get kills",
		});
		const giant: BotLaw = {
			gamemodes: { any: ["MvM"] },
			target: { giant: true },
		};
		expect(read("kill", "Get kills", giant).filter).toBe(giant);
	});

	test("a rule for MvM and another mode counts players in the other", () => {
		const filter: BotLaw = { gamemodes: { any: ["MvM", "Payload"] } };
		expect(read("kill", "Get kills", filter).filter.gamemodes).toEqual({
			any: ["MvM", "Payload"],
			none: ROBOT_RULES,
		});
	});

	test("bots count in Zombie Mod, where they fill both sides (#5206)", () => {
		const everybody = { sameTeam: false, self: false };
		for (const mode of ["Zombie Mod", "zombie mod", "*zombie mod"]) {
			const filter: BotLaw = { gamemodes: { any: [mode] } };
			const once = read("kill", "Get 200 kills in Zombie Mod.", filter);
			expect(once).toEqual({
				filter: { ...filter, target: everybody },
				text: "Get 200 kills in Zombie Mod.",
			});
			expect(read("kill", once.text, once.filter)).toEqual(once);
		}
		const zombies = {
			gamemodes: { any: ["*zombie mod"] },
			target: { ...everybody, teams: ["red"] },
		};
		expect(read("damage", "Damage Zombies", zombies).filter).toEqual(zombies);
		const mode: BotLaw = { gamemodes: { any: ["Zombie Mod"] } };
		expect(read("assist", "Get assists", mode).text).toBe(
			"Get assists (bots count)"
		);
	});

	test("a rule that is not for Zombie Mod alone counts real players", () => {
		const modes: BotLaw = { gamemodes: { any: ["Zombie Mod", "Payload"] } };
		expect(read("kill", "Get kills", modes).filter.target?.kind).toBe("human");
		const people: BotLaw = {
			gamemodes: { any: ["Zombie Mod"] },
			target: { kind: "human" },
		};
		expect(read("kill", "Get kills", people)).toMatchObject({
			filter: { target: { kind: "human" } },
			text: "Get kills (real players)",
		});
	});

	test("what is not done to an enemy stays as it is", () => {
		const team: BotLaw = { target: { sameTeam: true } };
		expect(read("kill", "Place Top 3", team).filter).toBe(team);
		const none: BotLaw = {};
		expect(read("heal", "Heal players", none)).toEqual({
			filter: none,
			text: "Heal players",
		});
		const dodgeball: BotLaw = { gamemodes: { any: ["Dodgeball"] } };
		expect(read("deflect", "Deflect Rockets", dodgeball).filter).toBe(
			dodgeball
		);
	});

	test("missions and community goals keep their rule and say who counts", () => {
		const told = (text: string, filter: BotLaw) =>
			toldTask({ filter, module: "kill", text });
		expect(told("Eliminate Enemies", {})).toBe(
			"Eliminate Enemies (bots count)"
		);
		expect(told("Eliminate Enemies", { target: { kind: "human" } })).toBe(
			"Eliminate Enemies (real players)"
		);
		expect(told("Destroy Robots", { target: { kind: "robot" } })).toBe(
			"Destroy Robots"
		);
	});

	test("a note that does not fit the game's text is left out", () => {
		const task = { filter: {}, module: "kill", text: "Get kills" };
		expect(botTask({ ...task, max: 24 }).text).toBe("Get kills (real players)");
		expect(botTask({ ...task, max: 23 }).text).toBe("Get kills");
	});

	test("the words leave out the modes the rule adds", () => {
		expect(isPlayersOnly(PLAYERS_ONLY)).toBe(true);
		expect(isPlayersOnly({ target: { kind: "human" } })).toBe(false);
		expect(withoutRobotModes(PLAYERS_ONLY).gamemodes?.none).toEqual([]);
	});
});
