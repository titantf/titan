// Which challenges can count on the calling server (titantf/titan#812).
import { describe, expect, test } from "bun:test";
import { gameModeByName } from "@hype/contracts/game-modes";
import { gamemodeRuleMatches } from "@hype/contracts/law-fit";
import { MAX_GAME_CHALLENGES, TF_CLASSES } from "@hype/game-contract";

import {
	gameFit,
	isNarrow,
	type KeepRow,
	keepForServer,
	mapFit,
	serverModes,
} from "./game-fit";

const MVM = serverModes(["mvm"]);
const names = (tags: string[]) => serverModes(tags).map((m) => m.name);

describe("serverModes", () => {
	test("an MvM server also runs Attack on Teufort and Machine Attacks", () => {
		expect(names(["mvm"])).toEqual([
			"Attack on Teufort",
			"Machine Attacks",
			"MvM",
		]);
	});

	test("on a known map it runs one of the two sides (#1626)", () => {
		const on = (map: string) => serverModes(["mvm"], map).map((m) => m.name);
		expect(on("mvm_decoy")).toEqual(["Machine Attacks", "MvM"]);
		expect(on("koth_viaduct")).toEqual(["Attack on Teufort"]);
		// Other servers keep their mode on every map.
		expect(serverModes(["Jailbreak"], "mvm_decoy")).toHaveLength(1);
	});

	test("the Freak Fortress server also plays VS Saxton Hale (#7065)", () => {
		const both = ["Freak Fortress x10", "Official VS Saxton Hale"];
		const on = (map: string) =>
			serverModes(["freakfortress"], map).map((m) => m.name);
		expect(names(["freakfortress"])).toEqual(both);
		expect(on("vsh_2fortdesk_v8")).toEqual(both);
		expect(on("ff2_military")).toEqual(["Freak Fortress x10"]);
		expect(on("vsh_dr_test")).toEqual(["Freak Fortress x10"]);
	});

	test("a tag naming a mode is that mode; other tags name none", () => {
		expect(names(["Jailbreak", "new"])).toEqual(["Jailbreak"]);
		expect(names(["x1000"])).toEqual(["x1000"]);
		expect(names(["new", "constructor"])).toEqual([]);
		expect(names([])).toEqual([]);
	});
});

describe("gamemodeRuleMatches", () => {
	test("as the plugin reads it: * contains, # dropped, any case", () => {
		const aot = "Attack on Teufort";
		expect(gamemodeRuleMatches("*attack on teufort", aot)).toBe(true);
		expect(gamemodeRuleMatches("#MvM", "mvm")).toBe(true);
		expect(gamemodeRuleMatches("MvM", "MvM x10")).toBe(false);
		expect(gamemodeRuleMatches("*", "anything")).toBe(true);
		expect(gamemodeRuleMatches("paused", "MvM")).toBe(false);
	});
});

