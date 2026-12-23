// Mission list generator (`bun run game:missions`): names, difficulties and
// wave counts follow titan-mvm/catalog.sp, and the committed list is up to date.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	isPoolMap,
	isPoolMission,
	POOL_OFF_MISSIONS_MAX,
} from "../../packages/contracts/src/staff-map-pools";
import {
	ARCHIVE_JSON_PATH,
	ARCHIVE_PATH,
	buildArchive,
} from "./archive-missions";
import {
	buildMissions,
	countWaves,
	describePopfile,
	MISSIONS_PATH,
	mapOfPopfile,
	PULLED_PATH,
	readPulled,
	renderMissions,
	tierOf,
} from "./gen-missions";

/** The marks between the fields and the missions of a row. */
const SEPARATOR = /[|;]/u;

describe("popfile names", () => {
	test("difficulty words", () => {
		expect(
			["adv", "exp2", "int", "easy", "666", "boss", "12"].map(tierOf)
		).toEqual([
			"advanced",
			"expert",
			"intermediate",
			"normal",
			"666",
			"other",
			"other",
		]);
	});

	test("label and difficulty", () => {
		expect(describePopfile("mvm_alps", "mvm_alps")).toEqual({
			label: "Default mission",
			tier: "other",
		});
		expect(describePopfile("mvm_alps", "mvm_alps_exp_last_stand")).toEqual({
			label: "Last Stand",
			tier: "expert",
		});
		expect(describePopfile("mvm_alps", "mvm_alps_advanced2")).toEqual({
			label: "Advanced 2",
			tier: "advanced",
		});
	});

	test("belong to the longest map name they start with", () => {
		const maps = ["mvm_alps", "mvm_alps_b2", "mvm_alpsville"];
		expect(mapOfPopfile(maps, "mvm_alps_b2_adv")).toBe("mvm_alps_b2");
		expect(mapOfPopfile(maps, "MVM_Alps_adv")).toBe("mvm_alps");
		expect(mapOfPopfile(maps, "mvm_alp_adv")).toBeNull();
	});
});

test("waves are the Wave blocks right below the root", () => {
	expect(
		countWaves(`#base robot_standard.pop
WaveSchedule
{
	Templates { Wave { } }
	// Wave { }
	Wave
	{
		WaveSpawn { Name "Wave { not a block }" }
	}
	"wave" { }
}`)
	).toBe(2);
});

test("pulled missions: a name per line, comments and case ignored", () => {
	expect(
		readPulled("// why\nMVM_Alps_adv // hangs\n\n  mvm_alps_exp  \r\n")
	).toEqual(new Set(["mvm_alps_adv", "mvm_alps_exp"]));
});

test("server-only missions: not a pulled one, nor one the repo has", () => {
	const mission = { label: "A", tier: "advanced", waves: 3 } as const;
	const repo = new Map([["mvm_a", [{ ...mission, name: "mvm_a_adv_one" }]]]);
	const text =
		"// why\nMVM_A_adv_one mvm_a 3\nmvm_a_exp_two mvm_a 5\nmvm_a_adv_off mvm_a 1\n";
	expect(buildArchive(text, repo, new Set(["mvm_a_adv_off"]))).toEqual(
		new Map([
			[
				"mvm_a",
				[{ label: "Two", name: "mvm_a_exp_two", tier: "expert", waves: 5 }],
			],
		])
	);
	expect(() => buildArchive("mvm_b_adv mvm_a 1", repo, new Set())).toThrow(
		"not a mission of mvm_a"
	);
});

describe("the committed list", () => {
	const missions = buildMissions();
	const root = join(import.meta.dir, "..", "..");

	test("is what `bun run game:missions` writes", () => {
		const path = join(root, MISSIONS_PATH);
		expect(readFileSync(path, "utf8").replaceAll("\r\n", "\n")).toBe(
			renderMissions(missions)
		);
	});

	test("so is the list of missions only the servers have", () => {
		const archive = buildArchive(
			readFileSync(join(root, ARCHIVE_PATH), "utf8"),
			missions,
			readPulled(readFileSync(join(root, PULLED_PATH), "utf8"))
		);
		const path = join(root, ARCHIVE_JSON_PATH);
		expect(readFileSync(path, "utf8").replaceAll("\r\n", "\n")).toBe(
			renderMissions(archive)
		);
		for (const { label, name } of [...archive.values()].flat()) {
			expect({ name, ok: isPoolMission(name) }).toEqual({ name, ok: true });
			expect(label).not.toMatch(SEPARATOR);
		}
	});

	test("leaves out the pulled missions (titantf/titan#708)", () => {
		const pulled = readPulled(readFileSync(join(root, PULLED_PATH), "utf8"));
		expect(pulled.size).toBeGreaterThan(0);
		for (const list of missions.values()) {
			for (const { name } of list) {
				expect({ name, pulled: pulled.has(name.toLowerCase()) }).toEqual({
					name,
					pulled: false,
				});
			}
		}
	});

	test("has only names a pool can hold, and no separator in them", () => {
		expect(missions.size).toBeGreaterThan(0);
		for (const [map, list] of missions) {
			expect({ map, ok: isPoolMap(map) }).toEqual({ map, ok: true });
			expect(list.length).toBeLessThanOrEqual(POOL_OFF_MISSIONS_MAX);
			for (const { label, name } of list) {
				expect({ name, ok: isPoolMission(name) }).toEqual({ name, ok: true });
				expect(label).not.toMatch(SEPARATOR);
			}
		}
	});
});
