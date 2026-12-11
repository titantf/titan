// What a panel's scheme names mean: the face, height and weight of the
// font it names and the "R G B A" of its colour, read from the scheme its
// file uses (chat has its own). The builder draws TF2's default HUD with it.

import type { KvPair } from "../vdf/model";
import { findBlock, findValue, isBlock } from "../vdf/model";
import type { BaseView } from "./base-view";
import { schemeFor } from "./scheme";

/** A scheme font as a 480 line tall screen draws it (its first entry). */
export interface SchemeFontDefaults {
	family: string;
	/** Height in 480 units. */
	tall: number;
	/** 0 when the scheme leaves it out; vgui then draws a normal weight. */
	weight: number;
}

const RGBA = /^\s*\d+\s+\d+\s+\d+(?:\s+\d+)?\s*$/u;

export class SchemeLookup {
	readonly #base: BaseView;

	constructor(base: BaseView) {
		this.#base = base;
	}

	#section(file: string, key: string): KvPair[] {
		const scheme = schemeFor(file);
		if (!this.#base.has(scheme)) {
			return [];
		}
		return findBlock(this.#base.resolved(scheme), key) ?? [];
	}

	/** The font a panel of this file names, or undefined when its scheme lacks it. */
	font(file: string, name: string): SchemeFontDefaults | undefined {
		const font = findBlock(this.#section(file, "Fonts"), name);
		const entry = font?.find(isBlock);
		if (!(entry && isBlock(entry))) {
			return;
		}
		const family = findValue(entry.value, "name");
		if (!family) {
			return;
		}
		return {
			family,
			tall: Number(findValue(entry.value, "tall") ?? 0),
			weight: Number(findValue(entry.value, "weight") ?? 0),
		};
	}

	/** A colour as "R G B A": written out already, or a name in the scheme. */
	colour(file: string, value: string): string | undefined {
		if (RGBA.test(value)) {
			return value.trim();
		}
		return findValue(this.#section(file, "Colors"), value);
	}
}
