/// <reference types="bun" />

// Sending a Mission Maker mission to the Workshop (#1490, #1531): when it is
// saved first, which buttons each status has, and what a refused send says.
import { describe, expect, test } from "bun:test";
import {
	MISSION_SUBMISSION_ERROR_CODES as CODES,
	type MissionSubmission,
} from "@hype/contracts/mission-submissions";
import type { ReviewResult } from "@hype/contracts/workshop";

import { ApiError } from "@/lib/api-client";

import type { Draft } from "./mission-drafts";
import {
	canSend,
	canTakeBack,
	fixesOf,
	needsSave,
	REVIEW_STATUS,
	sendErrorText,
	sendLabel,
	takeBackErrorText,
	versionText,
} from "./mission-review-text";

const submission = (result: ReviewResult): MissionSubmission => ({
	allowCopy: false,
	approvedVersion: null,
	checks: [],
	decidedAt: null,
	id: "65f000000000000000000001",
	map: "mvm_decoy",
	missionName: "mvm_decoy_night_shift",
	name: "Night Shift",
	needsRafmod: false,
	reason: null,
	result,
	submittedAt: "2026-07-01T12:00:00.000Z",
	thumbnail: "",
	tier: "normal",
	title: "Night Shift",
	version: 1,
	waves: 3,
});

/** The rule reads the draft's times and link, never its waves. */
const draft = (updatedAt: number, visibility?: "private" | "public"): Draft =>
	({
		id: "draft-1",
		mission: {},
		remote: visibility
			? { owner: { id: "me" }, savedAt: 100, slug: "abc", visibility }
			: undefined,
		updatedAt,
	}) as unknown as Draft;

describe("what each status offers", () => {
	test("a pending mission can only be taken back", () => {
		expect(canSend(submission("pending"))).toBe(false);
		expect(canTakeBack(submission("pending"))).toBe(true);
	});

	test("after changes were asked it can be sent again or taken back", () => {
		expect(canSend(submission("changes"))).toBe(true);
		expect(canTakeBack(submission("changes"))).toBe(true);
	});

	test("after a decision or taking it back a new version can go", () => {
		for (const result of ["accepted", "closed", "closed_mod"] as const) {
			expect(canSend(submission(result))).toBe(true);
			expect(canTakeBack(submission(result))).toBe(false);
		}
	});

	test("a mission that was never sent in has its own button text", () => {
		expect(canSend(null)).toBe(true);
		expect(canTakeBack(null)).toBe(false);
		expect(sendLabel(null)).toBe("Submit to Workshop");
		expect(sendLabel(submission("closed_mod"))).toBe("Send new version");
	});

	test("every status has its own words", () => {
		const words = Object.values(REVIEW_STATUS).map(({ label }) => label);
		expect(new Set(words).size).toBe(words.length);
	});
});

describe("versionText", () => {
	const text = (
		result: ReviewResult,
		version: number,
		approvedVersion: number | null
	) => versionText({ approvedVersion, result, version });

	test("a first version needs no number", () => {
		expect(text("pending", 1, null)).toBeNull();
		expect(text("accepted", 1, 1)).toBeNull();
	});

	test("says which version plays while a newer one waits", () => {
		expect(text("pending", 2, 1)).toBe(
			"Version 1 is on the servers, version 2 waits for staff."
		);
	});

	test("a newer version that was turned down does not read as waiting", () => {
		for (const result of ["changes", "closed", "closed_mod"] as const) {
			expect(text(result, 3, 2)).toBe(
				"Version 2 is on the servers, version 3 is not."
			);
		}
	});
});

describe("needsSave", () => {
	test("a new draft, a copy and unsaved changes are saved first", () => {
		expect(needsSave(draft(50), false, "private")).toBe(true);
		expect(needsSave(draft(50, "public"), false, "private")).toBe(true);
		expect(needsSave(draft(101, "private"), true, "private")).toBe(true);
	});

	test("so is another choice of who can see it", () => {
		expect(needsSave(draft(50, "private"), true, "public")).toBe(true);
	});

	test("a saved mission without changes goes as it is", () => {
		expect(needsSave(draft(100, "private"), true, "private")).toBe(false);
	});
});

describe("fixesOf", () => {
	const checks = [
		{ level: "error", message: "Wave 2, Spawn 1: LuaScript cannot be used" },
		{ level: "warning", message: "Wave 1 pays no credits" },
	];

	test("reads the list of a needs-fixes answer", () => {
		const error = new ApiError(422, CODES.needsFixes, "x", { checks });
		expect(fixesOf(error)).toEqual(checks as ReturnType<typeof fixesOf>);
	});

	test("skips lines that are not checks, and a missing list", () => {
		const odd = new ApiError(422, CODES.needsFixes, "x", {
			checks: [...checks, null, "text", { level: "info", message: "x" }],
		});
		expect(fixesOf(odd)).toHaveLength(2);
		expect(fixesOf(new ApiError(422, CODES.needsFixes, "x"))).toEqual([]);
	});

	test("is empty for any other error", () => {
		const other = new ApiError(409, CODES.nameTaken, "x", { checks });
		expect(fixesOf(other)).toEqual([]);
		expect(fixesOf(new Error("offline"))).toEqual([]);
		expect(fixesOf(null)).toEqual([]);
	});
});

describe("error texts", () => {
	const textOf = (status: number, code: string) =>
		sendErrorText(new ApiError(status, code, "server words"));

	test("every refused send has a plain sentence of its own", () => {
		const texts = [
			textOf(422, CODES.needsFixes),
			textOf(409, CODES.alreadyWaiting),
			textOf(409, CODES.tooManyOpen),
			textOf(409, CODES.nameTaken),
			textOf(429, "RATE_LIMITED"),
			textOf(401, "UNAUTHORIZED"),
			textOf(404, "NOT_FOUND"),
		];
		expect(new Set(texts).size).toBe(texts.length);
		for (const text of texts) {
			expect(text).not.toContain("server words");
			expect(text).not.toContain("_");
		}
	});

	test("a 403 says why in the server's words (banned, deleted entry)", () => {
		expect(textOf(403, "FORBIDDEN")).toBe("server words");
	});

	test("the limits come from the contract", () => {
		expect(textOf(409, CODES.tooManyOpen)).toContain("10 missions");
		expect(textOf(429, "RATE_LIMITED")).toContain("20 missions an hour");
	});

	test("taking back a mission staff decided on says so", () => {
		expect(takeBackErrorText(new ApiError(404, "NOT_FOUND", "x"))).toBe(
			"This mission is not in review any more."
		);
	});
});