describe("gameFit", () => {
	const aot = { gamemodes: { any: ["*attack on teufort"] }, v: 1 as const };
	const plain = { v: 1 as const };

	test("Night of the Attack's Win Waves fits an MvM server", () => {
		expect(gameFit(aot, "win_wave", MVM)).toBe("here");
		expect(gameFit(aot, "complete_mission", MVM)).toBe("here");
	});

	test("a rule or code no mode of the server has never counts", () => {
		const jailbreak = { gamemodes: { any: ["Jailbreak"] }, v: 1 as const };
		expect(gameFit(jailbreak, "kill", MVM)).toBe("elsewhere");
		const paused = { gamemodes: { any: ["paused"] }, v: 1 as const };
		expect(gameFit(paused, "kill", MVM)).toBe("elsewhere");
		const notMvm = {
			gamemodes: { none: ["*attack on teufort", "MvM", "Machine Attacks"] },
			v: 1 as const,
		};
		expect(gameFit(notMvm, "kill", MVM)).toBe("elsewhere");
		// No mode rule, but Bowling's own objective: MvM servers have no pins.
		expect(gameFit(plain, "bowl_pin", MVM)).toBe("elsewhere");
		const onJailbreak = serverModes(["Jailbreak"]);
		expect(gameFit(aot, "win_wave", onJailbreak)).toBe("elsewhere");
	});

	test("boss tasks count on the Freak Fortress server (#7065)", () => {
		const fit = (wanted: string, map: string) =>
			gameFit(
				{ gamemodes: { any: [wanted] }, v: 1 },
				"kill",
				serverModes(["freakfortress"], map)
			);
		expect(fit("*freak fortress", "vsh_2fortdesk_v8")).toBe("here");
		expect(fit("*freak fortress", "ff2_military")).toBe("here");
		expect(fit("*vs saxton hale", "vsh_2fortdesk_v8")).toBe("here");
		expect(fit("*vs saxton hale", "ff2_military")).toBe("elsewhere");
	});

	test("no mode rule fits anywhere; an unknown server can't tell", () => {
		expect(gameFit(plain, "kill", MVM)).toBe("anywhere");
		expect(gameFit(aot, "win_wave", [])).toBe("anywhere");
		expect(gameFit(plain, "capture_flag", [])).toBe("anywhere");
	});

	test("special robots fit where they appear, a Legend anywhere (#1715)", () => {
		const jailbreak = serverModes(["Jailbreak"]);
		for (const kind of ["overclocked", "australium", "cursed"]) {
			const code = `destroy_${kind}`;
			expect(gameFit(plain, code, MVM)).toBe("anywhere");
			expect(gameFit(plain, code, serverModes(["x1000"]))).toBe("anywhere");
			expect(gameFit(plain, code, jailbreak)).toBe("elsewhere");
			expect(gameFit(plain, code, [])).toBe("anywhere");
		}
		expect(gameFit(plain, "destroy_legend_1", MVM)).toBe("anywhere");
		expect(gameFit(plain, "destroy_legend_1", jailbreak)).toBe("anywhere");
	});

	test("a task on MvM maps alone is an MvM task", () => {
		const ghost = {
			caseSensitive: false,
			match: "contains" as const,
			pattern: "mvm_ghost_town",
		};
		const ghostTown = { maps: { any: [ghost] }, v: 1 as const };
		expect(gameFit(ghostTown, "collect_soul", MVM)).toBe("here");
		const onJailbreak = serverModes(["Jailbreak"]);
		expect(gameFit(ghostTown, "kill", onJailbreak)).toBe("elsewhere");
	});
});

describe("isNarrow", () => {
	test("a class, map or kill type rule is narrow; a target rule is not", () => {
		const giants = {
			target: {
				giant: true,
				kind: "robot" as const,
				sameTeam: false,
				self: false,
			},
			v: 1 as const,
		};
		const ctf = {
			caseSensitive: false,
			match: "contains" as const,
			pattern: "ctf_",
		};
		expect(isNarrow({ v: 1 })).toBe(false);
		expect(isNarrow(giants)).toBe(false);
		expect(isNarrow({ self: { classes: ["pyro"] }, v: 1 })).toBe(true);
		expect(isNarrow({ maps: { any: [ctf] }, v: 1 })).toBe(true);
		expect(isNarrow({ killTypes: { any: [3] }, v: 1 })).toBe(true);
		expect(isNarrow({ maps: { any: [] }, self: {}, v: 1 })).toBe(false);
		expect(isNarrow({ self: { state: "alive" }, v: 1 })).toBe(false);
		// On the map its rule names, a map task is not narrow.
		expect(isNarrow({ maps: { any: [ctf] }, v: 1 }, true)).toBe(false);
	});
});

type Match = "contains" | "exact";
const rule = (pattern: string, match: Match = "contains") => ({
	caseSensitive: false,
	match,
	pattern,
});

describe("mapFit", () => {
	test("map rules read as the plugin reads them", () => {
		const ma = { maps: { any: [rule("mvm_ma_ep")] }, v: 1 as const };
		expect(mapFit(ma, "mvm_ma_ep12b2_3_v3")).toBe(true);
		expect(mapFit(ma, "MVM_MA_EP8")).toBe(true);
		expect(mapFit(ma, "mvm_hydro_a3")).toBe(false);
		// An exact rule may name a mission of the map.
		const decoy = {
			maps: { any: [rule("mvm_decoy_Ambush", "exact")] },
			v: 1 as const,
		};
		expect(mapFit(decoy, "mvm_decoy")).toBe(true);
		expect(mapFit(decoy, "mvm_coaltown")).toBe(false);
		const notCtf = { maps: { none: [rule("ctf_")] }, v: 1 as const };
		expect(mapFit(notCtf, "ctf_2fort")).toBe(false);
		expect(mapFit(notCtf, "pl_hoodoo_final")).toBe(null);
	});

	test("no map known or no map rule: the mode decides", () => {
		const ma = { maps: { any: [rule("mvm_ma_ep")] }, v: 1 as const };
		expect(mapFit(ma, "")).toBe(null);
		expect(mapFit({ v: 1 }, "mvm_ma_ep8")).toBe(null);
	});
});

