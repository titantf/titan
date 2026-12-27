import { describe, expect, test } from "bun:test";

import { touchOpen } from "./touch-open";

const HOVER = "trigger-hover";

describe("a popup that a finger opened (#2874)", () => {
	test("stays when the browser's own mouse events leave the control", () => {
		const touch = touchOpen();
		touch.hold();
		expect(touch.stays(true, "imperative-action")).toBe(false);
		expect(touch.stays(false, HOVER)).toBe(true);
		expect(touch.stays(false, HOVER)).toBe(true);
	});

	test("closes for every other reason, and the next one follows the mouse", () => {
		for (const reason of ["escape-key", "outside-press", "trigger-press"]) {
			const touch = touchOpen();
			touch.hold();
			expect(touch.stays(false, reason)).toBe(false);
			expect(touch.stays(false, HOVER)).toBe(false);
		}
	});

	test("follows the mouse again after the next touch closed it", () => {
		const touch = touchOpen();
		touch.hold();
		touch.end();
		expect(touch.stays(false, HOVER)).toBe(false);
	});

	test("follows the mouse when a mouse opened it", () => {
		const touch = touchOpen();
		expect(touch.stays(true, HOVER)).toBe(false);
		expect(touch.stays(false, HOVER)).toBe(false);
	});

	test("does not hold another popup", () => {
		touchOpen().hold();
		expect(touchOpen().stays(false, HOVER)).toBe(false);
	});
});
