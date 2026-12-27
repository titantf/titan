/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { startSteps } from "./start-steps";

describe("the steps of Start playing now", () => {
	test("say which game it takes, where it runs and that it is free", () => {
		for (const signedIn of [false, true]) {
			const texts = startSteps(signedIn).map((step) => step.text);
			const text = texts.join(" ");
			expect(text).toContain("Team Fortress 2 on a computer");
			expect(text).toContain("free on Steam");
		}
	});

	test("the first step is done once signed in", () => {
		expect(startSteps(false)[0]?.title).toBe("Sign in with Steam");
		expect(startSteps(true)[0]?.title).toBe("Signed in with Steam");
		expect(startSteps(true)).toHaveLength(startSteps(false).length);
	});
});
