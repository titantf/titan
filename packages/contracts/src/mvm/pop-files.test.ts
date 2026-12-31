// The community's missions through the Mission Maker (#919, #1618): opened
// and exported, each still tells the game the same. The second folder is the
// one with Rafmod's features.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { type KvNode, parseKv } from "./keyvalues";
import type { Mission } from "./mission";
import { exportPop, RAFMOD_NOTE } from "./pop-export";
import { importPop } from "./pop-import";

const FOLDERS = ["population-community", "potato-memes/scripts/population"];

/** Keys the game keeps one value of, the last. */
const ONE_VALUE = new Set(
	`BeginAtWave BehaviorModifiers Class ClassIcon CooldownTime DesiredCount
	Health InitialCooldown MaxActive Name Objective RespawnWaveTime
	RunForThisManyWaves Scale Skill Skin SpawnCount Speed StartingCurrency
	StartingPathTrackNode Support TotalCount TotalCurrency WaitBeforeStarting
	WaitBetweenSpawns WaitForAllDead WaitForAllSpawned WaitWhenDone
	WeaponRestrictions`
		.toLowerCase()
		.split(/\s+/)
);

/** Keys whose order says nothing, or is put right (squads that wait, below). */
const ANY_ORDER = new Set(["attributes", "mission", "wavespawn"]);

const OFF = new Set(["", "0", "false", "no"]);
const ON_OFF = new Set([
	"advanced",
	"checkpoint",
	"fixedrespawnwavetime",
	"support",
]);

/** A value as the game reads it. */
function gameValue(key: string, value: string): string {
	const text = value.trim().toLowerCase();
	if (key === "class" && text === "heavy") {
		return "heavyweapons";
	}
	return ON_OFF.has(key) && !OFF.has(text) && text !== "limited" ? "on" : text;
}

/**
 * What a block tells the game: the order between different keys does not
 * count, the order of the same key does.
 */
function meaning(nodes: readonly KvNode[]): string {
	const keys = new Map<string, string[]>();
	for (const { key, value, when = "" } of nodes) {
		const name = key.trim().toLowerCase();
		const said = Array.isArray(value)
			? `{${meaning(value)}}`
			: JSON.stringify(gameValue(name, value));
		const text = `${said}${when}`;
		const isDefault =
			(name === "templates" && text === "{}") ||
			(name === "canbotsattackwhileinspawnroom" && text === '"yes"');
		if (!isDefault) {
			keys.set(
				name,
				ONE_VALUE.has(name) ? [text] : [...(keys.get(name) ?? []), text]
			);
		}
	}
	return [...keys]
		.sort(([a], [b]) => (a < b ? -1 : 1))
		.map(([key, values]) => {
			const sorted = ANY_ORDER.has(key) ? values.toSorted() : values;
			return `${key} ${sorted.join(" ")}`;
		})
		.join("\n");
}

/** Every comment of a key and of those inside it. */
function notesIn(nodes: readonly KvNode[]): string[] {
	return nodes.flatMap(({ note, value }) => [
		...(note?.above ?? []),
		...(note?.end ?? []),
		note?.beside ?? "",
		note?.closed ?? "",
		...(Array.isArray(value) ? notesIn(value) : []),
	]);
}

/** The files a mission reads first and what its own block says. */
function saidBy(pop: string): {
	bases: string[];
	notes: string[];
	said: string[];
} {
	const parsed = parseKv(pop, { mend: true });
	if (!parsed.ok) {
		throw new Error(parsed.error);
	}
	const { bases, head, nodes, tail } = parsed.file;
	const schedule = nodes.find(({ value }) => Array.isArray(value));
	const block = schedule?.value;
	const notes = [...head, ...notesIn(schedule ? [schedule] : []), ...tail];
	return {
		bases,
		notes: notes
			.map((line) => line.trim())
			.filter((line) => line && !line.endsWith("titan.tf Mission Maker."))
			.toSorted(),
		said: (Array.isArray(block) ? meaning(block) : "").split("\n"),
	};
}

function read(pop: string): Mission | null {
	const result = importPop(pop, { map: "mvm_decoy" });
	return result.ok ? result.mission : null;
}

/** The first line that is not the same after a round trip. */
function changed(pop: string, mission: Mission): string | null {
	const before = saidBy(pop);
	const after = saidBy(exportPop(mission));
	if (before.bases.join() !== after.bases.join()) {
		return "its #base files";
	}
	if (before.notes.join("\n") !== after.notes.join("\n")) {
		const lost = before.notes.find((line) => !after.notes.includes(line));
		return `its comments, such as ${lost}`;
	}
	const at = before.said.findIndex((line, i) => line !== after.said[i]);
	if (at < 0 && before.said.length === after.said.length) {
		return null;
	}
	const was = before.said[at] ?? "";
	const is = after.said[at] ?? "";
	let from = 0;
	while (from < was.length && was[from] === is[from]) {
		from += 1;
	}
	const near = (line: string) => line.slice(Math.max(0, from - 40), from + 40);
	return `${near(was)} became ${near(is)}`;
}

