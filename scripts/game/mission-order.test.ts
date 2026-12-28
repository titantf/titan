import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { groupsThatMissTheirStart } from "./mission-order";

const MVM = join(import.meta.dir, "..", "..", "game", "custom", "mvm");
const FOLDERS = [
	"population",
	"population-community",
	"potato-memes/scripts/population",
];

const group = (name: string, extra = "") =>
	`WaveSpawn { Name ${name} TotalCount 5 TotalCurrency 100 ${extra} TFBot { } }`;
const wave = (...groups: string[]) =>
	groupsThatMissTheirStart(`WaveSchedule { Wave { ${groups.join(" ")} } }`);

describe("groups that miss their start", () => {
	const last = group("Last", "WaitForAllDead boss");
	const after = group("After", "WaitForAllSpawned last");

	test("finds a waiting group above the one it waits for", () => {
		const start = group("Start");
		const boss = group("Boss", "WaitForAllDead start");
		expect(wave(start, last, boss, after)).toEqual([
			"wave 1, last: stands above boss, so the wave ends without it",
		]);
		expect(wave(start, boss, last, after)).toEqual([]);
	});

	test("lets it stand there while another group keeps the wave open", () => {
		expect(wave(last, group("Boss"), group("Other"))).toEqual([]);
		expect(wave(last, group("Boss"), group("Help", "Support 1"))).toEqual([]);
	});

	test("finds credits on a support group that cannot start", () => {
		const boss = group("Boss");
		const help = "Support 1 WaitForAllDead boss";
		const own = "Support 1 WaitForAllDead help";
		expect(wave(boss, group("Help", help))).toEqual([
			"wave 1, help: has credits but the wave is over when boss is dead",
		]);
		expect(wave(boss, group("Help", own))).toEqual([
			"wave 1, help: has credits but waits for itself",
		]);
		expect(wave(boss, group("Help", `${help} TotalCurrency 0`))).toEqual([]);
		expect(wave(boss, group("Help", help), group("Other"))).toEqual([]);
		// A group without robots that waits for the support group holds the wave open.
		const end = "WaveSpawn { Name End WaitForAllDead help }";
		expect(wave(boss, group("Help", help), end)).toEqual([]);
	});

	test("no mission of ours has one", () => {
		const faults = FOLDERS.flatMap((folder) =>
			readdirSync(join(MVM, folder))
				.filter((file) => file.toLowerCase().endsWith(".pop"))
				.flatMap((file) =>
					groupsThatMissTheirStart(
						readFileSync(join(MVM, folder, file), "latin1")
					).map((fault) => `${file}: ${fault}`)
				)
		);
		expect(faults).toEqual([]);
	});
});
