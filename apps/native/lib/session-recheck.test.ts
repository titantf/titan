/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { createSessionRecheck } from "./session-recheck";

function setup(signedIn = true) {
	let checks = 0;
	const recheck = createSessionRecheck({
		check: () => {
			checks += 1;
		},
		signedIn: () => signedIn,
	});
	return { checks: () => checks, recheck };
}

describe("a refused request asks for the session again", () => {
	test("once for a group of refusals, and again later", () => {
		const { checks, recheck } = setup();
		recheck(401, 1000);
		recheck(401, 1200);
		expect(checks()).toBe(1);
		recheck(401, 20_000);
		expect(checks()).toBe(2);
	});

	test("not for other answers", () => {
		const { checks, recheck } = setup();
		for (const status of [200, 403, 404, 500]) {
			recheck(status, 1000);
		}
		expect(checks()).toBe(0);
	});

	test("not while signed out", () => {
		const { checks, recheck } = setup(false);
		recheck(401, 1000);
		expect(checks()).toBe(0);
	});
});
