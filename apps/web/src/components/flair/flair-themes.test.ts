// Every profile theme (#1616) is complete: its art is in public/themes, its
// colours are in the stylesheet, Titan Desktop knows where the art is, and its
// text reads by day and by night.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { COMING_THEMES, DRAWN_THEMES } from "@hype/contracts/flair-catalog";

import { flairSlug } from "@/components/flair/flair-model";
import { badwaterArt } from "@/components/flair/living-badwater";
import { carrierArt } from "@/components/flair/living-carrier";
import { casinoArt } from "@/components/flair/living-casino";
import { deepSeaArt } from "@/components/flair/living-deepsea";
import { dodgeballArt } from "@/components/flair/living-dodgeball";
import { dovecoteArt } from "@/components/flair/living-dovecote";
import { egyptArt } from "@/components/flair/living-egypt";
import { eyeaductArt } from "@/components/flair/living-eyeaduct";
import { factoryArt } from "@/components/flair/living-factory";
import { helltowerArt } from "@/components/flair/living-helltower";
import { hydroArt } from "@/components/flair/living-hydro";
import { lanternCreekArt } from "@/components/flair/living-lantern-creek";
import { launchArt } from "@/components/flair/living-launch";
import { mercenaryArt } from "@/components/flair/living-mercenary";
import { pyrolandArt } from "@/components/flair/living-pyroland";
import { rooftopArt } from "@/components/flair/living-rooftop";
import { sawmillArt } from "@/components/flair/living-sawmill";
import { LIVING_VIEWS } from "@/components/flair/living-scene";
import { siegeArt } from "@/components/flair/living-siege";
import { skullArt } from "@/components/flair/living-skull";
import { smissmasArt } from "@/components/flair/living-smissmas";
import { spaceBaseArt } from "@/components/flair/living-space-base";
import { warehouseArt } from "@/components/flair/living-warehouse";
import { workshopArt } from "@/components/flair/living-workshop";
import { layerFiles, THEME_LAYERS } from "@/components/flair/theme-scene";
import { withSiteArt } from "../../../../desktop/site-art";

const read = (path: string) =>
	readFileSync(new URL(path, import.meta.url), "utf8");
const themes = readdirSync(new URL("../../themes/", import.meta.url)).filter(
	(file) => file !== "index.css"
);
const looks = [
	"../../flair-theme-looks.css",
	...themes.map((file) => `../../themes/${file}`),
]
	.map(read)
	.join("\n");
const inPublic = (path: string) =>
	existsSync(new URL(`../../../public${path}`, import.meta.url));

const SLUGS = DRAWN_THEMES.map((theme) => flairSlug(theme.id));
const STILLS = [
	"day",
	"night",
	"day-phone",
	"night-phone",
	"banner-day",
	"banner-night",
	"plate-day",
	"plate-night",
	"backdrop-day",
	"backdrop-night",
	"thumb-day",
	"thumb-night",
	"frame",
];
/** The pieces with art, by class name. */
const PIECES = [
	".flair-frame--theme-",
	".flair-plate--theme-",
	".flair-backdrop--theme-",
	".flair-banner--theme-",
];
const ART_URL = /url\("([^"]+)"\)/g;
const SITE = "https://titan.tf";

const urls = (css: string) =>
	[...css.matchAll(ART_URL)].map((match) => match[1] ?? "");

/** The declarations of one rule of the themes' stylesheets. */
function rule(selector: string): string {
	const start = looks.indexOf(`\n${selector} {`);
	if (start < 0) {
		throw new Error(`${selector} not found`);
	}
	return looks.slice(start, looks.indexOf("}", start));
}

function numberOf(css: string, name: string): number {
	const found = css.match(new RegExp(`--${name}: ([\\d.]+);`));
	if (!found) {
		throw new Error(`--${name} not found`);
	}
	return Number(found[1]);
}

type Oklch = readonly [l: number, c: number, h: number];

function colorOf(css: string, name: string): Oklch {
	const found = css.match(
		new RegExp(`--${name}: oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\);`)
	);
	if (!found) {
		throw new Error(`--${name} not found`);
	}
	return [Number(found[1]), Number(found[2]), Number(found[3])];
}

/** Relative luminance of an OKLCH color, clamped to sRGB. */
function luminance([l, c, h]: Oklch): number {
	const a = c * Math.cos((h * Math.PI) / 180);
	const b = c * Math.sin((h * Math.PI) / 180);
	const x = (l + 0.396_337_777_4 * a + 0.215_803_757_3 * b) ** 3;
	const y = (l - 0.105_561_345_8 * a - 0.063_854_172_8 * b) ** 3;
	const z = (l - 0.089_484_177_5 * a - 1.291_485_548 * b) ** 3;
	const clamp = (value: number) => Math.min(1, Math.max(0, value));
	return (
		0.2126 *
			clamp(4.076_741_662_1 * x - 3.307_711_591_3 * y + 0.230_969_929_2 * z) +
		0.7152 *
			clamp(-1.268_438_004_6 * x + 2.609_757_401_1 * y - 0.341_319_396_5 * z) +
		0.0722 *
			clamp(-0.004_196_086_3 * x - 0.703_418_614_7 * y + 1.707_614_701 * z)
	);
}

