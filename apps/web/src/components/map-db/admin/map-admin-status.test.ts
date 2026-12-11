import { describe, expect, test } from "bun:test";
import type { MapCaptureState } from "@hype/contracts/maps-admin";

import {
	captureSummary,
	ratingAverageText,
	ratingRows,
} from "./map-admin-status";

const capture = (over: Partial<MapCaptureState> = {}): MapCaptureState => ({
	bspCrc: "3f2a91c0",
	cameraSource: "observer",
	camerasFound: 6,
	currentBspCrc: "3f2a91c0",
	error: null,
	lastRunAt: "2026-11-30T10:00:00.000Z",
	overviewSource: "rig",
	status: "done",
	...over,
});

describe("captureSummary", () => {
	test("a finished run lists version, cameras and the top-down view", () => {
		const s = captureSummary(capture());
		expect(s.headline).toBe("Captured");
		expect(s.tone).toBe("ok");
		expect(s.busy).toBe(false);
		expect(s.action).toBe("Capture again");
		expect(s.staleNote).toBeNull();
		expect(s.facts.map((f) => f.value)).toEqual([
			"3f2a91c0",
			"6 spectator cameras",
			"Made by the rig",
		]);
	});

	test("a newer BSP on the servers turns the panel to a warning", () => {
		const s = captureSummary(capture({ currentBspCrc: "9c1e0b77" }));
		expect(s.tone).toBe("warning");
		expect(s.staleNote).toContain("9c1e0b77");
	});

	test("never run, queued and failed", () => {
		const never = captureSummary(
			capture({
				bspCrc: null,
				cameraSource: null,
				camerasFound: 0,
				lastRunAt: null,
				overviewSource: null,
				status: "never",
			})
		);
		expect(never.action).toBe("Capture");
		expect(never.facts.map((f) => f.value)).toEqual([
			"Not captured",
			"Not known yet",
			"None yet",
		]);
		expect(captureSummary(capture({ status: "queued" })).busy).toBe(true);
		expect(captureSummary(capture({ status: "running" })).tone).toBe("busy");
		expect(captureSummary(capture({ status: "failed" })).tone).toBe("danger");
	});

	test("camera sources", () => {
		const one = captureSummary(
			capture({ cameraSource: "devshot", camerasFound: 1 })
		);
		expect(one.facts[1]?.value).toBe("1 devshot camera");
		const none = captureSummary(
			capture({ cameraSource: "fallback", camerasFound: 0 })
		);
		expect(none.facts[1]?.value).toContain("spawns");
		const file = captureSummary(capture({ overviewSource: "map-file" }));
		expect(file.facts[2]?.value).toContain("overview file");
	});
});

describe("rating", () => {
	test("rows run 5 stars to 1 and the shares add up to 100", () => {
		const rows = ratingRows({
			average: 4,
			count: 14,
			distribution: [1, 1, 2, 5, 5],
		});
		expect(rows.map((r) => r.stars)).toEqual([5, 4, 3, 2, 1]);
		expect(rows.map((r) => r.count)).toEqual([5, 5, 2, 1, 1]);
		expect(rows.reduce((sum, r) => sum + r.share, 0)).toBe(100);
	});

	test("no ratings", () => {
		const empty = {
			average: 0,
			count: 0,
			distribution: [0, 0, 0, 0, 0] as [number, number, number, number, number],
		};
		expect(ratingRows(empty).every((r) => r.share === 0)).toBe(true);
		expect(ratingAverageText(empty)).toBe("Not rated yet");
		expect(ratingAverageText({ average: 4.26, count: 812 })).toBe("4.3");
	});
});
