// A profile's header asks for the picture that shows with the HTML (#1459): a
// CSS background is found late, and then waits behind every script.
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { backgroundCopyPath } from "@hype/contracts/background-copy";
import { DRAWN_THEMES, themePieceId } from "@hype/contracts/flair-catalog";
import { Glob } from "bun";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
	DEFAULT_BANNER,
	DEFAULT_BANNER_PHONE,
	ProfileBanner,
} from "@/components/flair/profile-banner";

const PRELOAD = /<link rel="preload"[^>]*>/g;
const HREF = /href="([^"]+)"/;
const MEDIA = /media="([^"]+)"/;
const HIDDEN_UNDER =
	/<span[^>]* hidden [^>]*data-flair-under=""[^>]*titan-hq\.webp/;
const PRELOAD_IMPORT = /import \{[^}]*\bpreload\b[^}]*\} from "react-dom"/;

const asked = (banner: ReactElement) =>
	(renderToStaticMarkup(banner).match(PRELOAD) ?? []).map(
		(link) => link.match(HREF)?.[1]
	);

test("without flair it is the background", () => {
	const own = "https://pictures.example/background.webp";
	expect(asked(<ProfileBanner background={own} preload />)).toEqual([own]);
});

test("an uploaded background has a small copy for phones", () => {
	const file = `uploads/${"0a".repeat(16)}.webp`;
	const own = `https://media.titan.tf/${file}`;
	expect(asked(<ProfileBanner background={own} preload />)).toEqual([
		own,
		`/img/v1/1024/media/${file}.webp`,
	]);
});

test("a saved background on another site has a small copy for phones", () => {
	const own = "https://pictures.example/background.webp";
	const steamId = "76561198000000001";
	const copy = backgroundCopyPath(steamId, own) ?? "";
	expect(copy).not.toBe("");
	expect(
		asked(<ProfileBanner background={own} preload steamId={steamId} />)
	).toEqual([own, copy]);
	const gif = "https://pictures.example/background.gif";
	expect(
		asked(<ProfileBanner background={gif} preload steamId={steamId} />)
	).toEqual([gif]);
});

test("a small banner uses the phone's copy on every screen", () => {
	const own = `https://media.titan.tf/uploads/${"0a".repeat(16)}.webp`;
	const html = renderToStaticMarkup(<ProfileBanner background={own} small />);
	expect(html).toContain("/img/v1/1024/media/uploads/");
	expect(html).not.toContain(own);
});

test("the default banner has a small copy for phones, and a screen asks for one", () => {
	const html = renderToStaticMarkup(<ProfileBanner preload />);
	const links = html.match(PRELOAD) ?? [];
	expect(links.map((link) => link.match(HREF)?.[1])).toEqual([
		DEFAULT_BANNER,
		DEFAULT_BANNER_PHONE,
	]);
	expect(new Set(links.map((link) => link.match(MEDIA)?.[1])).size).toBe(2);
	for (const file of [DEFAULT_BANNER, DEFAULT_BANNER_PHONE]) {
		expect(existsSync(new URL(`../../../public${file}`, import.meta.url))).toBe(
			true
		);
	}
});

test("a theme's banner comes instead of the background it covers", () => {
	for (const theme of DRAWN_THEMES) {
		const [first, ...more] = asked(
			<ProfileBanner
				flair={{ banner: themePieceId(theme.id, "banner") }}
				preload
			/>
		);
		expect(first).toEndWith("/banner-night.webp");
		expect(more).toEqual([]);
		expect(
			existsSync(new URL(`../../../public${first}`, import.meta.url))
		).toBe(true);
	}
});

test("the background a theme's banner covers waits, hidden, under it", () => {
	for (const theme of DRAWN_THEMES) {
		const covered = renderToStaticMarkup(
			<ProfileBanner flair={{ banner: themePieceId(theme.id, "banner") }} />
		);
		expect(covered.split(DEFAULT_BANNER)).toHaveLength(2);
		expect(covered).toMatch(HIDDEN_UNDER);
	}
	expect(renderToStaticMarkup(<ProfileBanner />)).not.toMatch(HIDDEN_UNDER);
});

test("a banner that is not the page's header asks for nothing", () => {
	expect(asked(<ProfileBanner />)).toEqual([]);
});

// In a server component `preload` lands at the end of the page, after every
// script: the picture is asked for no sooner than without it.
test("only client components call preload", () => {
	const late: string[] = [];
	for (const root of ["../../../src", "../../../../../packages/site/src"]) {
		const cwd = fileURLToPath(new URL(root, import.meta.url));
		for (const file of new Glob("**/*.tsx").scanSync({ cwd })) {
			const code = readFileSync(join(cwd, file), "utf8");
			if (PRELOAD_IMPORT.test(code) && !code.startsWith('"use client"')) {
				late.push(file);
			}
		}
	}
	expect(late).toEqual([]);
});
