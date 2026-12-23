import { describe, expect, test } from "bun:test";

import { LEAN_FLOORS, panelAside } from "./layout";

describe("panelAside", () => {
	test("a tower that climbs to the right keeps its place", () => {
		expect(panelAside(LEAN_FLOORS)).toBe(0);
	});

	test("one that climbs to the left starts farther right than a zigzag", () => {
		expect(panelAside(-LEAN_FLOORS)).toBeGreaterThan(panelAside(0));
		expect(panelAside(0)).toBeGreaterThan(0);
	});

	test("the climber always stays in the picture", () => {
		for (let lean = -LEAN_FLOORS; lean <= LEAN_FLOORS; lean += 1) {
			expect(panelAside(lean)).toBeGreaterThanOrEqual(0);
			expect(panelAside(lean)).toBeLessThanOrEqual(0.3);
		}
	});
});
