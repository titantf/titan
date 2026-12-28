// How a member's own profile theme (#1783) is drawn: its colours and pictures
// as custom properties, which flair-themes.css and flair-theme-own.css use the
// way they use a shop theme's. No React state, no DOM.
import {
	SITE_FONT,
	THEME_FONT_PARTS,
	type ThemeFonts,
	themeFontFamily,
	themeFontHref,
} from "@hype/contracts/theme-lettering";
import {
	READY_SCENES,
	readyScenePath,
	type ThemeBlend,
	type ThemeCrop,
	type ThemeLook,
	type ThemeMotion,
	type ThemePalette,
	type ThemeScene,
} from "@hype/contracts/theme-look";
import type { ThemeCards } from "@hype/contracts/theme-parts";
import { groundsOf, themeColours } from "@hype/contracts/theme-readable";
import { sceneThumbPath } from "@hype/contracts/theme-scenery";
import type { CSSProperties } from "react";

import { siteArt } from "@/lib/platform";

import { flairSlug } from "./flair-model";

/** One moving picture over a scene, drawn for one of the shop themes. */
export interface MotionLayer {
	layer: string;
	/** The shop theme whose art it is. */
	slug: string;
}

/** The layers of each effect, back to front. A phone draws one of them. */
export const MOTION_LAYERS: Readonly<
	Record<ThemeMotion, readonly MotionLayer[]>
> = {
	fog: [{ layer: "drift", slug: "halloween" }],
	none: [],
	snow: [
		{ layer: "snow-0", slug: "coldfront" },
		{ layer: "snow-1", slug: "coldfront" },
		{ layer: "snow-2", slug: "coldfront" },
	],
	sparks: [{ layer: "rise", slug: "mvm" }],
	stars: [
		{ layer: "twinkle", slug: "vault" },
		{ layer: "twinkle-b", slug: "vault" },
	],
};

type Vars = Record<`--${string}`, string>;

const url = (path: string): string => `url(${JSON.stringify(siteArt(path))})`;

const paletteVars = (
	time: "day" | "night",
	palette: ThemePalette,
	cards: ThemeLook["cards"]
): Vars =>
	Object.fromEntries(
		Object.entries(
			themeColours(palette, cards && groundsOf(palette, time, cards))
		).map(([name, colour]) => [`--${time}-${name.toLowerCase()}`, colour])
	);

/** The design's colours by day and by night, on the part of the page it dresses. */
export const ownThemeColours = ({
	cards,
	day,
	night,
}: Pick<ThemeLook, "cards" | "day" | "night">): CSSProperties =>
	({
		...paletteVars("day", day, cards),
		...paletteVars("night", night, cards),
	}) as CSSProperties;

/** What a design's fonts put on the part of the page it dresses. */
export interface Lettering {
	/** Stylesheets of the fonts it uses; none for the site's own. */
	sheets: string[];
	/** `data-theme-fonts`: which rules of flair-theme-own.css apply. */
	tokens: string;
	vars: CSSProperties;
}

/** The fonts of a design (#1835), or undefined for the site's own. */
export function lettering(
	fonts: ThemeFonts | undefined
): Lettering | undefined {
	if (!fonts) {
		return;
	}
	const sheets = new Set<string>();
	const tokens: string[] = [];
	const vars: Vars = {};
	for (const part of THEME_FONT_PARTS) {
		const font = fonts[part];
		if (!font) {
			continue;
		}
		tokens.push(part);
		vars[`--theme-${part}-size`] = String(font.size / 100);
		vars[`--theme-${part}-spacing`] = `${font.spacing / 100}em`;
		vars[`--theme-${part}-weight`] = String(font.weight);
		if (font.id !== SITE_FONT) {
			tokens.push(`${part}-face`);
			vars[`--theme-${part}-face`] = `"${themeFontFamily(font.id)}"`;
			sheets.add(themeFontHref(font.id));
		}
	}
	return {
		sheets: [...sheets],
		tokens: tokens.join(" "),
		vars: vars as CSSProperties,
	};
}

