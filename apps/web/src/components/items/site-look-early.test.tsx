/// <reference types="bun" />

// A site look above the fold asks for its picture with the HTML (#3100): only
// a stylesheet names it, so it was found late and came after every script.
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	DRAWN_THEMES,
	FLAIR,
	themePieceId,
} from "@hype/contracts/flair-catalog";
import { siteFlairImage } from "@hype/contracts/site-items";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Glob, sleep } from "bun";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ItemImg } from "./item-image";
import { SiteLookArt } from "./site-look-art";

const PRELOAD = /<link rel="preload"[^>]*>/g;
const HREF = /href="([^"]+)"/;

const asked = (art: ReactElement) => {
	const html = renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>{art}</QueryClientProvider>
	);
	return (html.match(PRELOAD) ?? []).map((link) => link.match(HREF)?.[1]);
};

const early = (id: string) =>
	asked(<SiteLookArt id={id} name="Look" priority />);

const inPublic = (path = "/none") =>
	existsSync(new URL(`../../../public${path}`, import.meta.url));

test("a theme and its pieces ask for the picture their style names", () => {
	const src = fileURLToPath(new URL("../..", import.meta.url));
	// Two patterns: Bun's Glob finds nothing for a slash inside braces.
	const css = ["flair-theme-looks.css", "themes/*.css"]
		.flatMap((pattern) => [...new Glob(pattern).scanSync(src)])
		.map((file) => readFileSync(join(src, file), "utf8"))
		.join("\n");
	for (const { id } of DRAWN_THEMES) {
		const ids = [
			id,
			...(["backdrop", "banner", "frame", "nameplate"] as const).map((kind) =>
				String(themePieceId(id, kind))
			),
		];
		for (const look of ids) {
			const [first, ...more] = early(look);
			expect(more).toEqual([]);
			expect(css).toContain(`"${first}"`);
			expect(inPublic(first)).toBe(true);
		}
	}
});

test("a site theme and a drawn look ask for their own file", () => {
	const looks = FLAIR.filter(
		({ drawing, kind }) => drawing || kind === "siteTheme"
	);
	expect(looks.length).toBeGreaterThan(0);
	for (const { id } of looks) {
		const [first, ...more] = early(id);
		expect(more).toEqual([]);
		expect(inPublic(first)).toBe(true);
	}
});

test("only the item picture with priority asks early", async () => {
	const banner = String(themePieceId(DRAWN_THEMES[0]?.id ?? "", "banner"));
	const picture = (priority: boolean) => (
		<ItemImg
			alt="Banner"
			image={siteFlairImage(banner)}
			preview={false}
			priority={priority}
		/>
	);
	// The first one loads the code of the look; the next ones have it.
	asked(picture(true));
	await sleep(0);
	expect(asked(picture(true))).toEqual(early(banner));
	expect(asked(picture(false))).toEqual([]);
});

test("a drawn item with priority asks for its picture and its paint", () => {
	const drawn = (image: string, priority: boolean) =>
		asked(
			<ItemImg
				alt="Veteran"
				image={image}
				preview={false}
				priority={priority}
			/>
		);
	const title = drawn("images/items/name_tag.png", true);
	expect(title).toEqual(["/art/drawn/tag.webp", "/art/drawn/tag-a.webp"]);
	// A name dye is two cans, each with its own paint.
	const dye = drawn("images/items/name_paint.png", true);
	expect(dye).toHaveLength(3);
	expect([...title, ...dye].every(inPublic)).toBe(true);
	expect(drawn("images/items/name_tag.png", false)).toEqual([]);
});
