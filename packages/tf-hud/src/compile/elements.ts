// Applies the layout's screens to the panels: placement, visibility, colour,
// font and element settings, for every element of the catalogue (so the
// minimal and streamer switches reach elements the layout does not list).

import { findScreen, HUD_SCREENS, partFile } from "../catalogue";
import type {
	ElementDef,
	PanelDef,
	PanelRef,
	ScreenId,
	SettingDef,
} from "../catalogue/types";
import { toVdfColour } from "../schema/colour";
import type {
	ElementStyle,
	HudLayout,
	PanelStyle,
	SettingValue,
} from "../schema/layout";
import { forcedBySwitch, panelShown } from "../schema/visibility";
import { sameKey } from "../vdf/model";
import type { PanelWriter } from "./panel-writer";
import type { GlyphFont, SchemeBuilder } from "./scheme";
import { schemeFor } from "./scheme";

/** The font of the crosshair and hitmarker when the layout picks none. */
const DEFAULT_GLYPH_FONT: GlyphFont = { family: "TF2 Build", size: 24 };
const FALLBACK_TEXT_COLOUR = "TanLight";

export interface ElementContext {
	layout: HudLayout;
	/** Scheme colour for big numbers, when the theme sets one. */
	numbers?: string;
	scheme: SchemeBuilder;
	writer: PanelWriter;
}

function settingText(
	ctx: ElementContext,
	def: SettingDef,
	value: SettingValue,
	file: string
): string {
	if (typeof value === "object") {
		return ctx.scheme.fontFor(value, schemeFor(file));
	}
	if (typeof value === "boolean") {
		return value ? "1" : "0";
	}
	if (def.type === "colour") {
		return toVdfColour(String(value));
	}
	return String(value);
}

class ElementApplier {
	readonly #ctx: ElementContext;
	readonly #screen: ScreenId;

	constructor(ctx: ElementContext, screen: ScreenId) {
		this.#ctx = ctx;
		this.#screen = screen;
	}

	/** Writes one panel (and the panels that mirror it); false when it is hidden. */
	#panel(
		def: PanelDef,
		refs: readonly PanelRef[],
		style: PanelStyle | undefined,
		forced = false
	): boolean {
		const [ref] = refs;
		if (!ref) {
			return false;
		}
		const shadow = def.shadow
			? { file: ref.file, panel: def.shadow }
			: undefined;
		const all = shadow ? [...refs, shadow] : refs;
		const { toggles } = this.#ctx.layout;
		if (!panelShown(def, style, toggles, this.#screen, forced)) {
			// A panel TF2 does not have is simply not made.
			if (!def.create) {
				for (const target of all) {
					this.#ctx.writer.hide(target);
				}
			}
			return false;
		}
		const font = this.#font(ref.file, def, style);
		if (def.create) {
			this.#ctx.writer.create(ref, {
				...def.create,
				...(font ? { font } : {}),
			});
		} else if (font) {
			for (const target of all) {
				this.#ctx.writer.font(target, font);
			}
		}
		this.#placeAndPaint(def, refs, shadow, style);
		return true;
	}

	#placeAndPaint(
		def: PanelDef,
		refs: readonly PanelRef[],
		shadow: PanelRef | undefined,
		style: PanelStyle | undefined
	): void {
		const [ref] = refs;
		const placement = style?.placement;
		if (placement && ref) {
			for (const target of refs) {
				this.#ctx.writer.place(target, placement);
			}
			if (shadow) {
				this.#ctx.writer.follow(shadow, ref, placement);
			}
		}
		const colour = this.#colour(def, style);
		if (colour) {
			for (const target of refs) {
				this.#ctx.writer.colour(target, def.paint, colour);
			}
		}
	}

	#font(
		file: string,
		def: PanelDef,
		style: PanelStyle | undefined
	): string | undefined {
		if (style?.font) {
			return this.#ctx.scheme.fontFor(style.font, schemeFor(file));
		}
		return def.create
			? this.#ctx.scheme.glyphFont(DEFAULT_GLYPH_FONT, schemeFor(file))
			: undefined;
	}

	#colour(def: PanelDef, style: PanelStyle | undefined): string | undefined {
		if (style?.colour) {
			return toVdfColour(style.colour);
		}
		return def.number ? this.#ctx.numbers : undefined;
	}

	element(def: ElementDef, style: ElementStyle | undefined): void {
		const forced = forcedBySwitch(this.#ctx.layout, this.#screen, def.id);
		const refs = [{ file: def.file, panel: def.panel }, ...(def.also ?? [])];
		if (!this.#panel(def, refs, style, forced)) {
			return;
		}
		for (const part of def.parts) {
			const file = partFile(def, part);
			this.#panel(part, [{ file, panel: part.panel }], style?.parts?.[part.id]);
		}
		for (const [id, value] of Object.entries(style?.settings ?? {})) {
			const setting = def.settings.find((entry) => entry.id === id);
			if (!setting) {
				continue;
			}
			for (const target of setting.targets ?? refs.slice(0, 1)) {
				this.#ctx.writer.write(
					target,
					setting.key,
					settingText(this.#ctx, setting, value, target.file)
				);
			}
		}
	}
}

export function applyElements(ctx: ElementContext): void {
	for (const screen of HUD_SCREENS) {
		const applier = new ElementApplier(ctx, screen.id);
		const styles = ctx.layout.screens[screen.id]?.elements ?? {};
		for (const def of screen.elements) {
			applier.element(def, styles[def.id]);
		}
	}
}

/**
 * The colour an in-game panel shows when no state colours it: its own colour,
 * the numbers colour for a number, or what TF2 gives it.
 */
export function restingColour(ctx: ElementContext, panel: string): string {
	for (const def of findScreen("game").elements) {
		const part = def.parts.find((entry) =>
			sameKey(entry.panel.at(-1) ?? "", panel)
		);
		if (!part) {
			continue;
		}
		const style = ctx.layout.screens.game?.elements[def.id]?.parts?.[part.id];
		if (style?.colour) {
			return toVdfColour(style.colour);
		}
		if (part.number && ctx.numbers) {
			return ctx.numbers;
		}
		const ref = { file: partFile(def, part), panel: part.panel };
		return ctx.writer.defaultValue(ref, "fgcolor") ?? FALLBACK_TEXT_COLOUR;
	}
	return FALLBACK_TEXT_COLOUR;
}
