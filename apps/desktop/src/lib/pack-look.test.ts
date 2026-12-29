/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	damageText,
	packCount,
	packFigures,
	packState,
	runningSummary,
	sizeText,
	waitNote,
} from "./pack-look";
import type { PackSummary, ProgressEvent } from "./types";

const MB = 1024 * 1024;
const remote = (fileCount: number, totalSize: number) =>
	({ fileCount, totalSize }) as PackSummary;
const event = (over: Partial<ProgressEvent>): ProgressEvent => ({
	bytesDone: 0,
	bytesPerSec: 0,
	bytesTotal: 0,
	filesDone: 0,
	filesTotal: 0,
	key: "core",
	message: null,
	phase: "downloading",
	...over,
});

describe("an update that waits for TF2", () => {
	const old = { status: "outdated", target: "tf" } as const;

	test("says when it goes in", () => {
		expect(waitNote(old, { auto: true, playing: true })).toBe(
			"Updates when you close TF2"
		);
		expect(waitNote(old, { auto: false, playing: true })).toBe(
			"Close TF2 to update"
		);
	});

	test("says nothing when nothing waits", () => {
		expect(waitNote(old, { auto: true, playing: false })).toBeNull();
		expect(
			waitNote({ ...old, status: "installed" }, { auto: true, playing: true })
		).toBeNull();
		// Pictures are not in TF2's folder: Update works while it runs.
		expect(
			waitNote({ ...old, target: "pictures" }, { auto: false, playing: true })
		).toBeNull();
	});
});

describe("pack figures", () => {
	test("sizes are short", () => {
		expect(sizeText(0)).toBe("0 MB");
		expect(sizeText(300)).toBe("1 KB");
		expect(sizeText(46_114)).toBe("46 KB");
		expect(sizeText(88 * MB)).toBe("88 MB");
		expect(sizeText(1.4 * 1024 * MB)).toBe("1.4 GB");
	});

	test("map packs count maps, the rest count files", () => {
		const maps = {
			description: "Custom maps played on Titan servers.",
			key: "maps",
			local: null,
			remote: remote(27, 100 * MB),
		};
		expect(packFigures(maps)).toBe("27 maps · 100 MB");
		expect(packCount({ ...maps, remote: remote(1, MB) })).toBe("1 map");
		expect(
			packCount({
				...maps,
				description: "Maps, models and sounds.",
				remote: remote(7275, MB),
			})
		).toBe("7,275 files");
		// A mod for maps holds no maps itself.
		expect(packCount({ ...maps, key: "mvm-upgrades" })).toBe("27 files");
	});

	test("a HUD or mod says what it is", () => {
		expect(
			packFigures({
				description: "A clean, minimal TF2 HUD.",
				key: "mysthud",
				local: null,
				remote: remote(0, 12 * MB),
			})
		).toBe("HUD · 12 MB");
	});
});

describe("pack state", () => {
	const still = { queued: false, running: false };

	test("what is installed, waiting or running", () => {
		expect(packState({ status: "installed" }, still).label).toBe("Installed");
		expect(packState({ status: "not_installed" }, still).label).toBe("");
		expect(
			packState({ status: "not_installed" }, { queued: true, running: false })
		).toEqual({ kind: "waiting", label: "Waiting", percent: 0 });
		expect(
			packState(
				{ status: "outdated" },
				{
					progress: event({ bytesDone: 62, bytesTotal: 100 }),
					queued: false,
					running: true,
				}
			)
		).toEqual({ kind: "running", label: "Downloading", percent: 62 });
	});

	test("counts files when no bytes are known, and starts without either", () => {
		expect(
			packState(
				{ status: "installed" },
				{
					progress: event({ filesDone: 1, filesTotal: 4, phase: "verifying" }),
					queued: false,
					running: true,
				}
			)
		).toEqual({ kind: "running", label: "Checking", percent: 25 });
		expect(
			packState({ status: "outdated" }, { queued: false, running: true })
		).toEqual({ kind: "running", label: "Starting", percent: null });
	});

	test("an old failure is not the new run", () => {
		const progress = event({ phase: "failed" });
		expect(packState({ status: "outdated" }, { ...still, progress }).kind).toBe(
			"failed"
		);
		expect(
			packState(
				{ status: "outdated" },
				{ progress, queued: false, running: true }
			).label
		).toBe("Starting");
	});
});

test("says what Verify found and what puts it right", () => {
	const report = {
		checked: 9,
		corrupted: ["b", "c"],
		extra: [],
		key: "core",
		missing: ["a"],
		ok: false,
	};
	const core = { key: "core", name: "Titan Core" };
	expect(damageText(core, report, true)).toBe(
		"Titan Core: 1 file missing, 2 files changed. Repair puts the original files back."
	);
	expect(damageText(core, report, false)).toEndWith(
		"Repair it once you're back online."
	);
});

describe("what runs, in one line", () => {
	const core = { name: "Titan Core" };

	test("names the pack, the step and the bytes", () => {
		expect(
			runningSummary(
				[core],
				[event({ bytesDone: 25 * MB, bytesTotal: 100 * MB })]
			)
		).toEqual({
			line: "Titan Core · Downloading · 25.0 MB of 100 MB",
			percent: 25,
		});
	});

	test("never claims a figure it does not know", () => {
		expect(runningSummary([], [])).toEqual({ line: "Starting", percent: null });
		expect(
			runningSummary(
				[core],
				[event({ filesDone: 1, filesTotal: 4, phase: "verifying" })]
			)
		).toEqual({ line: "Titan Core · Checking", percent: 25 });
	});

	test("adds up packs that run together", () => {
		const { line, percent } = runningSummary(
			[core, { name: "Titan Maps" }],
			[
				event({ bytesDone: 10 * MB, bytesTotal: 100 * MB }),
				event({ bytesDone: 90 * MB, bytesTotal: 100 * MB }),
			]
		);
		expect(line).toStartWith("2 packs · Downloading · ");
		expect(percent).toBe(50);
	});
});
