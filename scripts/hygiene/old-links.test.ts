// The site moved from its old address (the "hype" hosts under titan.tf) to
// titan.tf itself (#446). Old links in the wild still redirect, but nothing we
// ship may point there again: not code, docs, READMEs or the brand kit zip.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { spawnSync } from "bun";

const ROOT = join(import.meta.dir, "..", "..");
/** Also the docs host, and the escaped forms a regex or a URL can hold. */
const OLD_HOST = /hype[a-z0-9-]*(?:\\*\.|%2e)titan(?:\\*\.|%2e)tf/gi;
const BRAND_KIT = "apps/web/public/brand/kit/titan-brand-kit.zip";

/**
 * Files that name the old address without linking to it, and how often. Add a
 * file only for code that keeps the old address working (redirects, sign-in)
 * or a test of such code. Counts may shrink, never grow.
 */
const ALLOWED: Record<string, number> = {
	// Host names used as plain input values.
	"apps/discord-bot/test/card-fixtures.ts": 1,
	"apps/discord-bot/test/infra.test.ts": 7,
	// Checks that a game server message does not name the old address.
	"game/tests/titan-livetest.sp": 1,
	// Steam sign-in started on the old address (#458).
	"packages/auth/src/plugins/steam-canonical.ts": 1,
	"packages/auth/test/steam.test.ts": 1,
	"packages/game-contract/src/hosting.test.ts": 2,
};

const count = (text: string) => text.match(OLD_HOST)?.length ?? 0;

/** Every tracked file with more mentions than it may have, as `path: n`. */
function offenders(files: Iterable<[path: string, text: string]>): string[] {
	const found: string[] = [];
	for (const [path, text] of files) {
		const mentions = count(text);
		if (mentions > (ALLOWED[path] ?? 0)) {
			found.push(`${path}: ${mentions}`);
		}
	}
	return found;
}

function trackedFiles(): string[] {
	const out = spawnSync(["git", "ls-files", "-z"], { cwd: ROOT });
	if (out.exitCode !== 0) {
		throw new Error(out.stderr.toString());
	}
	return out.stdout
		.toString()
		.split("\0")
		.filter((path) => path && existsSync(join(ROOT, path)));
}

/** The files of a zip, read from its central directory. */
function unzip(zip: Buffer): [name: string, text: string][] {
	const end = zip.lastIndexOf("PK\u0005\u0006", undefined, "latin1");
	const files: [string, string][] = [];
	let at = zip.readUInt32LE(end + 16);
	for (let left = zip.readUInt16LE(end + 10); left > 0; left -= 1) {
		const nameLength = zip.readUInt16LE(at + 28);
		const local = zip.readUInt32LE(at + 42);
		const start =
			local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
		const body = zip.subarray(start, start + zip.readUInt32LE(at + 20));
		const stored = zip.readUInt16LE(at + 10) === 0;
		files.push([
			zip.toString("utf8", at + 46, at + 46 + nameLength),
			(stored ? body : inflateRawSync(body)).toString("latin1"),
		]);
		at +=
			46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
	}
	return files;
}

describe("links to the old site address", () => {
	test("no tracked file links to it", () => {
		const files = trackedFiles();
		expect(files.length).toBeGreaterThan(5000);
		// latin1 keeps every byte, so text inside images and fonts counts too.
		const found = offenders(
			files.map((path) => [path, readFileSync(join(ROOT, path), "latin1")])
		);
		expect(found, "Link to https://titan.tf instead").toEqual([]);
	});

	test("the brand kit zip does not mention it", () => {
		const files = unzip(readFileSync(join(ROOT, BRAND_KIT)));
		const readme = files.find(([name]) => name.endsWith("README.txt"));
		expect(readme?.[1]).toContain("titan.tf");
		expect(offenders(files)).toEqual([]);
	});

	test("the check sees every way to write it", () => {
		const old = ["hype", "titan", "tf"];
		for (const text of [
			`https://${old.join(".")}/forum`,
			`https://${old.join(".").toUpperCase()}`,
			`https://${["hype-docs", "titan", "tf"].join(".")}/docs`,
			`/^${old.join("\\.")}$/`,
			`?next=https%3A%2F%2F${old.join("%2E")}`,
		]) {
			expect(offenders([["docs/new.md", text]]), text).toHaveLength(1);
		}
		expect(
			offenders([["a.ts", "https://titan.tf hype://auth @hype/ui"]])
		).toEqual([]);
		const [path, allowed] = Object.entries(ALLOWED)[0] as [string, number];
		const link = `${old.join(".")} `;
		expect(offenders([[path, link.repeat(allowed)]])).toEqual([]);
		expect(offenders([[path, link.repeat(allowed + 1)]])).toHaveLength(1);
	});
});
