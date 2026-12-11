import { describe, expect, test } from "bun:test";

import { hasHudBase, NO_BASE_REASON, testBase } from "../../test/base";
import { describeDefaults, missingPanels } from "../compile/defaults";
import { claimedPanels, findElement, HUD_SCREENS } from ".";
import { SCREEN_IDS } from "./types";

/** Designer's ScreenId and element ids (hud-data.ts in the party.tf design screens). */
const DESIGNER_ELEMENTS = {
	classes: ["loadout"],
	game: [
		"health",
		"ammo",
		"timer",
		"killfeed",
		"crosshair",
		"damage",
		"uber",
		"chat",
	],
	menu: ["logo"],
	scores: ["scoreboard"],
} as const;

function duplicates(ids: readonly string[]): string[] {
	return ids.filter((id, index) => ids.indexOf(id) !== index);
}

describe("catalogue", () => {
	test("lists every screen once", () => {
		expect(HUD_SCREENS.map((screen) => screen.id).sort()).toEqual(
			[...SCREEN_IDS].sort()
		);
	});

	test("ids are unique within a screen and within an element", () => {
		for (const screen of HUD_SCREENS) {
			expect(duplicates(screen.elements.map((element) => element.id))).toEqual(
				[]
			);
			for (const element of screen.elements) {
				expect(duplicates(element.parts.map((part) => part.id))).toEqual([]);
				expect(
					duplicates(element.settings.map((setting) => setting.id))
				).toEqual([]);
			}
		}
	});

	test("no panel belongs to two elements, parts or shadows", () => {
		const keys = HUD_SCREENS.flatMap((screen) => screen.elements)
			.flatMap(claimedPanels)
			.filter(({ role }) => role !== "setting")
			.map(({ ref }) => `${ref.file}: ${ref.panel.join("/")}`.toLowerCase());
		expect(duplicates(keys)).toEqual([]);
	});

	test("game paths are lower case, as Linux TF2 needs", () => {
		for (const screen of HUD_SCREENS) {
			for (const element of screen.elements) {
				const files = [
					element.file,
					element.partsFile,
					...element.parts.map((part) => part.file),
				];
				for (const file of files) {
					expect(file ?? "").toBe((file ?? "").toLowerCase());
				}
			}
		}
	});

	test("covers Designer's screens and elements", () => {
		for (const [screen, ids] of Object.entries(DESIGNER_ELEMENTS)) {
			for (const id of ids) {
				expect(
					findElement(screen as keyof typeof DESIGNER_ELEMENTS, id)
				).toBeDefined();
			}
		}
	});
});

describe.skipIf(!hasHudBase)(
	`catalogue against TF2's files (${NO_BASE_REASON})`,
	() => {
		test("every element, part, shadow and setting target exists in the default HUD", () => {
			expect(missingPanels(testBase())).toEqual([]);
		});

		test("describes TF2's default place of each element", () => {
			const defaults = describeDefaults(testBase());
			expect(defaults.game.health).toMatchObject({
				tall: "120",
				wide: "250",
				xpos: "0",
				ypos: "r120",
			});
			expect(defaults.game.health?.parts.value).toMatchObject({
				colour: "117 107 94 255",
				face: { family: "TF2", tall: 16, weight: 500 },
				font: "HudClassHealth",
				textAlignment: "center",
				xpos: "76",
			});
			// Chat panels read their fonts from chatscheme.res, not clientscheme.res.
			expect(defaults.game.chat?.parts.history?.face).toMatchObject({
				family: "Verdana",
				tall: 12,
			});
			expect(defaults.game.crosshair?.colour).toBe("242 242 242 255");
			expect(defaults.game.killfeed?.settings).toMatchObject({
				lineHeight: { value: "16" },
				lines: { value: "4" },
				rightAligned: { value: "1" },
			});
			// A panel the HUD creates takes its setting from the catalogue's keys.
			expect(defaults.game.crosshair?.settings.glyph?.value).toBe("+");
			expect(defaults.game.crosshair).toMatchObject({
				xpos: "c-25",
				ypos: "c-25",
			});
			for (const screen of HUD_SCREENS) {
				for (const element of screen.elements) {
					expect(defaults[screen.id][element.id]).toBeDefined();
				}
			}
		});
	}
);
