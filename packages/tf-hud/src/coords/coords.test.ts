import { describe, expect, test } from "bun:test";

import {
	formatPos,
	fromAbsolute,
	nearestAlign,
	parsePos,
	percentCenter,
	placeAtPercent,
	resolvePos,
	resolveSize,
	screenWidth,
	toAbsolute,
	toScreenRect,
} from "./coords";

const WIDE = screenWidth(16 / 9);

describe("positions", () => {
	test("format and parse the three anchors", () => {
		expect(formatPos({ align: "start", offset: 12 })).toBe("12");
		expect(formatPos({ align: "center", offset: -50 })).toBe("c-50");
		expect(formatPos({ align: "end", offset: 95 })).toBe("r95");
		for (const text of ["12", "c-50", "r95", "-5", "c0"]) {
			const pos = parsePos(text);
			expect(pos && formatPos(pos)).toBe(text);
		}
		expect(parsePos("cs-0.5")).toBeUndefined();
	});

	test("resolve the way vgui does, with size scaled and chained forms", () => {
		expect(resolvePos("10", 50, 480)).toBe(10);
		expect(resolvePos("r95", 94, 640)).toBe(545);
		expect(resolvePos("c-55", 110, 640)).toBe(265);
		expect(resolvePos("cs-0.5", 100, 640)).toBe(270);
		expect(resolvePos("rs1", 30, 640)).toBe(610);
		expect(resolvePos("rs1-18", 26, 480)).toBe(436);
		expect(resolvePos("c-34+273", 25, 640)).toBe(559);
		expect(resolvePos("cs-0.5-256", 1000, 480)).toBe(-516);
		expect(resolvePos("80+2", 60, 480)).toBe(82);
		expect(() => resolvePos("left", 10, 480)).toThrow();
	});

	test("absolute and anchored positions convert both ways", () => {
		for (const align of ["start", "center", "end"] as const) {
			const pos = fromAbsolute(300, align, WIDE);
			expect(toAbsolute(pos, WIDE)).toBeCloseTo(300, 0);
		}
		expect(fromAbsolute(300, "end", 640)).toEqual({
			align: "end",
			offset: 340,
		});
	});
});

describe("sizes", () => {
	test("plain, full, proportional and other axis sizes", () => {
		expect(resolveSize("94", 640, 480)).toBe(94);
		expect(resolveSize("f0", 640, 480)).toBe(640);
		expect(resolveSize("f6", 35, 640)).toBe(29);
		expect(resolveSize("p0.5", 640, 480)).toBe(320);
		expect(resolveSize("o1.6", 640, 480)).toBe(768);
		expect(() => resolveSize("big", 640, 480)).toThrow();
	});
});

describe("the builder canvas", () => {
	test("picks the anchor of the nearest edge", () => {
		expect(nearestAlign(0.1)).toBe("start");
		expect(nearestAlign(0.5)).toBe("center");
		expect(nearestAlign(0.9)).toBe("end");
	});

	test("percent centres and placements round trip", () => {
		const placement = placeAtPercent(
			{ x: 30, y: 84 },
			{ tall: 120, wide: 250 },
			{ x: "start", y: "end" },
			16 / 9
		);
		expect(placement.y.align).toBe("end");
		const centre = percentCenter(placement, 16 / 9);
		expect(centre.x).toBeCloseTo(30, 0);
		expect(centre.y).toBeCloseTo(84, 0);
		expect(toScreenRect(placement, 16 / 9).wide).toBe(250);
	});
});
