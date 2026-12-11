import { describe, expect, test } from "bun:test";

import { tagFromItem } from "@hype/contracts/name-tags";
import { contrastRatio } from "@/lib/contrast";

import {
	TAG_FILL_CREAM,
	TAG_FILL_DARK,
	TAG_MIN_CONTRAST,
	tagStyle,
	themed,
} from "./tag-style";

// Real legacy items (Website items table), as the API serves them.
const BLACK_KNIGHT = tagFromItem({
	function: "FFFFFF",
	name: "Name Tag: #5773f1Bl#6a74eea#7374ecck Knight",
});
const RAINBOW = tagFromItem({
	function: "FFFFFF",
	name: "Name Tag: R#FFA500ain#00BFFFbow",
});
const DARK = tagFromItem({ function: "252424", name: "Name Tag: Dark" });
const ESQUIRE = tagFromItem({ function: "E7B53B", name: "Name Tag: Esquire" });
const NIGHT = tagFromItem({
	function: "20C4E9",
	name: "Name Tag: Night o#0A567Df th#001F47e",
});

const LIGHT_SURFACE = "#f5f5f5";
const DARK_SURFACE = "#1f1f1f";

describe("tagStyle", () => {
	test("Black Knight keeps its exact legacy blues in both themes", () => {
		const style = tagStyle(BLACK_KNIGHT);
		expect(style.runs.map((r) => r.text).join("")).toBe("Black Knight");
		const legacy = ["#5773f1", "#6a74ee", "#7374ec"];
		expect(style.runs.map((r) => r.color)).toEqual(legacy);
		expect(style.light).toEqual({ colors: legacy, fill: null });
		expect(style.dark).toEqual({ colors: legacy, fill: null });
	});

	test("a white tag sits on the TF2 chat dark in light mode, bare in dark", () => {
		const style = tagStyle(RAINBOW);
		const legacy = ["#ffffff", "#ffa500", "#00bfff"];
		expect(style.light).toEqual({ colors: legacy, fill: TAG_FILL_DARK });
		expect(style.dark).toEqual({ colors: legacy, fill: null });
	});

	test("a near black tag sits on the TF2 cream in dark mode, bare in light", () => {
		const style = tagStyle(DARK);
		expect(style.light).toEqual({ colors: ["#252424"], fill: null });
		expect(style.dark).toEqual({ colors: ["#252424"], fill: TAG_FILL_CREAM });
	});

	test("a tag that reads on the page is left alone", () => {
		const style = tagStyle(ESQUIRE);
		expect(style.dark).toEqual({ colors: ["#e7b53b"], fill: null });
		expect(style.light.fill).toBe(TAG_FILL_DARK);
		expect(style.light.colors).toEqual(["#e7b53b"]);
	});

	test("every run reads in every theme, nudging only what no fill can carry", () => {
		for (const tag of [BLACK_KNIGHT, RAINBOW, DARK, ESQUIRE, NIGHT]) {
			const style = tagStyle(tag);
			for (const [paint, surface] of [
				[style.light, LIGHT_SURFACE],
				[style.dark, DARK_SURFACE],
			] as const) {
				for (const color of paint.colors) {
					expect(
						contrastRatio(color ?? "", paint.fill ?? surface)
					).toBeGreaterThanOrEqual(TAG_MIN_CONTRAST);
				}
			}
		}
		// Night of the: the cyan start is the only run moved, the navy stays.
		const night = tagStyle(NIGHT);
		expect(night.dark.fill).toBe(TAG_FILL_CREAM);
		expect(night.dark.colors.slice(1)).toEqual(["#0a567d", "#001f47"]);
	});
});

describe("themed", () => {
	test("one value when both themes agree, light-dark() when not", () => {
		expect(themed("#ffffff", "#ffffff")).toBe("#ffffff");
		expect(themed(null, null)).toBeUndefined();
		expect(themed(TAG_FILL_DARK, null)).toBe(
			`light-dark(${TAG_FILL_DARK}, transparent)`
		);
	});
});
