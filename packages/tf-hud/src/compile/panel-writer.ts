// Writes one change to one panel so it holds in every mode the default HUD
// knows: a key the default also sets as "<key>_minmode" (cl_hud_minmode) or
// inside an if_match / if_mvm style block gets the same value there too,
// otherwise the user's layout would jump back in those modes.

import type { Paint, PanelRef } from "../catalogue/types";
import { formatPos, resolvePos } from "../coords/coords";
import type { PlacementChange } from "../schema/layout";
import { findValue, isBlock } from "../vdf/model";
import type { BaseView } from "./base-view";
import type { Overrides } from "./overrides";

const MINMODE = "_minmode";
const MODE_BLOCK = /^if_/iu;
/** Reference extents for comparing two positions of one panel and its shadow. */
const REFERENCE_WIDE = 854;
const REFERENCE_TALL = 480;

const COLOUR_KEYS: Record<Paint, readonly string[]> = {
	fill: ["bgcolor_override"],
	image: ["drawcolor", "drawcolor_override"],
	none: [],
	text: ["fgcolor", "fgcolor_override"],
};

export class PanelWriter {
	readonly #base: BaseView;
	readonly #out: Overrides;

	constructor(base: BaseView, out: Overrides) {
		this.#base = base;
		this.#out = out;
	}

	/** The default value of a key, as the game reads it on Windows. */
	defaultValue(ref: PanelRef, key: string): string | undefined {
		const panel = this.#base.panel(ref);
		return panel ? findValue(panel, key) : undefined;
	}

	write(ref: PanelRef, key: string, value: string): void {
		this.#out.set(ref.file, ref.panel, key, value);
		const panel = this.#base.panel(ref);
		if (!panel) {
			return;
		}
		if (findValue(panel, `${key}${MINMODE}`) !== undefined) {
			this.#out.set(ref.file, ref.panel, `${key}${MINMODE}`, value);
		}
		for (const mode of panel) {
			if (
				isBlock(mode) &&
				MODE_BLOCK.test(mode.key) &&
				findValue(mode.value, key) !== undefined
			) {
				this.#out.set(ref.file, [...ref.panel, mode.key], key, value);
			}
		}
	}

	create(ref: PanelRef, keys: Readonly<Record<string, string>>): void {
		this.#out.create(ref.file, ref.panel, keys);
	}

	place(ref: PanelRef, placement: PlacementChange): void {
		if (placement.x) {
			this.write(ref, "xpos", formatPos(placement.x));
		}
		if (placement.y) {
			this.write(ref, "ypos", formatPos(placement.y));
		}
		if (placement.wide !== undefined) {
			this.write(ref, "wide", String(placement.wide));
		}
		if (placement.tall !== undefined) {
			this.write(ref, "tall", String(placement.tall));
		}
	}

	/**
	 * Moves a drop shadow with the panel it shadows: the shadow keeps its
	 * default distance from the panel, in the anchor the user chose.
	 */
	follow(shadow: PanelRef, owner: PanelRef, placement: PlacementChange): void {
		const axes = [
			["x", "xpos", "wide", REFERENCE_WIDE],
			["y", "ypos", "tall", REFERENCE_TALL],
		] as const;
		const moved: PlacementChange = {
			tall: placement.tall,
			wide: placement.wide,
		};
		for (const [axis, key, sizeKey, extent] of axes) {
			const pos = placement[axis];
			if (!pos) {
				continue;
			}
			const size = Number.parseInt(
				this.defaultValue(owner, sizeKey) ?? "0",
				10
			);
			const ownPos = this.defaultValue(owner, key) ?? "0";
			const shadowPos = this.defaultValue(shadow, key) ?? ownPos;
			const delta =
				resolvePos(shadowPos, size, extent) - resolvePos(ownPos, size, extent);
			const offset =
				pos.align === "end" ? pos.offset - delta : pos.offset + delta;
			moved[axis] = { align: pos.align, offset: Math.round(offset) };
		}
		this.place(shadow, moved);
	}

	/** Hides a panel for good: code that shows it again still draws nothing at size 0. */
	hide(ref: PanelRef): void {
		this.write(ref, "visible", "0");
		this.write(ref, "enabled", "0");
		this.write(ref, "wide", "0");
		this.write(ref, "tall", "0");
	}

	colour(ref: PanelRef, paint: Paint, value: string): void {
		for (const key of COLOUR_KEYS[paint]) {
			this.write(ref, key, value);
		}
		if (paint === "fill") {
			this.write(ref, "PaintBackground", "1");
		}
	}

	font(ref: PanelRef, schemeFont: string): void {
		this.write(ref, "font", schemeFont);
	}
}
