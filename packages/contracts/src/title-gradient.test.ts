import { describe, expect, test } from "bun:test";
import { PLAYER_REGIONS } from "./player-regions";
import { TITLE_FUNCTION_FORMAT } from "./staff-item-kind-title";
import { composeItemFunction, parseItemFunction } from "./staff-item-kinds";
import { contrastOnBlack, GAME_MIN_CONTRAST } from "./title-colour";
import {
	blendTitleGradient,
	catalogueTitleGradient,
	DAILY_TITLE_GRADIENTS,
	formatTitleGradient,
	gameTitleGradient,
	mixTitleColours,
	parseTitleGradient,
	presetTitleGradient,
	REGION_TITLE_GRADIENTS,
	TITAN_PLUS_GRADIENT,
	titleGradient,
	titleGradientColourAt,
	titleGradientOf,
	titleGradientStyle,
} from "./title-gradient";
import {
	ALL_TITLES,
	DAILY_TITLE_IDS,
	regionOfTitle,
	TITLE_TONE_HEX,
} from "./titles-catalog";

describe("title gradient specs (#1343)", () => {
	test("a spec reads back into the same gradient", () => {
		const gradient = parseTitleGradient("sweep 7 9effef #D1FFD6 FFF8AD");
		expect(gradient).toEqual({
			mode: "sweep",
			period: 7,
			stops: ["9EFFEF", "D1FFD6", "FFF8AD"],
		});
		expect(formatTitleGradient(gradient as never)).toBe(
			"sweep 7 9EFFEF D1FFD6 FFF8AD"
		);
		expect(parseTitleGradient("pulse 4.25 FF0000 00FF00")?.period).toBe(4.3);
	});

	test("anything else is no gradient", () => {
		for (const spec of [
			"",
			null,
			undefined,
			"FF0000",
			"sweep",
			"sweep 7 FF0000",
			"spin 7 FF0000 00FF00",
			"sweep fast FF0000 00FF00",
			"sweep 7 FF0000 nope",
			`sweep 7 ${"FF0000 ".repeat(9)}`,
		]) {
			expect(parseTitleGradient(spec)).toBeNull();
		}
	});

	test("the loop stays between 2 and 30 seconds", () => {
		expect(titleGradient("pulse", ["FF0000", "00FF00"], 0.5)?.period).toBe(2);
		expect(titleGradient("pulse", ["FF0000", "00FF00"], 99)?.period).toBe(30);
	});
});

describe("presets", () => {
	test("the Titan+ title keeps its seven stops and 7 s sweep", () => {
		expect(presetTitleGradient("plus")).toBe(TITAN_PLUS_GRADIENT);
		expect(TITAN_PLUS_GRADIENT.stops).toHaveLength(7);
		expect(TITAN_PLUS_GRADIENT.mode).toBe("sweep");
		expect(TITAN_PLUS_GRADIENT.period).toBe(7);
	});

	test("every title of the day has its own valid gradient", () => {
		const specs = new Set<string>();
		for (const id of DAILY_TITLE_IDS) {
			const gradient = presetTitleGradient(`leaderboard.daily.${id}`);
			expect(gradient).toBe(DAILY_TITLE_GRADIENTS[id]);
			const spec = formatTitleGradient(gradient as never);
			expect(parseTitleGradient(spec)).toEqual(gradient as never);
			specs.add(spec);
		}
		expect(specs.size).toBe(DAILY_TITLE_IDS.length);
	});

	test("every region owner has its own gradient, starting on its tone (#1432)", () => {
		const specs = new Set<string>();
		for (const { id } of PLAYER_REGIONS) {
			const gradient = presetTitleGradient(`leaderboard.region.${id}`);
			expect(gradient).toBe(REGION_TITLE_GRADIENTS[id]);
			expect(gradient?.stops[0]).toBe(TITLE_TONE_HEX[id]);
			specs.add(formatTitleGradient(gradient as never));
		}
		expect(specs.size).toBe(PLAYER_REGIONS.length);
	});

	test("a catalogue id finds the same gradient as its item's key", () => {
		for (const { id } of ALL_TITLES) {
			const region = regionOfTitle(id);
			const key = region
				? `leaderboard.region.${region}`
				: `leaderboard.daily.${id}`;
			expect(catalogueTitleGradient(id)).not.toBeNull();
			expect(catalogueTitleGradient(id)).toBe(presetTitleGradient(key));
		}
		expect(catalogueTitleGradient("nope")).toBeNull();
		expect(catalogueTitleGradient("region-owner:nope")).toBeNull();
	});

	test("every preset stop reads on black, so the game draws them as they are", () => {
		for (const gradient of [
			TITAN_PLUS_GRADIENT,
			...Object.values(DAILY_TITLE_GRADIENTS),
			...Object.values(REGION_TITLE_GRADIENTS),
		]) {
			for (const stop of gradient.stops) {
				expect(contrastOnBlack(stop) ?? 0).toBeGreaterThanOrEqual(
					GAME_MIN_CONTRAST
				);
			}
			expect(gameTitleGradient(gradient)).toEqual(gradient);
		}
	});

	test("other keys have none; a title's own spec counts after the preset", () => {
		expect(presetTitleGradient("role.admin")).toBeNull();
		expect(presetTitleGradient("leaderboard.daily.nope")).toBeNull();
		expect(presetTitleGradient("leaderboard.region.nope")).toBeNull();
		expect(presetTitleGradient(null)).toBeNull();
		expect(titleGradientOf({ gradient: "pulse 5 FF0000 0000FF" })?.mode).toBe(
			"pulse"
		);
		expect(
			titleGradientOf({ gradient: "pulse 5 FF0000 0000FF", key: "plus" })
		).toBe(TITAN_PLUS_GRADIENT);
		expect(titleGradientOf({ gradient: "FF0000" })).toBeNull();
	});
});

