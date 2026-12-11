// Edits of a HudLayout, each returning a new layout. A layout lists only
// what the user changed, so every edit prunes what it leaves empty: an
// element back at TF2's default disappears from the layout again.

import {
	type BuiltinFontId,
	type ElementStyle,
	type FontRole,
	type FontSource,
	type FontStyle,
	HUD_LAYOUT_VERSION,
	type HudLayout,
	type PanelStyle,
	type PlacementChange,
	type ScreenId,
	type SettingValue,
	type ThemeColour,
} from "@hype/tf-hud";

/** One panel of a screen: an element, or one of its parts. */
export interface Target {
	element: string;
	part?: string;
	screen: ScreenId;
}

export function sameTarget(a: Target | undefined, b: Target | undefined) {
	return (
		a?.screen === b?.screen && a?.element === b?.element && a?.part === b?.part
	);
}

/**
 * The key a panel is filed under in the tables of drawings, sample text and
 * moments: "screen:element" or "screen:element.part".
 */
export function panelKey(
	screen: string,
	element: string,
	part?: string
): string {
	return part ? `${screen}:${element}.${part}` : `${screen}:${element}`;
}

export const DEFAULT_NAME = "My HUD";

export function emptyLayout(name = DEFAULT_NAME): HudLayout {
	return {
		fonts: [],
		name,
		ratio: "16x9",
		schemaVersion: HUD_LAYOUT_VERSION,
		screens: {},
		theme: { colours: {}, fonts: {} },
		toggles: {
			hitmarker: false,
			minmode: false,
			streamer: false,
			transparent: false,
		},
	};
}

/** An object without its undefined values and empty objects. */
function pruned<T extends object>(value: T): T | undefined {
	const entries = Object.entries(value).filter(
		([, entry]) =>
			entry !== undefined &&
			!(
				typeof entry === "object" &&
				entry !== null &&
				!Array.isArray(entry) &&
				Object.keys(entry).length === 0
			)
	);
	return entries.length > 0 ? (Object.fromEntries(entries) as T) : undefined;
}

/** A copy of a record with one entry set, or left out when the value is undefined. */
function withEntry<V>(
	record: Readonly<Record<string, V>> | undefined,
	key: string,
	value: V | undefined
): Record<string, V> {
	const next: Record<string, V> = { ...record };
	if (value === undefined) {
		delete next[key];
	} else {
		next[key] = value;
	}
	return next;
}

export function elementStyle(
	layout: HudLayout,
	screen: ScreenId,
	element: string
): ElementStyle | undefined {
	return layout.screens[screen]?.elements[element];
}

export function panelStyle(
	layout: HudLayout,
	target: Target
): PanelStyle | undefined {
	const style = elementStyle(layout, target.screen, target.element);
	return target.part ? style?.parts?.[target.part] : style;
}

function withElement(
	layout: HudLayout,
	screen: ScreenId,
	element: string,
	style: ElementStyle | undefined
): HudLayout {
	const elements = { ...layout.screens[screen]?.elements };
	const kept = style && pruned(style);
	if (kept) {
		elements[element] = kept;
	} else {
		delete elements[element];
	}
	const screens = { ...layout.screens };
	if (Object.keys(elements).length > 0) {
		screens[screen] = { elements };
	} else {
		delete screens[screen];
	}
	return { ...layout, screens };
}

/** Changes one panel's style; the change returns what to keep. */
export function updatePanel(
	layout: HudLayout,
	target: Target,
	change: (style: PanelStyle) => PanelStyle
): HudLayout {
	const style = elementStyle(layout, target.screen, target.element) ?? {};
	if (!target.part) {
		const { parts, settings, ...own } = style;
		const next = pruned(change(own)) ?? {};
		return withElement(layout, target.screen, target.element, {
			...next,
			...(parts ? { parts } : {}),
			...(settings ? { settings } : {}),
		});
	}
	const next = pruned(change(style.parts?.[target.part] ?? {}));
	return withElement(layout, target.screen, target.element, {
		...style,
		parts: withEntry(style.parts, target.part, next),
	});
}

export function setPlacement(
	layout: HudLayout,
	target: Target,
	change: PlacementChange
): HudLayout {
	return updatePanel(layout, target, (style) => ({
		...style,
		placement: pruned({ ...style.placement, ...change }),
	}));
}

export function setVisible(
	layout: HudLayout,
	target: Target,
	visible: boolean | undefined
): HudLayout {
	return updatePanel(layout, target, (style) => ({ ...style, visible }));
}