describe("keepForServer", () => {
	type Row = KeepRow & { id: string };
	const task = (id: string, filter: unknown): Row => ({
		challenge: { filter, name: id },
		id,
		row: { pinned: false },
		set: { _id: `set-${id}` },
	});
	const byName = (a: Row, b: Row) => a.id.localeCompare(b.id);
	// Many tasks for other MvM missions, all named before the one that counts.
	const missions = Array.from({ length: 80 }, (_, i) => {
		const n = String(i).padStart(2, "0");
		return task(`a mission ${n}`, {
			maps: { any: [rule(`mvm_mission${n}`)] },
			v: 1,
		});
	});
	const maGiants = task("z giants in Machine Attacks", {
		maps: { any: [rule("mvm_ma_ep")] },
		target: { giant: true, kind: "robot", sameTeam: false, self: false },
		v: 1,
	});
	const kept = (map: string) =>
		keepForServer(
			[...missions, maGiants],
			new Map(),
			{ map, tags: ["mvm"] },
			byName,
			60
		).map((r) => r.id);

	test("a task for the map being played comes first", () => {
		expect(kept("mvm_ma_ep12b2_3_v3")).toContain(maGiants.id);
		expect(kept("mvm_mission70")[0]).toBe("a mission 70");
	});

	test("Attack on Teufort tasks give way on MvM maps and lead on theirs (#1626)", () => {
		const aot = Array.from({ length: 60 }, (_, i) =>
			task(`b aot ${i}`, {
				gamemodes: { any: ["*attack on teufort"] },
				self: { classes: ["heavy"] },
				v: 1,
			})
		);
		const mvm = Array.from({ length: 60 }, (_, i) =>
			task(`a mvm ${i}`, { gamemodes: { any: ["MvM"] }, v: 1 })
		);
		const keptOn = (map: string) =>
			keepForServer(
				[...mvm, ...aot],
				new Map(),
				{ map, tags: ["mvm"] },
				byName,
				60
			);
		expect(keptOn("koth_viaduct").every((r) => aot.includes(r))).toBe(true);
		expect(keptOn("mvm_decoy").every((r) => mvm.includes(r))).toBe(true);
	});

	test("every task that counts on an Attack on Teufort map is sent (#1626)", () => {
		const gamemodes = { any: ["*attack on teufort"] };
		// Seven steps in each pack: two for every class, then one per class.
		const pack = (set: string, filter: object) =>
			Array.from({ length: 7 }, (_, i) => ({
				...task(`${set} ${i}`, { gamemodes, v: 1, ...filter }),
				set: { _id: set },
			}));
		const count = [
			...pack("night of the attack", {}),
			...pack("koth", { maps: { any: [rule("koth_")] } }),
			...TF_CLASSES.flatMap((cls) => pack(cls, { self: { classes: [cls] } })),
		];
		const anywhere = Array.from({ length: 80 }, (_, i) =>
			task(`a plain ${i}`, { v: 1 })
		);
		const sent = keepForServer(
			[...missions, ...anywhere, ...count],
			new Map(),
			{ map: "koth_viaduct", tags: ["mvm"] },
			byName,
			MAX_GAME_CHALLENGES
		);
		expect(count).toHaveLength(77);
		expect(count.filter((r) => !sent.includes(r))).toEqual([]);
	});

	test("the New Year show contract always has a place (#1684)", () => {
		const show = task("z show", { v: 1 });
		show.challenge.lawModuleId = "show";
		const inMode = Array.from({ length: MAX_GAME_CHALLENGES }, (_, i) =>
			task(`a mvm ${i}`, { gamemodes: { any: ["MvM"] }, v: 1 })
		);
		const sent = keepForServer(
			[...inMode, show],
			new Map([["show", "newyear_show"]]),
			{ map: "mvm_decoy", tags: ["mvm"] },
			byName,
			MAX_GAME_CHALLENGES
		);
		expect(sent).toHaveLength(MAX_GAME_CHALLENGES);
		expect(sent).toContain(show);
	});

	test("modes of the map win over the tags (#1977)", () => {
		const inMode = (name: string) =>
			task(name, { gamemodes: { any: [name] }, v: 1 });
		const dodgeball = inMode("Dodgeball");
		const deathrun = inMode("Deathrun");
		const keptIn = (...modes: string[]) =>
			keepForServer(
				[dodgeball, deathrun],
				new Map(),
				{
					map: "tfdb_octagon",
					modes: modes.flatMap((name) => gameModeByName(name) ?? []),
					tags: ["x1000"],
				},
				byName,
				1
			);
		expect(keptIn("Dodgeball")).toEqual([dodgeball]);
		expect(keptIn("Deathrun")).toEqual([deathrun]);
	});

	test("with no map known the order is the mode order", () => {
		expect(kept("")).not.toContain(maGiants.id);
	});
});
