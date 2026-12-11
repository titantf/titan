// The provably-fair page (apps/fumadocs/content/docs/casino/provably-fair.mdx)
// gives players verifier snippets. This suite runs every JS snippet (and the
// Python one when python3 is installed) against the server's own commit and
// draw functions, so a page that drifts from the server fails here. The
// limits and timings the other pages quote are pinned in docs-parity.test.ts.
// Pure: no database.
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import {
	generateClientSeed,
	generateServerSeed,
	hashSeed,
	randomHex,
	randomInt,
} from "@hype/db/lib/fair";

import { lotteryWinningIndex } from "./services/casino/lottery";
import { safeHash } from "./services/casino/safe";
import {
	coinflipHash,
	findTicketHolder,
	jackpotHash,
	newCoinflipRoll,
	newJackpotSeeds,
	winningTicket,
} from "./services/coinflip/fair";
import { doc } from "./testing/docs";

const JS_BLOCK = /```js\n(?<code>[\s\S]*?)```/gu;
const PY_BLOCK = /```python\n(?<code>[\s\S]*?)```/gu;
const FUNCTION_NAME = /function (?<name>\w+)\(/u;

type Fn = (...args: never[]) => unknown;

/** Every ```js block of a page, loaded as a module, by function name. */
async function loadSnippets(page: string): Promise<Map<string, Fn>> {
	const dir = mkdtempSync(join(tmpdir(), "hype-docs-snippets-"));
	try {
		const files: { file: string; name: string }[] = [];
		for (const [, code = ""] of doc(page).matchAll(JS_BLOCK)) {
			const name = FUNCTION_NAME.exec(code)?.[1];
			if (name) {
				const file = join(dir, `snippet-${files.length + 1}.mjs`);
				writeFileSync(file, `${code}\nexport { ${name} };\n`);
				files.push({ file, name });
			}
		}
		const loaded = await Promise.all(
			files.map(async ({ file, name }) => {
				const mod = (await import(pathToFileURL(file).href)) as Record<
					string,
					Fn
				>;
				return [name, mod[name]] as const;
			})
		);
		return new Map(
			loaded.filter((entry): entry is readonly [string, Fn] =>
				Boolean(entry[1])
			)
		);
	} finally {
		rmSync(dir, { force: true, recursive: true });
	}
}

describe("provably-fair docs: the verifier snippets match the server", () => {
	const page = "casino/provably-fair.mdx";
	const snippets = loadSnippets(page);

	const get = async <T extends Fn>(name: string) => {
		const fn = (await snippets).get(name);
		expect(fn, `${page} has a JS snippet named ${name}`).toBeDefined();
		return fn as unknown as T;
	};

	test("coinflip: sha256(serverSeed-win-publicSeed)", async () => {
		const verify =
			await get<(s: string, p: string, w: number, h: string) => boolean>(
				"verifyCoinflip"
			);
		for (let i = 0; i < 20; i += 1) {
			const roll = newCoinflipRoll();
			expect(
				verify(roll.serverSeed, roll.publicSeed, roll.win, roll.hash)
			).toBe(true);
			const other = roll.win === 1 ? 2 : 1;
			expect(verify(roll.serverSeed, roll.publicSeed, other, roll.hash)).toBe(
				false
			);
			expect(coinflipHash(roll.serverSeed, roll.win, roll.publicSeed)).toBe(
				roll.hash
			);
		}
	});

	test("jackpot: hash, winning ticket and winner", async () => {
		const verify =
			await get<
				(
					s: string,
					p: string,
					r: number,
					f: string,
					h: string,
					d: number[]
				) => { hashOk: boolean; ticket: number; winner: number }
			>("verifyJackpot");
		const factors = ["0.0000000000000000", "0.9999999999999999", "0.5"];
		for (let i = 0; i < 50; i += 1) {
			const round = randomInt(1, 100_000);
			const seeds = newJackpotSeeds(round);
			const deposits = Array.from({ length: randomInt(2, 8) }, () =>
				randomInt(1, 500_000)
			);
			const pot = deposits.reduce((a, b) => a + b, 0);
			for (const factor of [seeds.winningFactor, ...factors]) {
				const hash =
					factor === seeds.winningFactor
						? seeds.hash
						: jackpotHash(seeds.serverSeed, seeds.publicSeed, round, factor);
				const result = verify(
					seeds.serverSeed,
					seeds.publicSeed,
					round,
					factor,
					hash,
					deposits
				);
				const ticket = winningTicket(pot, factor);
				expect(result).toEqual({
					hashOk: true,
					ticket,
					winner: findTicketHolder(
						deposits.map((deposit) => ({ deposit })),
						ticket
					),
				});
			}
		}
	});

	test("Break the Safe: sha256(serverSeed-publicSeed-round-code), code unpadded", async () => {
		const verify =
			await get<
				(s: string, p: string, r: number, c: number, h: string) => boolean
			>("verifySafe");
		for (const code of [0, 7, 42, 999, 2145, 9999]) {
			const serverSeed = randomHex(16);
			const publicSeed = "8509873841";
			const hash = safeHash(serverSeed, publicSeed, 123, code);
			expect(verify(serverSeed, publicSeed, 123, code, hash)).toBe(true);
			expect(verify(serverSeed, publicSeed, 124, code, hash)).toBe(false);
		}
	});

	test("lottery and giveaways: HMAC draw index", async () => {
		const verify =
			await get<
				(
					s: string,
					h: string,
					c: string,
					n: number,
					count: number
				) => { hashOk: boolean; index: number }
			>("verifyDraw");
		for (let i = 0; i < 50; i += 1) {
			const serverSeed = generateServerSeed();
			const clientSeed = generateClientSeed();
			const number = randomInt(1, 10_000);
			const count = randomInt(1, 1_000_000);
			expect(
				verify(serverSeed, hashSeed(serverSeed), clientSeed, number, count)
			).toEqual({
				hashOk: true,
				index: lotteryWinningIndex(serverSeed, clientSeed, number, count),
			});
		}
	});

	const python = spawnSync("python3", ["--version"]).status === 0;
	test.skipIf(!python)(
		"lottery and giveaways: the Python snippet agrees",
		() => {
			const [, code = ""] = [...doc(page).matchAll(PY_BLOCK)][0] ?? [];
			const serverSeed = generateServerSeed();
			const clientSeed = generateClientSeed();
			const script = `${code}\nprint(verify_draw(${JSON.stringify(serverSeed)}, ${JSON.stringify(hashSeed(serverSeed))}, ${JSON.stringify(clientSeed)}, 17, 4321))`;
			const result = spawnSync("python3", ["-I", "-c", script], {
				encoding: "utf8",
			});
			expect(result.stderr).toBe("");
			expect(result.stdout.trim()).toBe(
				`(True, ${lotteryWinningIndex(serverSeed, clientSeed, 17, 4321)})`
			);
		}
	);
});
