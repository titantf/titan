// The worn matrix on hype's own catalogs and the full served set: every
// worn item of every class, in every style, on the stage's own merc, within
// TF2's bonemerge and drawn (src/worn-check.ts has the fault kinds and their
// limits); the named items drawn on every class that can equip them; and a
// case built to have each fault, which must be caught.
//
// hype keeps no GLB or catalog in git: these run when TF_FULL_ASSET_SET
// names the served set's folder (on the asset PC, E:\party-tf\assets) and
// are skipped otherwise (the progress note counts them).

import { describe, expect, test } from "bun:test";
import { faultCases, rootlessCase } from "../src/worn-cases";
import { FAULT_KINDS } from "../src/worn-check";
import { faultCounts, runWornMatrix } from "../src/worn-matrix";
import { checkNamed } from "../src/worn-named";
import { NAMED_SHIELDS, NAMED_WORN } from "../src/worn-named-list";
import { FULL_SET, fullSet, GLB_TIMEOUT, NODE_KIT } from "./worn-files";

/** The whole matrix: 80 to 110 s on the asset PC (76,184 pairs, 9,960
 * models, 8 Dec 2026). */
const MATRIX_TIMEOUT = 30 * 60_000;

describe.skipIf(!FULL_SET)("worn items on the full served set", () => {
	const set = fullSet(FULL_SET as string);

	test(
		"every worn pair of every class is served, placed as TF2 and drawn",
		async () => {
			const report = await runWornMatrix(NODE_KIT, set, { full: true });
			console.log(
				`worn matrix: ${report.checked} of ${report.listed} pairs, ${report.loaded} models, ${report.seconds.toFixed(0)} s, ${report.rootless.length} with bones on the model origin, ${report.unmerged.length} wholly on it`
			);
			expect(report.listed).toBeGreaterThan(70_000);
			expect(report.checked).toBe(report.listed);
			expect(faultCounts(report.faults)).toEqual({});
			expect(report.faults).toEqual([]);
		},
		MATRIX_TIMEOUT
	);

	for (const [defindex, name] of NAMED_WORN) {
		test(
			`${name} (${defindex}) is drawn on every class that can equip it`,
			async () => {
				const classes = set.classes.filter(
					(cls) => set.catalog(cls).items[defindex]
				);
				expect(classes.length).toBeGreaterThan(0);
				for (const cls of classes) {
					expect(set.catalog(cls).items[defindex]?.n).toBe(name);
					// biome-ignore lint/performance/noAwaitInLoops: one merc at a time
					const named = await checkNamed(NODE_KIT, set, cls, defindex);
					expect({ cls, missing: named.missing }).toEqual({
						cls,
						missing: [],
					});
					expect(named.models.length).toBeGreaterThan(0);
					expect(named.drawn).toBeGreaterThan(0);
					expect(named.faults).toEqual([]);
					if (NAMED_SHIELDS.includes(defindex)) {
						expect(named.carriers).toContain("weapon_targe");
					}
				}
			},
			GLB_TIMEOUT * 9
		);
	}

	test(
		"a case built to have each fault is caught",
		async () => {
			const cases = await faultCases(NODE_KIT, set, {
				hat: { cls: "demoman", defindex: "920" }, // The Crone's Dome
				shield: { cls: "demoman", defindex: "131" }, // The Chargin' Targe
			});
			for (const kind of FAULT_KINDS) {
				expect({ kind, caught: cases[kind].faults.map((f) => f.kind) }).toEqual(
					{
						caught: expect.arrayContaining([kind]),
						kind,
					}
				);
			}
			expect(cases["rootless-moved"].faults.map((f) => f.kind)).toContain(
				"engine-miss"
			);
			const rootless = await rootlessCase(NODE_KIT, set, {
				cls: "demoman",
				defindex: "920",
			});
			expect(rootless.faults).toEqual([]);
			expect(rootless.rootless.length).toBeGreaterThan(0);
		},
		GLB_TIMEOUT * 4
	);
});