describe.each(FOLDERS)("the community's missions in %s", (folder) => {
	const path = join(import.meta.dir, "../../../../game/custom/mvm", folder);
	const files = readdirSync(path).filter((name) => name.endsWith(".pop"));

	test("say the same after opening and exporting", () => {
		const opened: string[] = [];
		const wrong: string[] = [];
		for (const file of files) {
			const pop = readFileSync(join(path, file), "utf8");
			const mission = read(pop);
			if (mission) {
				opened.push(file);
				const change = changed(pop, mission);
				if (change) {
					wrong.push(`${file}: ${change}`);
				}
				const out = exportPop(mission);
				const again = read(out);
				if (!again || exportPop(again) !== out) {
					wrong.push(`${file}: a second export`);
				}
				if (
					out.startsWith(RAFMOD_NOTE) !== mission.needsRafmod ||
					again?.needsRafmod !== mission.needsRafmod
				) {
					wrong.push(`${file}: its Rafmod line`);
				}
			}
		}
		expect(wrong).toEqual([]);
		// A few have a quote that never closes; the import says on which line.
		expect(opened.length).toBeGreaterThan(files.length * 0.98);
	}, 120_000);
});

describe("what the game reads when a key stands twice", () => {
	const missionOf = (body: string) => {
		const mission = read(`WaveSchedule { ${body} }`);
		if (!mission) {
			throw new Error("The mission does not open");
		}
		return mission;
	};
	const squadOf = (body: string) =>
		missionOf(`Wave { WaveSpawn { ${body} } }`).waves[0]?.spawns[0];
	const squadBack = (body: string) =>
		read(exportPop(missionOf(`Wave { WaveSpawn { ${body} } }`)))?.waves[0]
			?.spawns[0];

	test("a squad stands after the ones it waits for", () => {
		const namesIn = (squads: string[]) => {
			const body = squads.map((lines) => `WaveSpawn { ${lines} }`).join(" ");
			const out = exportPop(missionOf(`Wave { ${body} }`));
			expect(exportPop(read(out) ?? missionOf(""))).toBe(out);
			return read(out)?.waves[0]?.spawns.map(({ name }) => name);
		};
		expect(
			namesIn([
				"Name boss WaitForAllDead Guards",
				"Name scouts",
				"Name guards WaitForAllDead scouts",
				"Name late",
				"Name guards",
			])
		).toEqual(["scouts", "guards", "late", "guards", "boss"]);
		// Nothing to put right, or nothing that can be.
		for (const squads of [
			["Name b WaitForAllSpawned a", "Name a", "Name c WaitForAllDead a"],
			["Name a WaitForAllDead b", "Name b WaitForAllDead a", "Name c"],
		]) {
			expect(namesIn(squads)?.toSorted()).toEqual(["a", "b", "c"]);
		}
		expect(namesIn(["Name b", "Name a WaitForAllDead gone"])).toEqual([
			"b",
			"a",
		]);
	});

	test("the last robot is the one that comes", () => {
		const two = "TFBot { Class Scout } TFBot { Class Pyro }";
		for (const squad of [squadOf(two), squadBack(two)]) {
			expect(squad?.spawner).toMatchObject({ botClass: "Pyro" });
			expect(squad?.extra).toEqual([
				{ key: "TFBot", value: [{ key: "Class", value: "Scout" }] },
			]);
		}
	});

	test("the first template is the one it takes", () => {
		expect(
			squadBack("TFBot { Template T_One Template T_Two }")?.spawner
		).toMatchObject({
			extra: [{ key: "Template", value: "T_Two" }],
			template: "T_One",
		});
	});

	test("a wait after death is not lost to a plain wait", () => {
		expect(
			squadBack("WaitBetweenSpawnsAfterDeath 5 WaitBetweenSpawns 9")
		).toMatchObject({ afterDeath: true, waitBetweenSpawns: "5" });
	});

	test("a blank Where stays, for spawn points without a name", () => {
		expect(squadBack('Where "" Where spawnbot')).toMatchObject({
			extra: [{ key: "Where", value: "" }],
			where: ["spawnbot"],
		});
	});

	test("the first Templates block stays the first", () => {
		const mission = missionOf("Templates { A { } } Templates { B { } }");
		const out = exportPop(mission);
		expect(out.indexOf("A\n")).toBeLessThan(out.indexOf("B\n"));
	});

	test("robots attack from their spawn unless it says no", () => {
		const attack = (value: string) =>
			missionOf(`CanBotsAttackWhileInSpawnRoom ${value}`).canBotsAttackInSpawn;
		expect(["No", "false", "0", "yes"].map(attack)).toEqual([
			false,
			false,
			true,
			true,
		]);
	});
});
