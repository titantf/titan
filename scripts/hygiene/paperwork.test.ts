// Which failed tests may ship (scripts/ci/paperwork.ts, #966): docs and API
// list tests only, never a run that says too little about what failed.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { onlyPaperwork, parseList } from "../ci/paperwork";

const ROOT = join(import.meta.dir, "../..");
const list = parseList(
	readFileSync(join(ROOT, "scripts/ci/paperwork-tests.txt"), "utf8")
);

const SNAPSHOT = "src/openapi-snapshot.test.ts";
const PARITY = "src/docs-parity.test.ts";
const MONEY =
	"economy docs quote the server's rules > Titan+ key plans match the trade bot's default pricing";
const DOCS = "in-game casino docs quote the contract > stakes";

/** A shard log the way `bun test` writes it on GitHub. */
const log = (failed: [file: string, name: string][], tail = "") =>
	[
		"::group::src/ok.test.ts:",
		"(pass) fine [1.00ms]",
		"::endgroup::",
		...failed.flatMap(([file, name]) => [
			`::group::${file}:`,
			"error: expect(received).toEqual(expected)",
			`(fail) ${name} [12.50ms]`,
			"::endgroup::",
		]),
		`${failed.length} tests failed:`,
		...failed.map(([, name]) => `(fail) ${name} [12.50ms]`),
		" 1 pass",
		` ${failed.length} fail`,
		tail,
		`Ran ${failed.length + 1} tests across 47 files. [158.51s]`,
	].join("\n");

describe("paperwork tests do not hold a release", () => {
	test("docs and openapi.json tests alone may ship", () => {
		expect(
			onlyPaperwork(
				log([
					[SNAPSHOT, "openapi.json matches"],
					[PARITY, DOCS],
				]),
				list
			)
		).toEqual([`${SNAPSHOT} | openapi.json matches`, `${PARITY} | ${DOCS}`]);
	});

	test("any other failed test holds it, also next to paperwork", () => {
		const access = ["src/authz/matrix.test.ts", "matrix"] as [string, string];
		expect(onlyPaperwork(log([access]), list)).toBeNull();
		expect(
			onlyPaperwork(log([[SNAPSHOT, "openapi.json matches"], access]), list)
		).toBeNull();
	});

	test("a money test in a docs file holds it", () => {
		expect(onlyPaperwork(log([[PARITY, MONEY]]), list)).toBeNull();
	});

	test("a green, cut off or unclear run is never called paperwork", () => {
		const good = log([[SNAPSHOT, "openapi.json matches"]]);
		expect(onlyPaperwork(log([]), list)).toBeNull();
		expect(onlyPaperwork(good.split("Ran ")[0] ?? "", list)).toBeNull();
		expect(onlyPaperwork(good.replace(" 1 fail", " 2 fail"), list)).toBeNull();
		expect(
			onlyPaperwork(log([[SNAPSHOT, "openapi.json matches"]], " 1 error"), list)
		).toBeNull();
	});

	test("after a second run only that run counts", () => {
		const paperwork: [string, string][] = [[SNAPSHOT, "openapi.json matches"]];
		const first = log(
			[["src/chaos/outage.test.ts", "outage"], ...paperwork],
			" 1 error"
		).replaceAll("(fail)", "(runs again)");
		const again = `One process: exit 1. Again with --isolate: ./${SNAPSHOT}`;
		const both = (second: string) => [first, again, second].join("\n");
		expect(onlyPaperwork(both(log(paperwork)), list)).toEqual([
			`${SNAPSHOT} | openapi.json matches`,
		]);
		// The second run still holds the release for all that held it before.
		expect(onlyPaperwork(both(log(paperwork, " 1 error")), list)).toBeNull();
		expect(
			onlyPaperwork(
				both(log([...paperwork, ["src/chaos/outage.test.ts", "outage"]])),
				list
			)
		).toBeNull();
		const cut = log(paperwork).split("Ran ")[0] ?? "";
		expect(onlyPaperwork(both(cut), list)).toBeNull();
		expect(onlyPaperwork(both(""), list)).toBeNull();
	});

	test("every line names a file and a test that exist", () => {
		expect(list.length).toBeGreaterThan(0);
		for (const { file, test: name } of list) {
			const source = readFileSync(join(ROOT, "apps/server", file), "utf8");
			for (const part of name?.split(" > ") ?? []) {
				expect(source).toContain(part);
			}
		}
	});
});