export function setColour(
	layout: HudLayout,
	target: Target,
	colour: string | undefined
): HudLayout {
	return updatePanel(layout, target, (style) => ({ ...style, colour }));
}

export function setFontStyle(
	layout: HudLayout,
	target: Target,
	font: FontStyle | undefined
): HudLayout {
	return updatePanel(layout, target, (style) => ({ ...style, font }));
}

export function setSetting(
	layout: HudLayout,
	screen: ScreenId,
	element: string,
	id: string,
	value: SettingValue | undefined
): HudLayout {
	const style = elementStyle(layout, screen, element) ?? {};
	return withElement(layout, screen, element, {
		...style,
		settings: withEntry(style.settings, id, value),
	});
}

/** Puts one element, with its parts and settings, back to TF2's default. */
export function resetElement(
	layout: HudLayout,
	screen: ScreenId,
	element: string
): HudLayout {
	return withElement(layout, screen, element, undefined);
}

/** Puts one part back to TF2's default. */
export function resetPart(layout: HudLayout, target: Target): HudLayout {
	return updatePanel(layout, target, () => ({}));
}

export function resetScreen(layout: HudLayout, screen: ScreenId): HudLayout {
	const screens = { ...layout.screens };
	delete screens[screen];
	return { ...layout, screens };
}

export function setThemeColour(
	layout: HudLayout,
	key: ThemeColour,
	hex: string | undefined
): HudLayout {
	const colours = withEntry(layout.theme.colours, key, hex);
	return { ...layout, theme: { ...layout.theme, colours } };
}

/** Adds a font source unless one with its id is there. */
export function withFont(layout: HudLayout, source: FontSource): HudLayout {
	if (layout.fonts.some((font) => font.id === source.id)) {
		return layout;
	}
	return { ...layout, fonts: [...layout.fonts, source] };
}

/** The layout's source for a built in font, added under the font's own id if it has none. */
export function withBuiltin(
	layout: HudLayout,
	builtin: BuiltinFontId
): { id: string; layout: HudLayout } {
	const found = layout.fonts.find(
		(font) => font.kind === "builtin" && font.builtin === builtin
	);
	if (found) {
		return { id: found.id, layout };
	}
	return {
		id: builtin,
		layout: withFont(layout, { builtin, id: builtin, kind: "builtin" }),
	};
}

export function setName(layout: HudLayout, name: string): HudLayout {
	return { ...layout, name };
}

export function setRatio(
	layout: HudLayout,
	ratio: HudLayout["ratio"]
): HudLayout {
	return { ...layout, ratio };
}

export function setRoleFont(
	layout: HudLayout,
	role: FontRole,
	source: FontSource | undefined
): HudLayout {
	const next = source ? withFont(layout, source) : layout;
	const fonts = withEntry(next.theme.fonts, role, source?.id);
	return { ...next, theme: { ...next.theme, fonts } };
}

function isFontStyle(value: SettingValue): value is FontStyle {
	return typeof value === "object";
}

function withoutFontIn<T extends PanelStyle>(style: T, id: string): T {
	return style.font?.font === id ? { ...style, font: undefined } : style;
}

function withoutFontInElement(style: ElementStyle, id: string): ElementStyle {
	const parts = Object.fromEntries(
		Object.entries(style.parts ?? {}).map(([key, part]) => [
			key,
			pruned(withoutFontIn(part, id)) ?? {},
		])
	);
	const settings = Object.fromEntries(
		Object.entries(style.settings ?? {}).filter(
			([, value]) => !(isFontStyle(value) && value.font === id)
		)
	);
	return { ...withoutFontIn(style, id), parts, settings };
}

/** Drops a font and every use of it, so the layout stays valid. */
export function removeFont(layout: HudLayout, id: string): HudLayout {
	let next: HudLayout = {
		...layout,
		fonts: layout.fonts.filter((font) => font.id !== id),
		theme: {
			...layout.theme,
			fonts:
				pruned(
					Object.fromEntries(
						Object.entries(layout.theme.fonts).filter(([, font]) => font !== id)
					)
				) ?? {},
		},
	};
	for (const [screen, entry] of Object.entries(layout.screens)) {
		for (const [element, style] of Object.entries(entry?.elements ?? {})) {
			next = withElement(
				next,
				screen as ScreenId,
				element,
				withoutFontInElement(style, id)
			);
		}
	}
	return next;
}

export function setToggle(
	layout: HudLayout,
	id: keyof HudLayout["toggles"],
	on: boolean
): HudLayout {
	return { ...layout, toggles: { ...layout.toggles, [id]: on } };
}
