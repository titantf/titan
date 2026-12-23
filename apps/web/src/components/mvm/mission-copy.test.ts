/// <reference types="bun" />

// `/studio/missions?copy=<workshop id>` (#1531): which addresses ask for a
// copy, what it becomes, and what a refused one says.
import { describe, expect, test } from "bun:test";
import { WORKSHOP_MISSION_ERROR_CODES } from "@hype/contracts/workshop";

import { ApiError } from "@/lib/api-client";
import { newMission } from "@/lib/mvm/mission";
import { exportPop } from "@/lib/mvm/pop-export";

import {
	copiedMission,
	copyErrorText,
	copyIdIn,
	isFinal,
	missionCopyHref,
	needsSignIn,
} from "./mission-copy";

const ID = "65f000000000000000000001";
const refused = (status: number, code = "NOT_FOUND") =>
	new ApiError(status, code, "server words");

describe("copyIdIn", () => {
	test("reads the id its own link names", () => {
		const { search } = new URL(missionCopyHref(ID), "https://titan.tf");
		expect(copyIdIn(search)).toBe(ID);
	});

	test("anything but a Workshop id asks for nothing", () => {
		for (const search of ["", "?m=abc", "?copy=", "?copy=../me", "?copy=12"]) {
			expect(copyIdIn(search)).toBeNull();
		}
	});
});

describe("copiedMission", () => {
	test("keeps the map and the name of the mission", () => {
		const pop = exportPop(newMission());
		const read = copiedMission({ map: "mvm_decoy", name: "Night Shift", pop });
		expect(read.ok).toBe(true);
		if (read.ok) {
			expect(read.mission.map).toBe("mvm_decoy");
			expect(read.mission.name).toBe("Night Shift");
		}
	});

	test("says why a file can't be read", () => {
		const read = copiedMission({ map: "mvm_decoy", name: "x", pop: "" });
		expect(read.ok).toBe(false);
	});
});

describe("a refused copy", () => {
	const notAllowed = refused(403, WORKSHOP_MISSION_ERROR_CODES.copyNotAllowed);

	test("says why in plain words", () => {
		expect(copyErrorText(notAllowed)).toContain("does not allow copies");
		expect(copyErrorText(refused(404))).toContain("not in the Workshop");
		expect(copyErrorText(refused(401))).toContain("Sign in");
		expect(copyErrorText(new TypeError("Failed to fetch"))).toContain(
			"Reload the page"
		);
	});

	test("keeps the address when asking again can help", () => {
		expect(isFinal(notAllowed)).toBe(true);
		expect(isFinal(refused(404))).toBe(true);
		expect(isFinal(refused(401))).toBe(false);
		expect(isFinal(refused(500))).toBe(false);
		expect(isFinal(new TypeError("Failed to fetch"))).toBe(false);
	});

	test("only a signed-out player gets the sign-in button", () => {
		expect(needsSignIn(refused(401))).toBe(true);
		expect(needsSignIn(notAllowed)).toBe(false);
	});
});
