/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { fillsWindow } from "./full-window";

describe("pages without a free bottom right corner (#1552)", () => {
	test("chat and the two full-window games", () => {
		for (const path of ["/chat", "/chat/general", "/arcade/farm"]) {
			expect(fillsWindow(path)).toBe(true);
		}
		expect(fillsWindow("/arcade/fortune")).toBe(true);
	});

	test("every other page keeps the plus button", () => {
		for (const path of ["/", "/arcade", "/forum", "/inventory", "/players"]) {
			expect(fillsWindow(path)).toBe(false);
		}
	});
});
