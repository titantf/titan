/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	cameraCaption,
	formatDuration,
	kdRatio,
	meanPlayers,
	recordText,
	shownRecords,
	tenths,
	uploadCredit,
	winRate,
	winShares,
} from "./format";

describe("formatDuration", () => {
	test("seconds, minutes, hours", () => {
		expect(formatDuration(0)).toBe("0s");
		expect(formatDuration(42)).toBe("42s");
		expect(formatDuration(480)).toBe("8m");
		expect(formatDuration(522)).toBe("8m 42s");
		expect(formatDuration(3600)).toBe("1h");
		expect(formatDuration(3725)).toBe("1h 2m");
	});

	test("rounds and guards bad input", () => {
		expect(formatDuration(59.6)).toBe("1m");
		expect(formatDuration(-3)).toBe("0s");
		expect(formatDuration(Number.NaN)).toBe("0s");
	});
});

test("meanPlayers never says 0 for a map somebody played", () => {
	expect(meanPlayers(0.02)).toBe("under 0.1 players");
	expect(meanPlayers(0.14)).toBe("0.1 players");
	expect(meanPlayers(1.04)).toBe("1 player");
	expect(meanPlayers(18.5)).toBe("18.5 players");
});

test("tenths says 0 for nothing only", () => {
	expect(tenths(0)).toBe("0");
	expect(tenths(0.04)).toBe("under 0.1");
	expect(tenths(0.1)).toBe("0.1");
	expect(tenths(1.24)).toBe("1.2");
});

describe("ratios", () => {
	test("kdRatio counts no deaths as one", () => {
		expect(kdRatio(10, 4)).toBe("2.50");
		expect(kdRatio(7, 0)).toBe("7.00");
		expect(kdRatio(0, 0)).toBe("0.00");
	});

	test("winRate", () => {
		expect(winRate(0, 0)).toBe("None");
		expect(winRate(27, 50)).toBe("54%");
		expect(winRate(60, 50)).toBe("100%");
	});

	test("winShares add up to 100", () => {
		const shares = winShares({ blu: 5, red: 5, stalemate: 4 });
		expect(shares.red + shares.blu + shares.stalemate).toBe(100);
		expect(shares.total).toBe(14);
		expect(winShares({ blu: 0, red: 0, stalemate: 0 })).toEqual({
			blu: 0,
			red: 0,
			stalemate: 0,
			total: 0,
		});
	});
});

describe("cameraCaption", () => {
	test("drops camera words and splits numbers", () => {
		expect(cameraCaption("spec_cam_mid")).toBe("Mid");
		expect(cameraCaption("observer_blu_spawn2")).toBe("Blu Spawn 2");
		expect(cameraCaption("Last-Point")).toBe("Last Point");
		expect(cameraCaption("info_observer_point_lobby")).toBe("Lobby");
		expect(cameraCaption("point_devshot_camera_bridge")).toBe("Bridge");
	});

	test("no name or only numbers gives no caption", () => {
		expect(cameraCaption(null)).toBeNull();
		expect(cameraCaption("")).toBeNull();
		expect(cameraCaption("devshot_01")).toBeNull();
		expect(cameraCaption("spec_camera")).toBeNull();
	});
});

describe("uploadCredit", () => {
	test("an upload's caption as written", () => {
		expect(
			uploadCredit({
				camera: " Screenshot: Fillmore via GameBanana ",
				kind: "upload",
			})
		).toBe("Screenshot: Fillmore via GameBanana");
	});

	test("an imported still's credit as written", () => {
		expect(
			uploadCredit({
				camera: "In-game capture by titan.tf",
				kind: "scraped",
			})
		).toBe("In-game capture by titan.tf");
		expect(
			uploadCredit({
				camera: "Steam Workshop: Teien",
				kind: "scraped",
			})
		).toBe("Steam Workshop: Teien");
	});

	test("rig shots and empty captions give none", () => {
		expect(
			uploadCredit({ camera: "spec_cam_mid", kind: "spectator" })
		).toBeNull();
		expect(uploadCredit({ camera: "  ", kind: "upload" })).toBeNull();
		expect(uploadCredit({ camera: null, kind: "upload" })).toBeNull();
		expect(uploadCredit(null)).toBeNull();
	});
});

describe("shownRecords", () => {
	const record = (kind: string, value: number, at = "2026-12-14") => ({
		at,
		kind,
		value,
	});
	const kills = record("most-kills-life", 5);

	test("one round that is the fastest and the longest is one record", () => {
		const shown = shownRecords([
			record("fastest-round", 94),
			record("longest-round", 94),
			kills,
		]);
		expect(shown.map((r) => r.title ?? r.kind)).toEqual([
			"Fastest and longest round",
			"most-kills-life",
		]);
	});

	test("two rounds stay two records", () => {
		const two = [
			record("fastest-round", 94),
			record("longest-round", 300, "2026-12-15"),
			kills,
		];
		expect(shownRecords(two)).toEqual(two);
		expect(shownRecords([kills])).toEqual([kills]);
	});
});

describe("recordText", () => {
	test("known kinds", () => {
		expect(recordText("fastest-round", 133)).toEqual({
			title: "Fastest round",
			value: "2m 13s",
		});
		expect(recordText("most-kills-life", 1234)).toEqual({
			title: "Most kills in one life",
			value: "1,234",
		});
	});

	test("unknown kinds stay readable", () => {
		expect(recordText("longest-overtime-round", 95)).toEqual({
			title: "Longest overtime round",
			value: "1m 35s",
		});
		expect(recordText("most-captures", 9)).toEqual({
			title: "Most captures",
			value: "9",
		});
	});
});
