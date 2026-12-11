// Static handle-leak ratchet (game/scripts/leak-check.sh, run by lint.sh):
// the plugins pass, and every seeded leak of fixtures/leak-seed.sp is found
// while none of its reviewed patterns is.
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const SCRIPT = join(ROOT, "game", "scripts", "leak-check.sh");
const SEED = join(import.meta.dir, "fixtures", "leak-seed.sp");
/** A whole-tree scan (the legacy tree is the largest). */
const SCAN_TIMEOUT_MS = 120_000;
const LINE_RE = /\r?\n/u;
const HEADER_RE = /^(?:public\s+)?[A-Za-z_]\w*\s+(?<name>[A-Za-z_]\w*)\s*\(/u;
const REPORT_RE = /^leak: .*?:(?<line>\d+): /gmu;
const SEEDED_RE = /^\w+\s+(?<name>(?:Leak|Ok)_\w+)\s*\(/gmu;

function run(args: string[]) {
	const proc = spawnSync("bash", [SCRIPT, ...args], {
		cwd: ROOT,
		encoding: "utf8",
	});
	return { code: proc.status, stderr: proc.stderr };
}

/** The name of the function each line of the fixture belongs to. */
function functionByLine(source: string): string[] {
	const owner: string[] = [];
	let current = "";
	source.split(LINE_RE).forEach((line, i) => {
		const [, name] = HEADER_RE.exec(line) ?? [];
		if (name) {
			current = name;
		}
		owner[i + 1] = current;
	});
	return owner;
}

describe("leak-check", () => {
	// One awk pass over every plugin file: seconds, not the default 5 s.
	test(
		"the plugins of game/plugins.txt have no handle leak",
		() => {
			const result = run([]);
			expect(result.stderr).toBe("");
			expect(result.code).toBe(0);
		},
		SCAN_TIMEOUT_MS
	);

	test("every seeded leak is reported and no reviewed pattern is", () => {
		const result = run([SEED]);
		expect(result.code).toBe(1);

		const source = readFileSync(SEED, "utf8");
		const owner = functionByLine(source);
		const reported = new Set<string>();
		for (const [, line] of result.stderr.matchAll(REPORT_RE)) {
			reported.add(owner[Number(line)] ?? "");
		}

		const seeded = [...source.matchAll(SEEDED_RE)].map(([, name]) => name);
		const leaks = seeded.filter((name) => name?.startsWith("Leak_"));
		expect(leaks.length).toBeGreaterThan(10);
		expect([...reported].sort()).toEqual(leaks.sort());
	});
});
