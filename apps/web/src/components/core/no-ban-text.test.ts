/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { noBanText } from "./no-ban-text";

const viewer = { expired: false, known: false, otherPlayer: false };

describe("the ban page without a ban to show", () => {
	test("never tells a signed-out visitor that there is no ban", () => {
		const { description, title } = noBanText(viewer);
		expect(title).toBe("Were you banned?");
		expect(description).toStartWith("Sign in with Steam");
		expect(noBanText({ ...viewer, expired: true }).title).toBe(
			"This link expired"
		);
	});

	test("says so to a viewer it knows, and about another account", () => {
		expect(noBanText({ ...viewer, known: true })).toEqual({
			description: "Your account has no active ban.",
			title: "No active ban",
		});
		expect(noBanText({ ...viewer, otherPlayer: true })).toEqual({
			description: "This account has no active ban.",
			title: "No active ban",
		});
	});

	test("an old link does not matter once the player is signed in", () => {
		expect(noBanText({ ...viewer, expired: true, known: true }).title).toBe(
			"No active ban"
		);
	});
});
