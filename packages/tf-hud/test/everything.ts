// A layout that moves every element and every part of the catalogue to its
// own spot, and sets every element setting: the compiler must put each value
// where TF2 reads it.

import { HUD_SCREENS } from "../src/catalogue";
import type { SettingDef } from "../src/catalogue/types";
import type {
	HudLayoutInput,
	PlacementChange,
	SettingValue,
} from "../src/schema/layout";

type ScreenInput = NonNullable<NonNullable<HudLayoutInput["screens"]>["game"]>;
type ElementStyleInput = ScreenInput["elements"][string];

export const EVERYTHING_FONT = "build";

/** A distinct placement for the n-th panel, using all three anchors. */
export function placementFor(index: number): Required<PlacementChange> {
	const aligns = ["start", "center", "end"] as const;
	return {
		tall: 20 + index,
		wide: 10 + index,
		x: { align: aligns[index % 3] ?? "start", offset: index },
		y: { align: aligns[(index + 1) % 3] ?? "start", offset: index + 1 },
	};
}

export function settingValueFor(setting: SettingDef): SettingValue {
	switch (setting.type) {
		case "bool":
			return true;
		case "colour":
			return "#12ab34";
		case "font":
			return { font: EVERYTHING_FONT, size: 17 };
		case "text":
			return "o".repeat(setting.min ?? 1);
		default:
			return setting.max ?? 1;
	}
}

export function everythingLayout(): HudLayoutInput {
	let index = 0;
	const screens: NonNullable<HudLayoutInput["screens"]> = {};
	for (const screen of HUD_SCREENS) {
		const elements: Record<string, ElementStyleInput> = {};
		for (const element of screen.elements) {
			index += 1;
			const placement = placementFor(index);
			const parts: Record<
				string,
				{ placement: ReturnType<typeof placementFor> }
			> = {};
			for (const part of element.parts) {
				index += 1;
				parts[part.id] = { placement: placementFor(index) };
			}
			const settings = Object.fromEntries(
				element.settings.map((setting) => [
					setting.id,
					settingValueFor(setting),
				])
			);
			elements[element.id] = { parts, placement, settings };
		}
		screens[screen.id] = { elements };
	}
	return {
		fonts: [{ builtin: "tf2build", id: EVERYTHING_FONT, kind: "builtin" }],
		name: "Everything Moved",
		schemaVersion: 1,
		screens,
	};
}
