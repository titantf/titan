/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { docsResults } from "./found";
import type { DocsSearchHit } from "./shared";

const hit = (
	type: DocsSearchHit["type"],
	url: string,
	content: string
): DocsSearchHit => ({ content, id: `${url} ${content}`, type, url });

const MODES = "/docs/servers/game-modes";
const page = hit("page", MODES, "Game modes");

describe("docsResults", () => {
	test("a page with only some of the words is not a result (#2919)", () => {
		const krueger = hit("text", MODES, "Boss Pack 8, Freddy Krueger, Sawcrazy");
		expect(docsResults("Freddy Fazbear", [page, krueger])).toEqual([]);
		expect(docsResults("Freddy Krueger", [page, krueger])).toMatchObject([
			{ description: krueger.content, href: MODES },
		]);
	});

	test("the sentence with every word wins from the ones with some", () => {
		const some = hit("text", MODES, "Slender maps");
		const all = hit("text", `${MODES}#slender`, "Maps of Slender with bosses");
		const [first] = docsResults("slender bosses", [page, some, all]);
		expect(first?.href).toBe(all.url);
	});

	test("words in two places of a page still find it", () => {
		const hits = [
			page,
			hit("text", MODES, "Slender maps"),
			hit("text", MODES, "Its bosses"),
		];
		expect(docsResults("slender bosses", hits)).toHaveLength(1);
	});

	test("a guide comes before the functions of the reference (#2320)", () => {
		const dev = "/docs/developer/natives";
		const help = "/docs/help/bans";
		const found = docsResults("why was i banned", [
			hit("page", dev, "Natives"),
			hit("heading", `${dev}#banned`, "Banned"),
			hit("page", help, "Bans"),
			hit("heading", `${help}#why`, "Why am I banned?"),
		]);
		expect(found.map(({ id }) => id)).toEqual([help, dev]);
	});
});
