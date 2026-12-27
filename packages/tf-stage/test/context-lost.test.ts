import { describe, expect, test } from "bun:test";

import { onContextLost } from "../src/context-lost";

describe("onContextLost", () => {
	const lose = (canvas: EventTarget) =>
		canvas.dispatchEvent(new Event("webglcontextlost"));

	test("tells the view once that its graphics are gone", () => {
		const canvas = new EventTarget();
		let told = 0;
		onContextLost(canvas, () => {
			told += 1;
		});
		lose(canvas);
		lose(canvas);
		expect(told).toBe(1);
	});

	test("says nothing when the view gave them back itself", () => {
		const canvas = new EventTarget();
		let told = 0;
		const stop = onContextLost(canvas, () => {
			told += 1;
		});
		stop();
		lose(canvas);
		expect(told).toBe(0);
	});
});
