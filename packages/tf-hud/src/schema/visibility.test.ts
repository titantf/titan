import { describe, expect, test } from "bun:test";

import { findElement } from "../catalogue";
import type { ElementDef, ScreenId } from "../catalogue/types";
import { hudLayoutSchema } from "./layout";
import { forcedBySwitch, hitmarkerEnabled, panelShown } from "./visibility";

function def(screen: ScreenId, id: string): ElementDef {
	const found = findElement(screen, id);
	if (!found) {
		throw new Error(`No ${screen} element ${id}`);
	}
	return found;
}

const OFF = {
	hitmarker: false,
	minmode: false,
	streamer: false,
	transparent: false,
};

describe("panelShown", () => {
	const portrait = def("game", "playerClass");
	const friends = def("menu", "friends");
	const crosshair = def("game", "crosshair");

	test("TF2's panels show unless the layout hides them", () => {
		expect(panelShown(portrait, undefined, OFF, "game")).toBe(true);
		expect(panelShown(portrait, { visible: false }, OFF, "game")).toBe(false);
	});

	test("minimal mode hides in-game decoration only", () => {
		const minmode = { ...OFF, minmode: true };
		expect(panelShown(portrait, undefined, minmode, "game")).toBe(false);
		expect(panelShown(portrait, { visible: true }, minmode, "game")).toBe(true);
		expect(panelShown(friends, undefined, minmode, "menu")).toBe(true);
	});

	test("streamer mode hides what shows who you are", () => {
		const streamer = { ...OFF, streamer: true };
		expect(panelShown(friends, undefined, streamer, "menu")).toBe(false);
		expect(panelShown(friends, { visible: true }, streamer, "menu")).toBe(true);
	});

	test("a panel TF2 does not have exists only when used or forced", () => {
		expect(panelShown(crosshair, undefined, OFF, "game")).toBe(false);
		expect(panelShown(crosshair, {}, OFF, "game")).toBe(true);
		expect(panelShown(crosshair, undefined, OFF, "game", true)).toBe(true);
		expect(panelShown(crosshair, { visible: false }, OFF, "game", true)).toBe(
			false
		);
	});
});

describe("the hitmarker switch", () => {
	const base = { name: "Test", schemaVersion: 1 } as const;

	test("forces the hitmarker in game only", () => {
		const on = hudLayoutSchema.parse({
			...base,
			toggles: { ...OFF, hitmarker: true },
		});
		expect(forcedBySwitch(on, "game", "hitmarker")).toBe(true);
		expect(forcedBySwitch(on, "game", "crosshair")).toBe(false);
		expect(hitmarkerEnabled(on)).toBe(true);
	});

	test("a styled hitmarker is made, a hidden one is not", () => {
		const styled = hudLayoutSchema.parse({
			...base,
			screens: { game: { elements: { hitmarker: { colour: "#ffffff" } } } },
		});
		expect(hitmarkerEnabled(styled)).toBe(true);
		const hidden = hudLayoutSchema.parse({
			...base,
			screens: { game: { elements: { hitmarker: { visible: false } } } },
			toggles: { ...OFF, hitmarker: true },
		});
		expect(hitmarkerEnabled(hidden)).toBe(false);
	});
});
