// The name is "Titan" in all text people read (`bun run check:hygiene`): the
// site, the launcher, the bots, emails, the docs and the text in game. The
// address titan.tf, code names, paths and commands stay lowercase.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "bun";
import { lowercaseNames } from "./titan-name";

const ROOT = join(import.meta.dir, "..", "..");

const READ =
	/^(?:(?:apps\/(?:web|server|desktop|discord-bot|extension|native|trade-bot)|packages)\/.*\.(?:tsx?|m?js|rs|json|html)|apps\/fumadocs\/(?:src|content)\/.*\.(?:tsx?|mdx?)|game\/.*\.(?:sp|inc|cfg|txt))$/;
/** Tests, assets, other people's code, and what is made from checked files. */
const SKIP =
	/\.(?:test|spec)\.|\/tests?\/|\/e2e\/|\/public\/|\.generated\.json$|^game\/vendor\/|\/release-notes\/|\/scripting\/include\/(?!titan)/;

/** Lowercase on purpose: the file, and the words on that line. */
const ON_PURPOSE: [file: string, words: string][] = [
	// What you type in the server browser's tag field.
	["apps/web/src/components/landing/landing.tsx", "titan"],
	[
		"apps/web/src/components/landing/start-steps.ts",
		"enter titan into the tag",
	],
	// The first line of a file the plugin writes, and looks for later.
	[
		"game/tf/addons/sourcemod/scripting/titan-server/mappool.sp",
		"// titan map pool ",
	],
];

const texts = (path: string, source: string) =>
	lowercaseNames(path, source).map((found) => found.text);

describe("what counts as the name in text", () => {
	test("sentences, labels, page text and docs", () => {
		for (const line of [
			'const a = "Trade with titan players";',
			"const a = 'the \"titan\" look: a titan 3D avatar';",
			"const a = `on titan servers`;",
			'<Tile label="titan" />',
			'<Tile title="titan 3D" />',
			"<li>not break the law through titan;</li>",
			"<p>The deal between you and titan: your account</p>",
		]) {
			expect(texts("a.tsx", line)).toEqual([line]);
		}
		expect(texts("a.mdx", "Every titan server has it.")).toHaveLength(1);
		expect(texts("a.sp", 'PrintToChat(c, "Back to titan.");')).toHaveLength(1);
	});

	test("the address, code names, paths, commands and comments are not", () => {
		for (const line of [
			'const a = "Trade with Titan players on titan.tf";',
			'const a = side === "titan" ? titan : other;',
			'const a = "run titan-items or titan_x from /titan now";',
			'const a = "Type !titan in chat";',
			"// the titan 3D avatar",
			"{/* a titan server */}",
			'keywords: "old titan site"',
			"{ tf2: { n: 1 }, titan: { n: 2 } }",
		]) {
			expect(texts("a.tsx", line)).toEqual([]);
		}
		expect(
			texts("a.mdx", "Run `titan x`, see [the repo](https://x.tf/titan).")
		).toEqual([]);
	});
});

test("no text people read has a lowercase titan", () => {
	const out = spawnSync(["git", "ls-files", "-z"], { cwd: ROOT });
	const files = out.stdout
		.toString()
		.split("\0")
		.filter((path) => READ.test(path) && !SKIP.test(path))
		.filter((path) => existsSync(join(ROOT, path)));
	expect(files.length).toBeGreaterThan(1000);
	const unused = new Set(ON_PURPOSE);
	const found: string[] = [];
	for (const path of files) {
		for (const { line, text } of lowercaseNames(
			path,
			readFileSync(join(ROOT, path), "utf8")
		)) {
			const known = ON_PURPOSE.find(
				([file, words]) => file === path && text.includes(words)
			);
			if (known) {
				unused.delete(known);
			} else {
				found.push(`${path}:${line}: ${text}`);
			}
		}
	}
	expect(found).toEqual([]);
	// An entry nobody needs any more goes away.
	expect([...unused]).toEqual([]);
});
