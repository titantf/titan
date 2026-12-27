/// <reference types="bun" />
import { afterEach, describe, expect, test } from "bun:test";
import { focusManager } from "@tanstack/react-query";

import { CLOCK_TICK_MS, createClock } from "./clock";

afterEach(() => {
	focusManager.setFocused(undefined);
});

describe("the clock behind countdowns", () => {
	test("keeps one value until a tick has passed", () => {
		let time = 1000;
		const clock = createClock(() => time);
		time += CLOCK_TICK_MS - 1;
		expect(clock.read()).toBe(1000);
		time += 1;
		expect(clock.read()).toBe(1000 + CLOCK_TICK_MS);
	});

	test("moves at once when the player returns to the app", () => {
		let time = 1000;
		const clock = createClock(() => time);
		let calls = 0;
		const off = clock.subscribe(() => {
			calls += 1;
		});
		focusManager.setFocused(false);
		expect(calls).toBe(0);
		time += 5000;
		focusManager.setFocused(true);
		expect(calls).toBe(1);
		expect(clock.read()).toBe(6000);
		off();
		focusManager.setFocused(false);
		focusManager.setFocused(true);
		expect(calls).toBe(1);
	});
});
