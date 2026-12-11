// The drain signal of held requests (no server, no database).
import { afterEach, describe, expect, test } from "bun:test";

import {
	beginDrain,
	drainListenerCount,
	isDraining,
	onDrain,
	resetDrain,
} from "./drain";

afterEach(resetDrain);

describe("the drain", () => {
	test("tells every waiting request once, and is on from then", () => {
		const told: string[] = [];
		onDrain(() => told.push("a"));
		onDrain(() => told.push("b"));
		expect(isDraining()).toBe(false);
		expect(beginDrain()).toBe(2);
		expect(told).toEqual(["a", "b"]);
		expect(isDraining()).toBe(true);
		// A second signal has nobody left to tell.
		expect(beginDrain()).toBe(0);
		expect(told).toEqual(["a", "b"]);
		expect(drainListenerCount()).toBe(0);
	});

	test("a request that stopped waiting is not told", () => {
		let told = 0;
		const off = onDrain(() => {
			told += 1;
		});
		expect(drainListenerCount()).toBe(1);
		off();
		expect(drainListenerCount()).toBe(0);
		expect(beginDrain()).toBe(0);
		expect(told).toBe(0);
	});

	test("a listener that throws does not keep the others from hearing", () => {
		let heard = false;
		onDrain(() => {
			throw new Error("broken");
		});
		onDrain(() => {
			heard = true;
		});
		expect(beginDrain()).toBe(2);
		expect(heard).toBe(true);
	});
});
