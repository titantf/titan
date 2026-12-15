// The legacy import CLI never picks a database by itself: without an explicit
// `--target` it stops before connecting, even with DATABASE_URL set.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { spawnSync } from "bun";

const SCRIPT = join(import.meta.dir, "legacy-imports.ts");

function cli(args: string[]) {
	const out = spawnSync(["bun", SCRIPT, ...args], {
		env: {
			...process.env,
			DATABASE_URL: "mongodb://127.0.0.1:1/must_not_be_used",
		},
		stderr: "pipe",
		stdout: "pipe",
	});
	return { code: out.exitCode, err: out.stderr.toString() };
}

describe("legacy-imports CLI", () => {
	test("no --target: usage error, DATABASE_URL ignored", () => {
		for (const kind of ["map-ratings", "contract-runs", "unreleased"]) {
			const { code, err } = cli([kind, "--write"]);
			expect(code).toBe(2);
			expect(err).toContain("--target <mongodb-url> is required");
			expect(err).not.toContain("must_not_be_used");
		}
	});

	test("unknown importer, junk target, missing TSV: usage errors", () => {
		expect(cli(["ratings", "--target", "mongodb://x/y"]).code).toBe(2);
		expect(cli(["unreleased", "--target", "postgres://x/y"]).code).toBe(2);
		const noFile = cli(["map-ratings", "--target", "mongodb://x/y"]);
		expect(noFile.code).toBe(2);
		expect(noFile.err).toContain("--file <map_ratings.tsv> is required");
	});
});
