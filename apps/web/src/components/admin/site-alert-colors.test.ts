/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	SITE_ALERT_COLOR_CLASSES,
	SITE_ALERT_INK_CLASSES,
} from "./site-alert-colors";

describe("announcement colours", () => {
	test("the ink laid over a card is the ink of that card's fill", () => {
		const colors = Object.keys(SITE_ALERT_COLOR_CLASSES) as Array<
			keyof typeof SITE_ALERT_COLOR_CLASSES
		>;
		expect(Object.keys(SITE_ALERT_INK_CLASSES).sort()).toEqual(
			[...colors].sort()
		);
		for (const color of colors) {
			expect(SITE_ALERT_COLOR_CLASSES[color].split(" ")).toContain(
				SITE_ALERT_INK_CLASSES[color]
			);
		}
	});
});
