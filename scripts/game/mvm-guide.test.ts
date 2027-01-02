// Machine Attacks guide (titantf/titan#1603): the files of game/custom/mvm/guide that titan-mvm
// reads, and how they reach the servers. The rules of the help are in tests/test-titan-mvm-guide.sp.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { kvString, parseKeyValues } from "./keyvalues";

const ROOT = join(import.meta.dir, "..", "..");
const FOLDER = "game/custom/mvm/guide";
const FILE = /^guide_(?<map>mvm_ma_[a-z0-9_]+)\.cfg$/u;
const STEP = /^[a-z0-9_]{1,47}$/u;
const PLACE = /^-?\d+(?:\.\d+)? -?\d+(?:\.\d+)? -?\d+(?:\.\d+)?$/u;
const OUTPUT =
	/^(?:wave_start|wave_complete|tank_destroyed|[a-z_]+:(?:[^:#|.]+|[^:#|.]*#\d+)\.On[A-Za-z0-9]+)$/u;
const SPOT =
	/^#\d+(?:>(?<after>\d+))?~? -?\d+(?:\.\d+)? -?\d+(?:\.\d+)? -?\d+(?:\.\d+)?(?: (?<label>[^|]{1,39}))?$/u;
const KEYS = new Set([
	"alive",
	"at",
	"before",
	"boss",
	"count",
	"done",
	"fight",
	"level",
	"mark",
	"more",
	"once",
	"robots",
	"say",
	"spots",
	"start",
	"use",
	"wait",
	"wave",
]);
const TEXTS = { before: 160, mark: 40, more: 160, say: 160 } as const;
/** The first word of every marker: something to do, never what a place is or who comes from there (#7009). */
const DO =
	/^(?:Blow|Break|Bring|Capture|Climb|Defeat|Defend|Destroy|Enter|Escape|Fight|Find|Finish|Follow|Get|Go|Hit|Jump|Kill|Land|Melee|Open|Parachute|Pick|Plant|Press|Protect|Reach|Read|Return|Ride|Run|Shoot|Stand|Start|Stay|Step|Stop|Survive|Take|Then|Touch|Turn|Use|Walk) /u;
const read = (path: string) =>
	readFileSync(join(ROOT, path), "utf8").replaceAll("\r\n", "\n");
const rotation = read("game/server/rotations/ma.txt")
	.split("\n")
	.map((line) => line.split("//")[0].trim())
	.filter(Boolean);
const files = readdirSync(join(ROOT, FOLDER)).filter((name) =>
	name.endsWith(".cfg")
);

describe("Machine Attacks guide (#1603)", () => {
	test("every file is of a map in the rotation, and the first episode has one", () => {
		for (const file of files) {
			expect(rotation, file).toContain(FILE.exec(file)?.groups?.map ?? "");
		}
		expect(files).toContain(`guide_${rotation[0]}.cfg`);
	});

	test("every step says what to do, where, and what ends it", () => {
		for (const file of files) {
			const { guide } = parseKeyValues(read(`${FOLDER}/${file}`));
			if (typeof guide !== "object") {
				throw new TypeError(`${file} has no "guide" block`);
			}
			const steps = Object.entries(guide);
			expect(steps.length, file).toBeGreaterThan(0);
			for (const [id, step] of steps) {
				const where = `${file}: ${id}`;
				expect(id, where).toMatch(STEP);
				if (typeof step !== "object") {
					throw new TypeError(`${where} is not a block`);
				}
				for (const key of Object.keys(step)) {
					expect(KEYS.has(key.split(".")[0] ?? ""), `${where}: ${key}`).toBe(
						true
					);
				}
				expect(kvString(step, "say"), where).toBeTruthy();
				expect(kvString(step, "at") ?? "", where).toMatch(PLACE);
				for (const [key, most] of Object.entries(TEXTS)) {
					expect(
						Buffer.byteLength(kvString(step, key) ?? ""),
						`${where}: ${key}`
					).toBeLessThanOrEqual(most);
				}
				const spots = kvString(step, "spots");
				const places = spots === undefined ? [] : spots.split("|");
				expect(places.length, `${where}: spots`).toBeLessThanOrEqual(14);
				expect(spots?.length ?? 0, `${where}: spots`).toBeLessThan(720);
				for (const place of places) {
					expect(place, `${where}: spots`).toMatch(SPOT);
					const after = SPOT.exec(place)?.groups?.after;
					expect(
						after === undefined || spots?.includes(`#${after} `),
						`${where}: ${place}`
					).toBe(true);
				}
				for (const key of ["start", "use", "done"]) {
					const list = kvString(step, key);
					if (key !== "done" && list === undefined) {
						continue;
					}
					expect(list?.length ?? 0, `${where}: ${key}`).toBeLessThan(480);
					const outputs = (list ?? "").split("|");
					expect(outputs.length, `${where}: ${key}`).toBeLessThanOrEqual(10);
					for (const output of outputs) {
						expect(output, `${where}: ${key}`).toMatch(OUTPUT);
					}
				}
			}
		}
	});

	test("every marker says something to do, and a step about robots has its markers on them (#7009)", () => {
		for (const file of files) {
			const { guide } = parseKeyValues(read(`${FOLDER}/${file}`));
			for (const [id, step] of Object.entries(
				typeof guide === "object" ? guide : {}
			)) {
				if (typeof step !== "object") {
					continue;
				}
				const where = `${file}: ${id}`;
				const mark = kvString(step, "mark");
				const places = kvString(step, "spots")?.split("|") ?? [];
				const labels = places.map((place) => SPOT.exec(place)?.groups?.label);
				for (const text of [mark, ...labels]) {
					if (text !== undefined) {
						expect(text, where).toMatch(DO);
					}
				}
				const alive = kvString(step, "alive");
				const boss = kvString(step, "boss") === "1";
				if (boss && kvString(step, "fight") !== "1" && id !== "gray") {
					expect(
						alive,
						`${where}: a boss fight names its robots`
					).toBeDefined();
				}
				if (alive === undefined) {
					expect(mark, `${where}: mark`).toBeDefined();
					expect(kvString(step, "before"), where).toBeUndefined();
					continue;
				}
				expect(["boss", "giants", "tanks"], where).toContain(alive);
				expect(mark ?? kvString(step, "before"), where).toBeDefined();
			}
		}
	});

	test("setup.sh and the plugin release install the files where the plugin reads them", () => {
		expect(
			read("game/tf/addons/sourcemod/scripting/titan-mvm/guide-file.sp")
		).toContain('"configs/mvm-challenges/guide_%s.cfg"');
		expect(read("game/server/setup-mvm-challenges.sh")).toContain(
			'for f in "$G"/custom/mvm/guide/guide_*.cfg; do'
		);
		const release = read(".github/workflows/plugin-release.yml");
		expect(release).toContain("- game/custom/mvm/guide/**");
		expect(release).toContain(
			"game/custom/mvm/guide:addons/sourcemod/configs/mvm-challenges"
		);
	});
});
