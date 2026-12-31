// The docs of Mines, Plinko and Slide (#6313) against the rules: the verifier
// snippets of the provably fair page, and the numbers the game pages quote.
// Pure: no database.
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { minesMultiplier } from "@hype/contracts/mines-rules";
import {
	PLINKO_PAYS,
	PLINKO_RISKS,
	PLINKO_ROWS,
} from "@hype/contracts/plinko-rules";
import { slideChance } from "@hype/contracts/slide-rules";
import {
	SOLO_TABLE_NAMES,
	SOLO_TABLES,
	type SoloGame,
	soloLimits,
} from "@hype/contracts/solo-rules";
import { randomHex } from "@hype/db/lib/fair";

import { soloResult } from "./services/casino/solo-fair";
import { doc } from "./testing/docs";

type Verify = (
	serverSeed: string,
	publicSeed: string,
	round: number,
	result: string | number,
	hash: string
) => boolean;

/** One verifier of the page, loaded as a module. */
async function snippet(name: string): Promise<Verify> {
	const code = [
		...doc("casino/provably-fair.mdx").matchAll(/```js\n([\s\S]*?)```/gu),
	]
		.map(([, block = ""]) => block)
		.find((block) => block.includes(`function ${name}(`));
	expect(code, name).toBeDefined();
	const dir = mkdtempSync(join(tmpdir(), "hype-docs-solo-"));
	try {
		const file = join(dir, "snippet.mjs");
		writeFileSync(file, `${code}\nexport { ${name} };\n`);
		const loaded = (await import(pathToFileURL(file).href)) as Record<
			string,
			Verify
		>;
		return loaded[name] as Verify;
	} finally {
		rmSync(dir, { force: true, recursive: true });
	}
}

const SNIPPETS: Record<SoloGame, string> = {
	mines: "verifyMines",
	plinko: "verifyPlinko",
	slide: "verifyCrash",
};

/** The cells of the row that starts with `first`. */
const row = (page: string, first: string): string[] => {
	const line = doc(`casino/${page}.mdx`)
		.split("\n")
		.find((text) => text.startsWith(`| ${first} |`));
	expect(line, `${page}: a row "${first}"`).toBeDefined();
	return (line ?? "")
		.split("|")
		.slice(2, -1)
		.map((cell) => cell.trim());
};

describe("the docs of mines, plinko and slide", () => {
	for (const game of ["mines", "plinko", "slide"] as const) {
		test(`${game}: the snippet agrees with the server`, async () => {
			const verify = await snippet(SNIPPETS[game]);
			for (let round = 1; round <= 40; round += 1) {
				const serverSeed = randomHex(16);
				const publicSeed = String(1_000_000_000 + round * 7919);
				const result = soloResult(game, serverSeed, publicSeed, round);
				const hash = createHash("sha256")
					.update(`${serverSeed}-${publicSeed}-${round}-${result}`)
					.digest("hex");
				const value = game === "slide" ? Number(result) : result;
				expect(verify(serverSeed, publicSeed, round, value, hash)).toBe(true);
				expect(verify(serverSeed, publicSeed, round + 1, value, hash)).toBe(
					false
				);
			}
		});

		test(`${game}: the limits of the tables`, () => {
			for (const table of SOLO_TABLES) {
				const { max, min } = soloLimits(game, table);
				expect(row(game, SOLO_TABLE_NAMES[table])).toEqual([
					min.toLocaleString("en-US"),
					max.toLocaleString("en-US"),
				]);
			}
		});
	}

	test("mines: what the gems pay", () => {
		for (const mines of [1, 3, 5, 10]) {
			expect(row("mines", String(mines))).toEqual(
				[1, 2, 3, 4, 5].map(
					(gems) => `${(minesMultiplier(mines, gems) / 100).toFixed(2)}x`
				)
			);
		}
	});

	test("plinko: the chance and the pays of every slot", () => {
		const slots = ["The edge", "2nd", "3rd", "4th", "5th", "6th", "The middle"];
		let ways = 1;
		for (const [slot, name] of slots.entries()) {
			const both = slot === PLINKO_ROWS / 2 ? ways : ways * 2;
			expect(row("plinko", name)).toEqual([
				`${((100 * both) / 2 ** PLINKO_ROWS).toFixed(2)}%`,
				...(["low", "medium", "high"] as const).map(
					(risk) => `${(PLINKO_PAYS[risk][slot] ?? 0) / 100}x`
				),
			]);
			ways = (ways * (PLINKO_ROWS - slot)) / (slot + 1);
		}
		expect([...PLINKO_RISKS]).toEqual(["low", "medium", "high"]);
	});

	test("slide: the chance of a target", () => {
		for (const target of [1.5, 2, 3, 5, 10, 25, 100]) {
			expect(row("slide", `${target}x`)).toEqual([
				`${(100 * slideChance(target * 100)).toFixed(1)}%`,
			]);
		}
	});
});