describe("colours", () => {
	test("dark stops are lifted for the game", () => {
		const lifted = gameTitleGradient(
			titleGradient("sweep", ["000080", "FFFFFF"]) as never
		);
		expect(
			contrastOnBlack(lifted.stops[0] as string) ?? 0
		).toBeGreaterThanOrEqual(GAME_MIN_CONTRAST);
		expect(lifted.stops[1]).toBe("FFFFFF");
	});

	test("the game's colour at a time and a place across the word", () => {
		const g = titleGradient("sweep", ["FF0000", "0000FF"], 4) as never;
		expect(titleGradientColourAt(g, 0)).toBe("FF0000");
		expect(titleGradientColourAt(g, 2)).toBe("0000FF");
		expect(titleGradientColourAt(g, 1)).toBe("800080");
		expect(titleGradientColourAt(g, 4)).toBe("FF0000");
		// The right edge shows what the left edge showed half a loop before.
		expect(titleGradientColourAt(g, 2, 1)).toBe("FF0000");
		const pulse = titleGradient("pulse", ["FF0000", "0000FF"], 4) as never;
		expect(titleGradientColourAt(pulse, 2, 1)).toBe("0000FF");
	});

	test("a full gradient from a few picks", () => {
		expect(blendTitleGradient(["FF0000", "0000FF"], 4)).toEqual([
			"FF0000",
			mixTitleColours("FF0000", "0000FF", 0.5),
			"0000FF",
			mixTitleColours("0000FF", "FF0000", 0.5),
		]);
		expect(blendTitleGradient(["#00FF00"], 3)).toEqual([
			"00FF00",
			"00FF00",
			"00FF00",
		]);
		expect(blendTitleGradient(["nope"], 3)).toEqual([]);
		expect(mixTitleColours("FFFFFF", "FFFFFF", 0.5)).toBe("FFFFFF");
		expect(mixTitleColours("FF0000", "00FF00", 0)).toBe("FF0000");
		expect(mixTitleColours("FF0000", "00FF00", 1)).toBe("00FF00");
	});

	test("the site style closes the strip on the first stop", () => {
		const { className, style } = titleGradientStyle(TITAN_PLUS_GRADIENT);
		expect(className).toBe("title-gradient title-gradient--sweep");
		expect(style["--title-gradient"]).toBe(
			"linear-gradient(90deg, #9EFFEF, #D1FFD6, #FFF8AD, #A3EDFF, #BDBDFF, #FFB8EB, #FFDDA3, #9EFFEF)"
		);
		expect(style["--title-gradient-period"]).toBe("7s");
	});
});
describe("title items in the Item Editor (#1343)", () => {
	test("a title function is one colour or a gradient spec", () => {
		for (const ok of [
			"E7B53B",
			"sweep 7 FF0000 0000FF",
			"pulse 12.5 FF0000 00FF00 0000FF",
			formatTitleGradient(TITAN_PLUS_GRADIENT),
		]) {
			expect(TITLE_FUNCTION_FORMAT.test(ok)).toBe(true);
		}
		for (const bad of [
			"#E7B53B",
			"sweep FF0000 0000FF",
			"sweep 7 FF0000",
			`sweep 7 ${"FF0000 ".repeat(9).trim()}`,
			"spin 7 FF0000 0000FF",
		]) {
			expect(TITLE_FUNCTION_FORMAT.test(bad)).toBe(false);
		}
	});

	test("the editor keeps a spec as written and still upper-cases a colour", () => {
		const spec = "sweep 7 FF0000 0000FF";
		expect(composeItemFunction("title", { color: spec })).toBe(spec);
		expect(parseItemFunction("title", spec)).toEqual({ color: spec });
		expect(composeItemFunction("title", { color: "#e7b53b" })).toBe("E7B53B");
		expect(parseItemFunction("title", "e7b53b")).toEqual({ color: "E7B53B" });
		// Name tags take one colour only.
		expect(parseItemFunction("nameTag", spec)).toEqual({ color: "" });
	});
});
