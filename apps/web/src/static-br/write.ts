#!/usr/bin/env bun
/**
 * Writes a Brotli copy beside every script and stylesheet of a build, for
 * serve.ts to send (#1459). Run by apps/web/Dockerfile after `next build`:
 *
 *   bun src/static-br/write.ts .next/static [<folder of earlier copies>]
 *
 * Packing every file takes a minute and most files are the same in the next
 * build, so a copy is also kept under the hash of what it was made from and
 * used again (#991). Copies this build has no use for are removed.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, brotliDecompress, constants } from "node:zlib";

const PACKED = /\.(?:css|js)$/;
/** Under this a copy saves nothing worth a file. */
const SMALLEST = 1024;
const pack = promisify(brotliCompress);
const unpack = promisify(brotliDecompress);
const [, , folder, kept] = process.argv;
/** Hashes this build used, and how many of their copies were there already. */
const used = new Set<string>();
let reused = 0;

function packed(plain: Buffer): Promise<Buffer> {
	return pack(plain, {
		params: {
			[constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
			[constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
			[constants.BROTLI_PARAM_SIZE_HINT]: plain.length,
		},
	});
}

async function packedOnce(plain: Buffer): Promise<Buffer> {
	if (!kept) {
		return packed(plain);
	}
	const hash = createHash("sha256").update(plain).digest("hex");
	used.add(hash);
	const earlier = await readFile(join(kept, hash)).catch(() => null);
	// A copy that does not unpack to the same bytes is made again.
	if (earlier && (await unpack(earlier).catch(() => null))?.equals(plain)) {
		reused += 1;
		return earlier;
	}
	const fresh = await packed(plain);
	await writeFile(join(kept, hash), fresh);
	return fresh;
}

async function copy(path: string): Promise<[before: number, after: number]> {
	const plain = await readFile(path);
	if (plain.length < SMALLEST) {
		return [0, 0];
	}
	const small = await packedOnce(plain);
	await writeFile(`${path}.br`, small);
	return [plain.length, small.length];
}

if (!folder) {
	throw new Error(
		"usage: bun src/static-br/write.ts <.next/static> [<earlier copies>]"
	);
}
if (kept) {
	mkdirSync(kept, { recursive: true });
}
const started = performance.now();
const files = (readdirSync(folder, { recursive: true }) as string[]).filter(
	(file) => PACKED.test(file)
);
const sizes = await Promise.all(files.map((file) => copy(join(folder, file))));
for (const hash of kept ? readdirSync(kept) : []) {
	if (kept && !used.has(hash)) {
		rmSync(join(kept, hash));
	}
}
const total = (side: 0 | 1) =>
	Math.round(sizes.reduce((sum, size) => sum + size[side], 0) / 1024);
console.log(
	`${sizes.filter(([before]) => before > 0).length} Brotli copies: ${total(0)} KB in ${total(1)} KB, ${reused} from earlier builds, ${Math.round((performance.now() - started) / 1000)} s`
);
