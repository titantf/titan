// What sets the styles of a TF2 item apart (#7074). A style changes the item's
// model, hides another part of the class, or has other colours; the item data
// says the first two.

import type { CatalogEntry } from "@hype/tf-stage";

import PICTURES from "./style-pictures.json";

type Styled = Pick<CatalogEntry, "b" | "m" | "st">;

export interface StyleLook {
	/** The parts of the class it sets; above 0 hides one. */
	groups: Readonly<Record<string, number>>;
	model: string | undefined;
}

/** The last style of an item; TF2 counts them from 0. */
export const lastStyle = (entry: Styled | undefined): number =>
	Math.max(0, ...Object.keys(entry?.st ?? {}).map(Number));

/** Every style of an item, from the first. */
export const styleLooks = (entry: Styled): StyleLook[] =>
	Array.from({ length: lastStyle(entry) + 1 }, (_, style) => {
		const own = entry.st?.[style];
		return { groups: { ...entry.b, ...own?.b }, model: own?.m ?? entry.m };
	});

/** TF2's names for the parts of a class, in plain words. */
const PARTS: Readonly<Record<string, string>> = {
	arrows: "arrows",
	backpack: "backpack",
	bullets: "bullets",
	darts: "darts",
	dogtags: "dog tags",
	grenades: "grenades",
	hands: "hands",
	hat: "hat",
	head: "head",
	headphones: "headphones",
	medic_backpack: "backpack",
	rightarm: "right arm",
	shoes: "shoes",
	shoes_socks: "shoes",
	whole_head: "head",
};

const inWords = (words: readonly string[]): string =>
	words.length > 1
		? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`
		: (words[0] ?? "");

const sameGroups = (a: StyleLook, b: StyleLook): boolean =>
	[...Object.keys(a.groups), ...Object.keys(b.groups)].every(
		(group) => (a.groups[group] ?? 0) === (b.groups[group] ?? 0)
	);

/** The first style that looks the same in the item data as `style` does. */
function twinOf(looks: readonly StyleLook[], style: number): number {
	const look = looks[style];
	return look
		? looks.findIndex(
				(other) => other.model === look.model && sameGroups(other, look)
			)
		: style;
}

/**
 * What a picture of the item alone cannot show: for styles that share a model,
 * which parts of the class they hide, or that only the colours differ.
 * Undefined where the model says enough.
 */
export function styleNote(
	looks: readonly StyleLook[],
	style: number
): string | undefined {
	const look = looks[style];
	const alike = looks.filter((other) => other.model === look?.model);
	if (!look || alike.length < 2) {
		return;
	}
	const twin = twinOf(looks, style);
	if (twin !== style) {
		return `Style ${twin + 1} in other colours`;
	}
	const groups = new Set(alike.flatMap((other) => Object.keys(other.groups)));
	const differ = [...groups].filter((group) =>
		alike.some(
			(other) => (other.groups[group] ?? 0) !== (look.groups[group] ?? 0)
		)
	);
	const parts = (hidden: boolean) =>
		inWords([
			...new Set(
				differ
					.filter((group) => (look.groups[group] ?? 0) > 0 === hidden)
					.map((group) => PARTS[group] ?? group.replaceAll("_", " "))
			),
		]);
	const hides = parts(true);
	if (hides) {
		return `Hides the class's own ${hides}`;
	}
	const shows = parts(false);
	return shows ? `Shows the class's own ${shows}` : undefined;
}

/** What style-pictures.json says of an item. */
export interface StylePictures {
	/** It has pictures of its own on BLU. */
	blu?: boolean;
	/** It takes paint, so there are pictures to paint. */
	paint?: boolean;
	/** How many styles are in each file. */
	styles: number;
}

const pictures: Partial<Record<string, StylePictures>> = PICTURES;

/** The pictures there are of an item's styles, for a style that has one. Two
 * styles that differ in what the item data does not hold share none. */
export function stylePictures(
	defindex: number,
	looks: readonly StyleLook[],
	style: number
): StylePictures | undefined {
	const has = pictures[defindex];
	return has && style < has.styles && twinOf(looks, style) === style
		? has
		: undefined;
}

/** The file with all styles of an item side by side; with `paint` a white one
 * above and where the paint goes below. */
export const styleSheet = (
	defindex: number | string,
	team: "blu" | "red",
	paint: boolean
): string => `/art/styles/${defindex}-${team}${paint ? "-paint" : ""}.webp`;
