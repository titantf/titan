import { describe, expect, test } from "bun:test";

import {
	judge,
	NEW_STANDING,
	SILENT_MS,
	type Standing,
	showStanding,
	type Visit,
	wantedVersion,
} from "./judge";

const NOW = new Date("2026-01-01T12:00:00Z");
const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000);
const UPLOAD = { current: 2, versions: [{ number: 1 }, { number: 2 }] };

const visit = (more: Partial<Visit> = {}): Visit => ({
	entry: { error: "", live: true, version: 2 },
	files: ["rocket.smx"],
	judged: true,
	mapStart: ago(60),
	mode: "always",
	now: NOW,
	outdated: false,
	report: {
		plugins: [{ error: "", file: "rocket.smx", status: "running" }],
		reportedAt: ago(45),
	},
	...more,
});
const failedReport = {
	plugins: [
		{ error: "Native X was not found", file: "Rocket.smx", status: "failed" },
	],
	reportedAt: ago(45),
};
const ranOne: Standing = { ...NEW_STANDING, good: [1], installed: 1, runs: 1 };

describe("judge", () => {
	test("a running plugin counts as loaded and good", () => {
		const { failed, next } = judge(ranOne, visit());
		expect(failed).toBeNull();
		expect(next).toMatchObject({ good: [2, 1], installed: 2, runs: 2 });
	});

	test("a failed plugin goes back to the last good version", () => {
		const { failed, next } = judge(ranOne, visit({ report: failedReport }));
		expect(failed).toEqual({
			message: "rocket.smx: Native X was not found",
			number: 2,
		});
		expect(wantedVersion(UPLOAD, next)).toBe(1);
		// The next minute finds the same report: no second failure.
		const again = judge(next, visit({ report: failedReport }));
		expect(again.failed).toBeNull();
		expect(again.next.failed).toHaveLength(1);
	});

	test("nothing to go back to: no version is wanted", () => {
		const { next } = judge(NEW_STANDING, visit({ report: failedReport }));
		expect(wantedVersion(UPLOAD, next)).toBeNull();
	});

	test("a plugin missing from the report did not load", () => {
		const report = { plugins: [], reportedAt: ago(45) };
		expect(judge(ranOne, visit({ report })).failed?.number).toBe(2);
		// Unless staff switched it on for this map after that report.
		const later = judge(ranOne, visit({ outdated: true, report }));
		expect(later.failed).toBeNull();
		expect(later.next.runs).toBe(1);
	});

	test("files without a plugin are good once a map started with them", () => {
		const report = { plugins: [], reportedAt: ago(45) };
		const { failed, next } = judge(ranOne, visit({ files: [], report }));
		expect(failed).toBeNull();
		expect(next).toMatchObject({ good: [2, 1], runs: 2 });
	});

	test("game-mode plugins are looked up in plugins/disabled", () => {
		const report = {
			plugins: [{ error: "", file: "disabled/rocket.smx", status: "running" }],
			reportedAt: ago(45),
		};
		const { next } = judge(ranOne, visit({ mode: "mode", report }));
		expect(next.runs).toBe(2);
	});

	test("no verdict from the last map's report, another map or a switched-off plugin", () => {
		for (const more of [
			{ report: { ...failedReport, reportedAt: ago(70) } },
			{ judged: false, report: failedReport },
			{ entry: { error: "", live: false, version: 2 }, report: failedReport },
		]) {
			const { failed, next } = judge(ranOne, visit(more));
			expect(failed).toBeNull();
			expect(next.runs).toBe(1);
			expect(next.good).toEqual([1]);
		}
	});

	test("a server that goes silent after an install goes back", () => {
		const since = new Date(NOW.getTime() - SILENT_MS - 1000);
		const before = { ...ranOne, installed: 2, liveSince: since };
		const old = { plugins: [], reportedAt: new Date(since.getTime() - 5000) };
		expect(judge(before, visit({ report: old })).failed?.number).toBe(2);
		// Switched off, or for another mode's maps: another plugin did it.
		const other = judge(before, visit({ judged: false, report: old }));
		expect(other.failed).toBeNull();
		// It answered since then, so a map change in progress is no crash.
		const later = { plugins: [], reportedAt: new Date(since.getTime() + 9000) };
		expect(judge(before, visit({ report: later })).failed).toBeNull();
		// It never reported at all: nothing to compare with.
		expect(judge(before, visit({ report: null })).failed).toBeNull();
	});
});

describe("showStanding", () => {
	const show = (standing: Standing | null, more = {}) =>
		showStanding({
			mode: "always",
			off: false,
			standing,
			upload: UPLOAD,
			...more,
		});

	test("says how each server stands", () => {
		expect(show(null)).toMatchObject({ state: "waiting", wants: 2 });
		expect(show({ ...ranOne, installed: 2 }).message).toContain("map change");
		expect(show({ ...ranOne, installed: 2, runs: 2 })).toMatchObject({
			message: "",
			state: "loaded",
		});
		expect(show(ranOne, { off: true }).state).toBe("off");
		expect(show(ranOne, { mode: null }).state).toBe("removing");
		expect(
			show({
				...ranOne,
				failed: [{ at: NOW, message: "No native", number: 2 }],
			})
		).toEqual({ message: "No native", state: "failed", wants: 1 });
		expect(show({ ...ranOne, error: "Disk is full" })).toMatchObject({
			message: "Disk is full",
			state: "failed",
		});
	});
});
