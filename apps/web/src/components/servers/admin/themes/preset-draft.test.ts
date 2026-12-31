/// <reference types="bun" />

import { expect, test } from "bun:test";
import { PLAIN_THEME_LOOK } from "@hype/contracts/staff-server-theme-looks";

import { isPresetChanged } from "./preset-draft";
import { withFogColor, withWeather } from "./preset-model";

const FIRST = { look: PLAIN_THEME_LOOK, title: "Quiet woods" };

test("a preset is changed by its name or any part of its look", () => {
	expect(isPresetChanged(FIRST, FIRST)).toBe(false);
	expect(isPresetChanged({ ...FIRST, title: "Woods" }, FIRST)).toBe(true);
	const rain = withWeather(FIRST.look, "rain", 3);
	expect(isPresetChanged({ ...FIRST, look: rain }, FIRST)).toBe(true);
	const fog = withFogColor(FIRST.look.fog, "#040508");
	expect(
		isPresetChanged({ ...FIRST, look: { ...FIRST.look, fog } }, FIRST)
	).toBe(true);
});

test("a choice taken back is no change", () => {
	const rain = withWeather(FIRST.look, "rain", 3);
	const dry = withWeather(rain, "rain", FIRST.look.weather.rain);
	expect(isPresetChanged({ look: dry, title: "Quiet woods " }, FIRST)).toBe(
		false
	);
	const { colors, ...rest } = FIRST.look;
	expect(isPresetChanged({ ...FIRST, look: { ...rest, colors } }, FIRST)).toBe(
		false
	);
});
