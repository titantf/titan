// The gradient page (/gradient): the named gradients with a URL slug each,
// the random pick, the `?g=<slug>` lookup and the CSS a visitor copies.
// Unit-tested in gradients.test.ts.

import type { GradientEntry } from "./gradient-list";
import { GRADIENT_LIST } from "./gradient-list";

/** A named gradient with its place in the list and its `?g=` slug. */
export interface Gradient extends GradientEntry {
	/** 0-based place in the list ("Gradient 12 of 356" shows it 1-based). */
	readonly index: number;
	readonly slug: string;
}

/** One colour stop with its position along the gradient, in percent. */
export interface GradientStop {
	readonly color: string;
	readonly position: number;
}

/** The search parameter of a shared gradient link. */
export const GRADIENT_PARAM = "g";

export const GRADIENT_DESCRIPTION = "A random gradient, every time.";

const COMBINING_MARKS = /\p{M}/gu;
const APOSTROPHES = /['’]/gu;
const NON_SLUG = /[^a-z0-9]+/gu;
const EDGE_DASHES = /^-+|-+$/gu;

/** "Ed's Sunset Gradient" → "eds-sunset-gradient", "Black Rosé" → "black-rose". */
export function gradientSlug(name: string): string {
	return name
		.normalize("NFKD")
		.replace(COMBINING_MARKS, "")
		.toLowerCase()
		.replace(APOSTROPHES, "")
		.replace(NON_SLUG, "-")
		.replace(EDGE_DASHES, "");
}

export const GRADIENTS: readonly Gradient[] = GRADIENT_LIST.map(
	(entry, index) => ({ ...entry, index, slug: gradientSlug(entry.name) })
);

const BY_SLUG = new Map(GRADIENTS.map((gradient) => [gradient.slug, gradient]));

/**
 * The gradient a `?g=` value names: its slug, or its name in any case
 * ("Black Rosé", "black rose"). Undefined for anything else.
 */
export function findGradient(
	value: string | null | undefined
): Gradient | undefined {
	return value ? BY_SLUG.get(gradientSlug(value)) : undefined;
}

/**
 * A random gradient. `random` returns a number in [0, 1), like Math.random;
 * `except` (a slug) is never picked, so "New gradient" always changes it.
 */
export function randomGradient(
	random: () => number = Math.random,
	except?: string
): Gradient {
	const skip = except ? BY_SLUG.get(except) : undefined;
	const count = skip ? GRADIENTS.length - 1 : GRADIENTS.length;
	let index = Math.min(count - 1, Math.floor(random() * count));
	if (skip && index >= skip.index) {
		index += 1;
	}
	return GRADIENTS[index] ?? (GRADIENTS[0] as Gradient);
}

/** A colour as the page shows and copies it: in capitals, like the old page. */
export const displayColor = (color: string) => color.toUpperCase();

/** The colour stops, evenly spread from 0 to 100 percent. */
export function gradientStops(gradient: GradientEntry): GradientStop[] {
	const last = Math.max(1, gradient.colors.length - 1);
	return gradient.colors.map((color, i) => ({
		color: displayColor(color),
		position: Math.round((i / last) * 100),
	}));
}

/** The CSS value: "linear-gradient(to right, #00F5A0, #00D9F5)". */
export function gradientCss(gradient: GradientEntry): string {
	return `linear-gradient(to right, ${gradient.colors.map(displayColor).join(", ")})`;
}

/** The CSS a visitor copies: "background: linear-gradient(...);". */
export function gradientDeclaration(gradient: GradientEntry): string {
	return `background: ${gradientCss(gradient)};`;
}

/** The shareable address of a gradient, relative to the site. */
export function gradientPath(gradient: Gradient): string {
	return `/gradient?${GRADIENT_PARAM}=${gradient.slug}`;
}
