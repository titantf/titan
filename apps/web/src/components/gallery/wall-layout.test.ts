import { describe, expect, test } from "bun:test";

import type { GalleryImage } from "./types";
import {
	groupByMonth,
	hashOf,
	imageSrc,
	orderImages,
	sortTime,
	steamTakenAt,
	tileShape,
	titleOf,
	UNITS_PER_COLUMN,
	whenLabel,
	yearOf,
} from "./wall-layout";

const image = (over: Partial<GalleryImage> = {}): GalleryImage => ({
	date: "2021-01-21T11:34:11Z",
	height: 1080,
	id: "b1a15206f126",
	name: "20210121193411_1.jpg",
	width: 1920,
	...over,
});

describe("tileShape", () => {
	test("a 16:9 screenshot keeps one shape for good", () => {
		const first = tileShape(image(), true);
		expect(tileShape(image(), true)).toEqual(first);
		expect(first.rows).toBeGreaterThanOrEqual(3);
	});

	test("16:9 screenshots get several shapes, a few of them two columns wide", () => {
		const shapes = Array.from({ length: 400 }, (_, i) =>
			tileShape(image({ id: `id-${i}` }), true)
		);
		const kinds = new Set(shapes.map((s) => `${s.cols}x${s.rows}`));
		const wide = shapes.filter((s) => s.cols === 2).length;
		expect(kinds.size).toBeGreaterThanOrEqual(5);
		expect(wide).toBeGreaterThan(5);
		expect(wide).toBeLessThan(50);
	});

	test("without varied crops a screenshot is close to its own shape", () => {
		const shape = tileShape(image(), false);
		expect(shape).toEqual({ cols: 1, rows: 3 });
		expect(UNITS_PER_COLUMN / shape.rows).toBeCloseTo(1920 / 1080, 0);
	});

	test("a phone screenshot is tall, a banner is two columns wide", () => {
		expect(tileShape(image({ height: 2160, width: 1080 }), true)).toEqual({
			cols: 1,
			rows: 12,
		});
		expect(tileShape(image({ height: 180, width: 600 }), true)).toEqual({
			cols: 2,
			rows: 4,
		});
	});

	test("a square stays a square", () => {
		expect(tileShape(image({ height: 800, width: 800 }), true)).toEqual({
			cols: 1,
			rows: 6,
		});
	});
});

describe("names", () => {
	test("a Steam screenshot name holds the time taken", () => {
		expect(steamTakenAt("20210121193411_1.jpg")?.toISOString()).toBe(
			"2021-01-21T19:34:11.000Z"
		);
		expect(
			steamTakenAt(
				"6939226.820000039_440_screenshots_20191218125523_1.jpg"
			)?.toISOString()
		).toBe("2019-12-18T12:55:23.000Z");
		expect(steamTakenAt("Movie Night.png")).toBeNull();
	});

	test("real names become titles", () => {
		expect(titleOf("1000 vs 1000.png")).toBe("1000 vs 1000");
		expect(titleOf("10352274.545_MeanwhileatTitanTFHQ.png")).toBe(
			"Meanwhileat Titan TFHQ"
		);
		expect(
			titleOf("11146267.345000058_10563123.750000028_MovieNight2.png")
		).toBe("Movie Night2");
		expect(titleOf("28511983.250000004_Halloween (1).png")).toBe("Halloween");
		expect(titleOf("31846744.424999982_HellishTitans000000.png")).toBe(
			"Hellish Titans"
		);
		expect(titleOf("Leeroy_is_single.png")).toBe("Leeroy is single");
		expect(titleOf("black_theme.png")).toBe("black theme");
	});

	test("screenshot numbers, upload ids and placeholder names give no title", () => {
		for (const name of [
			"20210121193411_1.jpg",
			"203F27C05826547584C5E7A771569D74C2E3A3FF.png",
			"0RXEW0r0SCygrLxKLBYSDQ.png",
			"18940718.555000003_image.png",
			"download (1).png",
			"unknown (52).png",
			"1613276530524_14888580961084563.jpeg",
			"9287wrfh.png",
		]) {
			expect(titleOf(name)).toBeNull();
		}
	});

	test("the label says taken for a Steam name and added for the rest", () => {
		expect(whenLabel(image())).toBe("Taken Jan 21, 2021, 7:34 PM");
		expect(
			whenLabel(
				image({ date: "2019-09-09T11:34:18Z", name: "1000 vs 1000.png" })
			)
		).toBe("Added Sep 9, 2019");
	});
});

describe("order and groups", () => {
	const a = image({ id: "a", name: "20200105120000_1.jpg" });
	const b = image({ id: "b", name: "20210121193411_1.jpg" });
	const c = image({ date: "2021-01-30T08:00:00Z", id: "c", name: "art.png" });

	test("the time taken wins over the file date", () => {
		expect(sortTime(b)).toBe(Date.UTC(2021, 0, 21, 19, 34, 11));
		expect(yearOf(a)).toBe("2020");
	});

	test("newest and oldest", () => {
		expect(orderImages([a, b, c], "newest").map((i) => i.id)).toEqual([
			"c",
			"b",
			"a",
		]);
		expect(orderImages([c, b, a], "oldest").map((i) => i.id)).toEqual([
			"a",
			"b",
			"c",
		]);
	});

	test("a shuffle is the same for the same seed and keeps every picture", () => {
		const many = Array.from({ length: 50 }, (_, i) => image({ id: `p${i}` }));
		const once = orderImages(many, "shuffle", 7).map((i) => i.id);
		expect(orderImages(many, "shuffle", 7).map((i) => i.id)).toEqual(once);
		expect(orderImages(many, "shuffle", 8).map((i) => i.id)).not.toEqual(once);
		expect([...once].sort()).toEqual(many.map((i) => i.id).sort());
	});

	test("consecutive pictures of a month are one section", () => {
		const groups = groupByMonth(orderImages([a, b, c], "newest"), 1);
		expect(groups.map((g) => [g.label, g.images.length])).toEqual([
			["January 2021", 2],
			["January 2020", 1],
		]);
	});

	test("quiet months share a section, named by its span", () => {
		const at = (month: number, day: number, year = 2022) =>
			image({
				id: `${year}-${month}-${day}`,
				name: `${year}${String(month).padStart(2, "0")}${String(day).padStart(2, "0")}120000_1.jpg`,
			});
		const quiet = [at(4, 3), at(3, 9), at(2, 1), at(2, 2)];
		const busy = Array.from({ length: 5 }, (_, i) => at(1, i + 1));
		const older = [at(12, 5, 2021)];
		const groups = groupByMonth([...quiet, ...busy, ...older], 4);
		expect(groups.map((g) => [g.label, g.images.length])).toEqual([
			["February to April 2022", 4],
			["December 2021 to January 2022", 6],
		]);
		expect(groups[0]?.key).toBe("2022-04");
	});
});

test("hash and address", () => {
	expect(hashOf("abc")).toBe(hashOf("abc"));
	expect(hashOf("abc")).not.toBe(hashOf("abd"));
	expect(imageSrc("https://media.titan.tf/gallery", "weare", "b1a1", 480)).toBe(
		"https://media.titan.tf/gallery/weare/480/b1a1.webp"
	);
});
