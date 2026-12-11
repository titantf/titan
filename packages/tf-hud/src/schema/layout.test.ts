import { describe, expect, test } from "bun:test";

import { HUD_PRESETS } from "../presets/presets";
import { toVdfColour } from "./colour";
import type { HudLayoutInput } from "./layout";
import { HUD_LAYOUT_VERSION, hudLayoutSchema } from "./layout";

const MINIMAL: HudLayoutInput = {
	name: "Mine",
	schemaVersion: HUD_LAYOUT_VERSION,
};

function issuesOf(input: unknown): string[] {
	const result = hudLayoutSchema.safeParse(input);
	return result.success
		? []
		: result.error.issues.map(
				(issue) => `${issue.path.join(".")}: ${issue.message}`
			);
}

function withGame(
	elements: Record<string, unknown>,
	extra: Partial<HudLayoutInput> = {}
): unknown {
	return { ...MINIMAL, ...extra, screens: { game: { elements } } };
}

describe("hudLayoutSchema", () => {
	test("fills defaults for a bare layout", () => {
		const layout = hudLayoutSchema.parse(MINIMAL);
		expect(layout.ratio).toBe("16x9");
		expect(layout.fonts).toEqual([]);
		expect(layout.screens).toEqual({});
		expect(layout.toggles).toEqual({
			hitmarker: false,
			minmode: false,
			streamer: false,
			transparent: false,
		});
		expect(layout.theme).toEqual({ colours: {}, fonts: {} });
	});

	test("every preset is a valid layout and survives a JSON round trip", () => {
		expect(HUD_PRESETS.length).toBeGreaterThanOrEqual(3);
		for (const preset of HUD_PRESETS) {
			const again = hudLayoutSchema.parse(
				JSON.parse(JSON.stringify(preset.layout))
			);
			expect(again).toEqual(preset.layout);
		}
	});

	test("rejects another schema version and unknown keys", () => {
		expect(issuesOf({ ...MINIMAL, schemaVersion: 2 })).not.toEqual([]);
		expect(issuesOf({ ...MINIMAL, extra: true })).not.toEqual([]);
		expect(
			issuesOf(withGame({ health: { placement: { left: 3 } } }))
		).not.toEqual([]);
	});

	test("checks screens, elements, parts and settings against the catalogue", () => {
		expect(
			issuesOf({ ...MINIMAL, screens: { lobby: { elements: {} } } })
		).not.toEqual([]);
		expect(issuesOf(withGame({ jetpack: {} }))).toEqual([
			"screens.game.elements.jetpack: The game screen has no element jetpack",
		]);
		expect(issuesOf(withGame({ health: { parts: { wings: {} } } }))).toEqual([
			"screens.game.elements.health.parts.wings: Health has no part wings",
		]);
		expect(
			issuesOf(withGame({ killfeed: { settings: { speed: 3 } } }))
		).toEqual([
			"screens.game.elements.killfeed.settings.speed: Kill feed has no setting speed",
		]);
	});

	test("checks setting types and ranges", () => {
		const bad = (settings: Record<string, unknown>) =>
			issuesOf(withGame({ killfeed: { settings } }));
		expect(bad({ lines: 4 })).toEqual([]);
		expect(bad({ lines: 40 })).toHaveLength(1);
		expect(bad({ lines: 2.5 })).toHaveLength(1);
		expect(bad({ rightAligned: "yes" })).toHaveLength(1);
		expect(bad({ blue: "#7aa5c0" })).toEqual([]);
		expect(bad({ blue: "blue" })).toHaveLength(1);
		expect(
			issuesOf(withGame({ crosshair: { settings: { glyph: "+++++" } } }))
		).toHaveLength(1);
		expect(
			issuesOf(withGame({ crosshair: { settings: { glyph: 'a"' } } }))
		).not.toEqual([]);
	});

	test("checks fonts are listed once and fit the panel", () => {
		const fonts: HudLayoutInput["fonts"] = [
			{ builtin: "tf2build", id: "build", kind: "builtin" },
		];
		const value = { font: { font: "build", size: 30 } };
		expect(
			issuesOf(withGame({ health: { parts: { value } } }, { fonts }))
		).toEqual([]);
		expect(
			issuesOf(
				withGame(
					{
						health: { parts: { value: { font: { font: "comic", size: 30 } } } },
					},
					{ fonts }
				)
			)
		).toEqual([
			"screens.game.elements.health.parts.value.font.font: No font with id comic in this layout",
		]);
		expect(
			issuesOf(withGame({ health: { parts: { cross: value } } }, { fonts }))
		).toEqual([
			"screens.game.elements.health.parts.cross.font: Health cross shows no text",
		]);
		expect(
			issuesOf({ ...MINIMAL, fonts: [...(fonts ?? []), ...(fonts ?? [])] })
		).toHaveLength(1);
		expect(
			issuesOf({ ...MINIMAL, theme: { fonts: { numbers: "missing" } } })
		).toHaveLength(1);
	});

	test("colours only go where a panel paints", () => {
		expect(issuesOf(withGame({ health: { colour: "#ffffff" } }))).toEqual([
			"screens.game.elements.health.colour: Health takes no colour",
		]);
		expect(
			issuesOf(withGame({ health: { parts: { value: { colour: "#fff" } } } }))
		).not.toEqual([]);
	});

	test("refuses names a HUD file cannot hold", () => {
		expect(issuesOf({ ...MINIMAL, name: 'My "HUD"' })).not.toEqual([]);
		expect(issuesOf({ ...MINIMAL, name: "" })).not.toEqual([]);
		expect(issuesOf({ ...MINIMAL, name: "x".repeat(49) })).not.toEqual([]);
	});
});

describe("toVdfColour", () => {
	test("writes R G B A with full alpha by default", () => {
		expect(toVdfColour("#ebe2ca")).toBe("235 226 202 255");
		expect(toVdfColour("#FF000080")).toBe("255 0 0 128");
	});
});