function contrast(one: Oklch, two: Oklch): number {
	const a = luminance(one) + 0.05;
	const b = luminance(two) + 0.05;
	return Math.max(a, b) / Math.min(a, b);
}

describe("profile themes", () => {
	test.each(SLUGS)("%s has all its art", (slug) => {
		for (const still of STILLS) {
			expect([still, inPublic(`/themes/${slug}/${still}.webp`)]).toEqual([
				still,
				true,
			]);
		}
	});

	test("a theme that moves has layers for the page and the banner", () => {
		const moving = DRAWN_THEMES.filter((theme) => theme.animated);
		expect(Object.keys(THEME_LAYERS).sort()).toEqual(
			moving.map((theme) => flairSlug(theme.id)).sort()
		);
		for (const [slug, { banner, page }] of Object.entries(THEME_LAYERS)) {
			const files = [
				...banner.map((layer) => layerFiles(slug, layer, true)),
				...page.map((layer) => layerFiles(slug, layer, false)),
			].flatMap(({ day, night }) => [day, night]);
			expect(files.filter((file) => !inPublic(file))).toEqual([]);
		}
	});

	test("every Mythic theme is a living scene (#1782)", () => {
		// The newer Legendary ones are too (#1836).
		const mythic = DRAWN_THEMES.filter((theme) => theme.quality === "Mythic");
		const coming = COMING_THEMES.map((theme) => flairSlug(theme.id));
		const living = Object.keys(LIVING_VIEWS);
		expect(living).toEqual(
			expect.arrayContaining(mythic.map((theme) => flairSlug(theme.id)))
		);
		expect(living).toEqual(expect.arrayContaining(coming));
		expect(living.filter((slug) => !SLUGS.includes(slug))).toEqual([]);
	});

	test("every act has its own pictures (#1782, #1836)", () => {
		const files = [true, false].flatMap((night) =>
			[
				launchArt(true, night),
				launchArt(false, night),
				siegeArt(night),
				skullArt(night),
				carrierArt(night),
				smissmasArt("east")(night),
				smissmasArt("west")(night),
				hydroArt(night),
				egyptArt(night),
				deepSeaArt(night),
				casinoArt(true)(night),
				casinoArt(false)(night),
				dodgeballArt(night),
				dovecoteArt(night),
				eyeaductArt(night),
				factoryArt(night),
				badwaterArt(night),
				sawmillArt(night),
				helltowerArt(night),
				lanternCreekArt(night),
				warehouseArt(night),
				workshopArt(night),
				pyrolandArt(night),
				mercenaryArt(night),
				rooftopArt(night),
				spaceBaseArt(true)(night),
				spaceBaseArt(false)(night),
			].flatMap((art) => Object.values<string>(art))
		);
		expect(files.filter((file) => !inPublic(file))).toEqual([]);
	});

	test("the stylesheets name every piece and only art that exists", () => {
		for (const slug of SLUGS) {
			for (const piece of PIECES) {
				expect(looks).toContain(`\n${piece}${slug} {`);
			}
			expect(looks).toContain(`\n.theme-thumb--${slug} {`);
		}
		expect(urls(looks).filter((url) => !inPublic(url))).toEqual([]);
	});

	test("a frame's light blends with the frame, not with the page (#2157)", () => {
		const base = read("../../flair-themes.css");
		const [, frame] = base.split('[class*="flair-frame--theme-"] {');
		expect(frame?.split("}")[0]).toContain("isolation: isolate");
	});

	test("the site loads the stylesheet of every theme", () => {
		const index = read("../../themes/index.css");
		expect(themes.filter((file) => !index.includes(`"./${file}"`))).toEqual([]);
	});

	test("Titan Desktop gets the art from the site", () => {
		const desktop = urls(withSiteArt(looks));
		expect(desktop).toHaveLength(urls(looks).length);
		expect(desktop.filter((url) => !url.startsWith(`${SITE}/themes/`))).toEqual(
			[]
		);
	});

	test.each(SLUGS)("%s: buttons, links and names read", (slug) => {
		// The lightness of the surfaces is that of flair-themes.css.
		for (const { mode, surfaces } of [
			{ mode: "", surfaces: [0.975, 0.945] },
			{ mode: ".dark ", surfaces: [0.17, 0.235, 0.28] },
		]) {
			const look = rule(`${mode}[data-profile-theme="${slug}"]`);
			const name = rule(`${mode}.flair-name--theme-${slug}`);
			const tint = numberOf(look, "pt-c");
			const hue = numberOf(look, "pt-h");
			for (const l of surfaces) {
				const surface = [l, tint, hue] as const;
				for (const text of [
					colorOf(look, "pt-primary"),
					colorOf(name, "pt-name-1"),
					colorOf(name, "pt-name-2"),
				]) {
					expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
				}
			}
			const onBrand = contrast(colorOf(look, "pt-brand"), [0.21, 0.02, 245]);
			expect(onBrand).toBeGreaterThanOrEqual(4.5);
		}
	});
});
