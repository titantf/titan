// Fonts for the image cards. Satori draws text as paths, so the PNG needs
// nothing installed at render time beyond these files.
//
// The brand fonts are titan.tf's own (apps/web/public/fonts), cut to static
// instances because satori reads neither WOFF2 nor variable fonts (see
// assets/fonts/README.md). They cover Latin only, like the website's subsets,
// so other scripts in player names fall back to the system's Noto Sans
// (Cyrillic, Greek, Vietnamese) and Droid Sans Fallback (Chinese, Japanese,
// Korean). Satori tries the fonts in order for each character. They are read
// once: loading them per render (loadAdditionalAsset) parses megabytes again
// each time. Where a fallback file is missing (a dev machine), those
// characters are left out.
import { readFile } from "node:fs/promises";

import { FONT } from "./theme";

type Weight = 500 | 700 | 800;

export interface CardFont {
	data: Buffer;
	name: string;
	style: "normal";
	weight: Weight;
}

const asset = (file: string) =>
	new URL(`../../assets/fonts/${file}`, import.meta.url);

const BRAND: { file: string; name: string; weight: Weight }[] = [
	{ file: "HankenGrotesk-Medium.ttf", name: FONT.text, weight: 500 },
	{ file: "HankenGrotesk-Bold.ttf", name: FONT.text, weight: 700 },
	{ file: "MonaSans-ExtraBoldWide.ttf", name: FONT.display, weight: 800 },
];

/** System fallbacks in the bot image (Dockerfile, fonts stage), in order. */
export const FALLBACK_FONT_FILES: readonly string[] = [
	"/usr/share/fonts/noto/NotoSans-Bold.ttf",
	"/usr/share/fonts/droid-nonlatin/DroidSansFallbackFull.ttf",
];

/** The brand fonts, then whichever fallback fonts exist. */
export async function loadFonts(
	fallbackFiles: readonly string[] = FALLBACK_FONT_FILES
): Promise<CardFont[]> {
	const brand = await Promise.all(
		BRAND.map(async ({ file, name, weight }) => ({
			data: await readFile(asset(file)),
			name,
			style: "normal" as const,
			weight,
		}))
	);
	const fallbacks = await Promise.all(
		fallbackFiles.map((path, index) =>
			readFile(path).then(
				(data): CardFont => ({
					data,
					name: `Fallback ${index + 1}`,
					style: "normal",
					weight: 700,
				}),
				() => null
			)
		)
	);
	return [...brand, ...fallbacks.filter((f) => f !== null)];
}