const cardVars = (cards: ThemeCards): Vars => ({
	"--cards-alpha": `${cards.alpha}%`,
	"--cards-blur": `${cards.blur}px`,
	"--cards-border": `${cards.border}px`,
	"--cards-corners": `${cards.corners}px`,
	"--cards-shadow": String(cards.shadow / 100),
	"--sheet-alpha": `${cards.page}%`,
});

/**
 * How a design's cards, moves and layout (#1835) are drawn: the names of its
 * choices for `data-theme-parts`, whose rules are in flair-theme-parts.css,
 * and the amounts of its cards.
 */
export function dressing({
	cards,
	layout,
	moves,
}: Pick<ThemeLook, "cards" | "layout" | "moves">): {
	tokens: string | undefined;
	vars: CSSProperties | undefined;
} {
	const tokens = [
		cards && `cards ${cards.style}${cards.page < 100 ? " clear" : ""}`,
		...Object.entries({ ...layout, ...moves }).map(
			([part, choice]) => `${part}-${choice}`
		),
	].filter(Boolean);
	return {
		tokens: tokens.join(" ") || undefined,
		vars: cards && (cardVars(cards) as CSSProperties),
	};
}

const cropVars = ({ x, y, zoom }: ThemeCrop, end = ""): Vars => ({
	[`--at${end}`]: `${x}% ${y}%`,
	[`--zoom${end}`]: String(zoom),
});

const still = (wide: string, phone: string): Vars => ({
	"--day": wide,
	"--day-phone": phone,
	"--night": wide,
	"--night-phone": phone,
});

/**
 * The picture a computer shows for a scene, by night: what the page can ask
 * for early (theme-scene.tsx). None for colours, or for a scene in layers.
 */
export function scenePicture(scene: ThemeScene): string | undefined {
	switch (scene.kind) {
		case "blend":
		case "drawn":
			return;
		case "picture":
			return siteArt(scene.url);
		case "ready": {
			const ready = READY_SCENES.find(({ id }) => id === scene.id);
			return ready && siteArt(readyScenePath(ready));
		}
		default:
			return siteArt(`/themes/${flairSlug(scene.theme)}/night.webp`);
	}
}

/** The pictures of a scene, by day, by night and on a phone. */
export function sceneVars(scene: ThemeScene): CSSProperties {
	switch (scene.kind) {
		case "blend": {
			const blend = ({ from, mid = [], to }: ThemeBlend) =>
				`linear-gradient(${scene.angle}deg, ${[from, ...mid, to].join(", ")})`;
			const [day, night] = [blend(scene.day), blend(scene.night)];
			return {
				"--day": day,
				"--day-phone": day,
				"--night": night,
				"--night-phone": night,
			} as CSSProperties;
		}
		case "drawn": {
			// The small picture; the page draws the scene in layers.
			const [day, night] = [
				url(sceneThumbPath(scene.id, "day")),
				url(sceneThumbPath(scene.id, "night")),
			];
			return {
				"--day": day,
				"--day-phone": day,
				"--night": night,
				"--night-phone": night,
			} as CSSProperties;
		}
		case "picture":
			// Its own box, so it can be moved and brought closer (.theme-picture).
			return {
				...still("none", "none"),
				...cropVars(scene.desktop),
				...cropVars(scene.phone, "-phone"),
				"--picture": url(scene.url),
			} as CSSProperties;
		case "ready": {
			const ready = READY_SCENES.find(({ id }) => id === scene.id);
			return ready
				? (still(
						url(readyScenePath(ready)),
						url(readyScenePath(ready, "phone"))
					) as CSSProperties)
				: {};
		}
		default: {
			const path = `/themes/${flairSlug(scene.theme)}/`;
			return {
				"--day": url(`${path}day.webp`),
				"--day-phone": url(`${path}day-phone.webp`),
				"--night": url(`${path}night.webp`),
				"--night-phone": url(`${path}night-phone.webp`),
			} as CSSProperties;
		}
	}
}
