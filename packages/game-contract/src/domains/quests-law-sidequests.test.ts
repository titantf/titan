import { describe, expect, test } from "bun:test";

import {
	SIDEQUEST_KINDS,
	SideQuestCompletePayload,
	SideQuestStartPayload,
} from "./quests-law-sidequests";

const base = {
	contributors: [],
	kind: "goldrush",
	outcome: "won",
	runKey: "sq-1766300000-ab12",
	startedAt: 1_766_300_000,
	team: "red",
	xp: 500,
} as const;

describe("side quest races (#941, #1186)", () => {
	test("a race starts for both teams", () => {
		const start = SideQuestStartPayload.safeParse({
			endsAt: 1_766_300_060,
			goal: "Grab more Australium bars than the other team",
			kind: "goldrush",
			runKey: base.runKey,
			startedAt: base.startedAt,
			team: "both",
		});
		expect(start.success).toBe(true);
	});

	test("a won race names the winning team", () => {
		expect(SideQuestCompletePayload.safeParse(base).success).toBe(true);
		expect(
			SideQuestCompletePayload.safeParse({ ...base, team: "both" }).success
		).toBe(false);
	});

	test("a failed race stays both", () => {
		const failed = { ...base, outcome: "failed", team: "both", xp: 0 };
		expect(SideQuestCompletePayload.safeParse(failed).success).toBe(true);
	});

	test("kind ids follow the plugin's numbers (medic 12, nest 13, races 14-23, batch 2 24-28, quick races 30-44)", () => {
		expect(SIDEQUEST_KINDS.indexOf("medic")).toBe(12);
		expect(SIDEQUEST_KINDS.indexOf("nest")).toBe(13);
		expect(SIDEQUEST_KINDS.indexOf("hotzone")).toBe(14);
		expect(SIDEQUEST_KINDS.indexOf("cart")).toBe(23);
		expect(SIDEQUEST_KINDS.indexOf("defuse")).toBe(24);
		expect(SIDEQUEST_KINDS.indexOf("laststand")).toBe(28);
		expect(SIDEQUEST_KINDS.indexOf("fort")).toBe(29);
		expect(SIDEQUEST_KINDS.indexOf("target")).toBe(30);
		expect(SIDEQUEST_KINDS.indexOf("quiz")).toBe(31);
		expect(SIDEQUEST_KINDS.indexOf("typeword")).toBe(32);
		expect(SIDEQUEST_KINDS.indexOf("reverse")).toBe(44);
	});
});
