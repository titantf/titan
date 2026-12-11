import { describe, expect, test } from "bun:test";

import {
	angleGap,
	isAt,
	mapshotLines,
	parseArea,
	parseClient,
	parseViews,
	parseWhere,
} from "./protocol";

describe("titan-mapshot answers", () => {
	test("views: source, numbers and names with spaces; other console lines ignored", () => {
		const text = [
			"L 12/01/2026 - 22:00:00: some log line",
			"MAPSHOT SOURCE observer 3",
			"MAPSHOT VIEW 0 -1024.0 512.5 300.0 10.00 -90.00 0.00 90.0 red base",
			"MAPSHOT VIEW 1 0.0 0.0 64.0 0.00 180.00 0.00 75.0 ",
			"MAPSHOT END views",
		].join("\n");
		const list = parseViews(text);
		expect(list.source).toBe("observer");
		expect(list.found).toBe(3);
		expect(list.views).toEqual([
			{
				ang: [10, -90, 0],
				fov: 90,
				index: 0,
				name: "red base",
				pos: [-1024, 512.5, 300],
			},
			{ ang: [0, 180, 0], fov: 75, index: 1, name: "", pos: [0, 0, 64] },
		]);
	});

	test("views without END fail (plugin not loaded)", () => {
		expect(() => parseViews('Unknown command "sm_mapshot_views"')).toThrow(
			"END views"
		);
	});

	test("an ERROR line fails the command", () => {
		expect(() =>
			mapshotLines("MAPSHOT ERROR no render client with userid 9")
		).toThrow("no render client");
	});

	test("area and world bounds", () => {
		const area = parseArea(
			[
				"MAPSHOT AREA 42 -3000.0 -1500.0 -200.0 3100.0 1600.0 700.0 1400.0 1",
				"MAPSHOT WORLD -8000.0 -8000.0 -1000.0 8000.0 8000.0 3000.0",
				"MAPSHOT END area",
			].join("\n")
		);
		expect(area).toEqual({
			play: { maxs: [3100, 1600, 700], mins: [-3000, -1500, -200] },
			samples: 42,
			sky: 1400,
			skyFound: true,
			world: { maxs: [8000, 8000, 3000], mins: [-8000, -8000, -1000] },
		});
	});

	test("client: in game, or not yet", () => {
		expect(parseClient("MAPSHOT CLIENT 7 cp_badlands")).toEqual({
			map: "cp_badlands",
			userid: 7,
		});
		expect(parseClient("MAPSHOT CLIENT none pl_upward")).toEqual({
			map: "pl_upward",
			userid: null,
		});
		expect(() => parseClient("nothing")).toThrow("no CLIENT line");
	});

	test("where, and whether the client took the view", () => {
		const where = parseWhere(
			"MAPSHOT WHERE 100.0 200.0 300.0 10.00 -170.00 0.00 75 7 1"
		);
		expect(where).toEqual({
			ang: [10, -170, 0],
			eye: [100, 200, 300],
			fov: 75,
			observerMode: 7,
			team: 1,
		});
		expect(isAt(where, [101, 199, 300], [10.5, 190, 0])).toBe(true);
		expect(isAt(where, [110, 200, 300], [10, -170, 0])).toBe(false);
		expect(isAt(where, [100, 200, 300], [10, -160, 0])).toBe(false);
	});

	test("angle gaps wrap around", () => {
		expect(angleGap(-170, 190)).toBe(0);
		expect(angleGap(359, 1)).toBe(2);
		expect(angleGap(0, 180)).toBe(180);
	});
});
