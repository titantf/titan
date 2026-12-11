// The scheme side of a layout: named fonts for every font style the layout
// uses, its colours, the global font roles, and the font files to register.
// Panels name scheme fonts, so a font change on a panel becomes a new scheme
// font plus a "font" key; identical styles share one scheme font.

import { ui } from "../catalogue/define";
import type { FontRole } from "../fonts/builtin";
import { FONT_ROLES } from "../fonts/builtin";
import type { FontStyle } from "../schema/layout";
import { findBlock, findValue, isBlock, sameKey } from "../vdf/model";
import type { BaseView } from "./base-view";
import { HudCompileError } from "./errors";
import type { LoadedFont } from "./fonts";
import type { Overrides } from "./overrides";

export const CLIENT_SCHEME = "resource/clientscheme.res";
export const CHAT_SCHEME = "resource/chatscheme.res";
export type SchemeFile = typeof CLIENT_SCHEME | typeof CHAT_SCHEME;

const CHAT_FILE = ui("basechat");

/** The scheme a panel file reads its fonts and colours from: chat has its own. */
export function schemeFor(file: string): SchemeFile {
	return file === CHAT_FILE ? CHAT_SCHEME : CLIENT_SCHEME;
}

/** Key numbers for our font files, above the ones TF2 registers itself. */
const FIRST_FONT_FILE_KEY = 90;
const DEFAULT_WEIGHT = 500;
const NOT_NAME = /[^a-z0-9]/giu;

export interface GlyphFont {
	family: string;
	outline?: boolean;
	shadow?: boolean;
	size: number;
	weight?: number;
}

interface SchemeFont extends GlyphFont {
	schemes: Set<SchemeFile>;
}

export class SchemeBuilder {
	readonly #loaded: ReadonlyMap<string, LoadedFont>;
	readonly #fonts = new Map<string, SchemeFont>();
	readonly #colours = new Map<string, string>();
	readonly #roles = new Map<FontRole, string>();
	readonly #used = new Set<string>();

	constructor(loaded: ReadonlyMap<string, LoadedFont>) {
		this.#loaded = loaded;
	}

	#font(id: string): LoadedFont {
		const font = this.#loaded.get(id);
		if (!font) {
			throw new HudCompileError(`No font with id ${id} in this layout`);
		}
		this.#used.add(id);
		return font;
	}

	/** The scheme font name for a family and size, defined in the given scheme. */
	glyphFont(style: GlyphFont, scheme: SchemeFile = CLIENT_SCHEME): string {
		const weight = style.weight ?? DEFAULT_WEIGHT;
		const flags = `${style.outline ? "_o" : ""}${style.shadow ? "_s" : ""}`;
		const name = `Titan_${style.family.replace(NOT_NAME, "")}_${style.size}_${weight}${flags}`;
		const existing = this.#fonts.get(name);
		if (existing) {
			existing.schemes.add(scheme);
		} else {
			this.#fonts.set(name, { ...style, schemes: new Set([scheme]), weight });
		}
		return name;
	}

	/** The scheme font name for a layout font style. */
	fontFor(style: FontStyle, scheme: SchemeFile = CLIENT_SCHEME): string {
		const { family } = this.#font(style.font);
		return this.glyphFont({ ...style, family }, scheme);
	}

	/** Defines a scheme colour; returns its name for .res and animation files. */
	colour(name: string, value: string): string {
		this.#colours.set(name, value);
		return name;
	}

	/** Puts a font in place of TF2's family for a role on every screen. */
	role(role: FontRole, fontId: string): void {
		this.#roles.set(role, this.#font(fontId).family);
	}

	/** The uploaded fonts the layout uses, which must ship in the HUD. */
	usedFiles(): { bytes: Uint8Array; family: string; path: string }[] {
		return [...this.#used].flatMap((id) => {
			const font = this.#loaded.get(id);
			return font?.file ? [{ ...font.file, family: font.family }] : [];
		});
	}

	write(base: BaseView, out: Overrides): void {
		for (const [name, value] of this.#colours) {
			out.set(CLIENT_SCHEME, ["Colors"], name, value);
		}
		for (const [name, font] of this.#fonts) {
			for (const scheme of font.schemes) {
				out.create(scheme, ["Fonts", name, "1"], {
					additive: "0",
					antialias: "1",
					dropshadow: font.shadow ? "1" : "0",
					name: font.family,
					outline: font.outline ? "1" : "0",
					tall: String(font.size),
					weight: String(font.weight),
				});
			}
		}
		for (const scheme of [CLIENT_SCHEME, CHAT_SCHEME] as const) {
			this.#writeRoles(base, out, scheme);
		}
		for (const [index, file] of this.usedFiles().entries()) {
			out.create(
				CLIENT_SCHEME,
				["CustomFontFiles", String(FIRST_FONT_FILE_KEY + index)],
				{
					font: file.path,
					name: file.family,
				}
			);
		}
	}

	#writeRoles(base: BaseView, out: Overrides, scheme: SchemeFile): void {
		if (this.#roles.size === 0) {
			return;
		}
		const fonts = findBlock(base.resolved(scheme), "Fonts") ?? [];
		for (const font of fonts) {
			if (!isBlock(font)) {
				continue;
			}
			for (const entry of font.value) {
				const family = isBlock(entry)
					? findValue(entry.value, "name")
					: undefined;
				const role = family ? this.#roleOf(family) : undefined;
				if (role) {
					out.set(scheme, ["Fonts", font.key, entry.key], "name", role);
				}
			}
		}
	}

	#roleOf(family: string): string | undefined {
		for (const [role, replacement] of this.#roles) {
			if (FONT_ROLES[role].some((name) => sameKey(name, family))) {
				return replacement;
			}
		}
	}
}
