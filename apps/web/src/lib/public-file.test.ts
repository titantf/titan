import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join, relative } from "node:path";

import { isPublicFile } from "./public-file";

const PUBLIC_DIR = join(import.meta.dir, "../../public");
/** What a page never loads by itself: texts, downloads and the sprays. */
const NOT_ON_A_PAGE = /\.(?:gitattributes|html|md|txt|vmt|vtf|zip)$|\/[^./]+$/;
/** The proxy never sees it (the matcher in src/proxy.ts). */
const NOT_IN_THE_PROXY = "/sw.js";

describe("files of a page", () => {
	test("pictures, fonts, styles, models and game data", () => {
		for (const path of [
			"/flags/my.svg",
			"/landing/scenes/kitchen.webp",
			"/fonts/theme/Tomorrow.WOFF2",
			"/arcade/climb/clearance/tower.bin",
		]) {
			expect(isPublicFile(path)).toBe(true);
		}
	});

	// Fails for a new folder in public/: add it to FILE_FOLDER.
	test("every such file in public/ is one", () => {
		const missed = readdirSync(PUBLIC_DIR, {
			recursive: true,
			withFileTypes: true,
		})
			.filter((entry) => entry.isFile())
			.map((entry) => {
				const path = relative(PUBLIC_DIR, join(entry.parentPath, entry.name));
				return `/${path.replaceAll("\\", "/")}`;
			})
			.filter(
				(path) =>
					!(
						isPublicFile(path) ||
						path === NOT_IN_THE_PROXY ||
						NOT_ON_A_PAGE.test(path)
					)
			);
		expect(missed).toEqual([]);
	});

	test("pages keep their pace, also with a file name at the end", () => {
		for (const path of [
			"/",
			"/u/76561198000000000",
			"/u/76561198000000000.png",
			"/items/scattergun.webp",
			"/forum/thread/1.json",
			"/maps/mvm_skullcove",
			"/docs/api",
			"/updates/patch-2.1.1",
			"/sitemap/items-1.xml",
			"/docs/community.md",
		]) {
			expect(isPublicFile(path)).toBe(false);
		}
	});
});
