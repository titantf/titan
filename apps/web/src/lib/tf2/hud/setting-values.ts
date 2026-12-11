// An element setting as the board draws it and the inspector shows it: the
// layout's own value, or what TF2's files set (from the catalogue defaults),
// or nothing when the game keeps its built in value.

import type { FontStyle, HudLayout, SettingValue } from "@hype/tf-hud";
import type { SchemeFontDefaults } from "@hype/tf-hud/server";

import type { BoardElement } from "./frames";
import type { PanelFont } from "./paint";
import { faceFont, styleFont } from "./paint";
import { rgbaColour } from "./scheme";

/** The layout's value of a setting, if the layout sets it. */
export function ownSetting(
	element: BoardElement,
	id: string
): SettingValue | undefined {
	return element.style?.settings?.[id];
}

/** TF2's value of a setting as its file spells it. */
export function defaultSetting(
	element: BoardElement,
	id: string
): string | undefined {
	return element.defaults?.settings[id]?.value;
}

export function settingNumber(
	element: BoardElement,
	id: string,
	fallback: number
): number {
	const own = ownSetting(element, id);
	if (typeof own === "number") {
		return own;
	}
	const value = Number(defaultSetting(element, id));
	return Number.isFinite(value) && defaultSetting(element, id) !== undefined
		? value
		: fallback;
}

export function settingBool(
	element: BoardElement,
	id: string,
	fallback: boolean
): boolean {
	const own = ownSetting(element, id);
	if (typeof own === "boolean") {
		return own;
	}
	const value = defaultSetting(element, id);
	return value === undefined ? fallback : value !== "0";
}

export function settingText(
	element: BoardElement,
	id: string,
	fallback: string
): string {
	const own = ownSetting(element, id);
	if (typeof own === "string") {
		return own;
	}
	return defaultSetting(element, id) ?? fallback;
}

/** A colour setting as CSS: the layout's hex, or TF2's resolved colour. */
export function settingColour(
	element: BoardElement,
	id: string
): string | undefined {
	const own = ownSetting(element, id);
	if (typeof own === "string") {
		return own;
	}
	return rgbaColour(element.defaults?.settings[id]?.colour);
}

/** A font setting as the layout sets it. */
export function settingFontStyle(
	element: BoardElement,
	id: string
): FontStyle | undefined {
	const own = ownSetting(element, id);
	return typeof own === "object" ? own : undefined;
}

/** The scheme font TF2's file names for a font setting. */
export function settingFace(
	element: BoardElement,
	id: string
): SchemeFontDefaults | undefined {
	return element.defaults?.settings[id]?.face;
}

/** A font setting as the board draws it, or the fallback face. */
export function settingFont(
	element: BoardElement,
	id: string,
	layout: HudLayout,
	fallback: SchemeFontDefaults
): PanelFont {
	const own = settingFontStyle(element, id);
	if (own) {
		return styleFont(own, layout);
	}
	return faceFont(settingFace(element, id) ?? fallback, layout);
}
