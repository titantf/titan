import { describe, expect, test } from "bun:test";
import { failedFiles, inPackages, testCommand } from "./failed-tests";

const file = (path: string, ...tests: string[]) =>
	[`::group::${path}:`, ...tests, "", "::endgroup::", ""].join("\n");
const ran = (red: number, ...files: string[]) =>
	[
		"bun test v1.4.5 (a7733435c)",
		"",
		...files,
		`${red} tests failed:`,
		...Array.from({ length: red }, (_, i) => `(fail) test ${i} [1.00ms]`),
		" 3 pass",
		` ${red} fail`,
		"Ran 3 tests across 2 files. [1.00s]",
	].join("\n");
const part = (name: string, body: string) =>
	`::group::${name}\n${body}\n::endgroup::`;
const A = file("src/a.test.ts", "(pass) one", "(fail) test 0 [1.00ms]");
const B = file("lib/b.test.tsx", "(fail) test 0 [1.00ms]");
const OK = file("src/ok.test.ts", "(pass) fine");
const packages = "Tests (other packages)";

describe("the files that failed", () => {
	test("of the failed parts only, over all packages", () => {
		const log = [
			part("Server shard 1 of 12", ran(1, A)),
			part(packages, `${ran(1, B, OK)}\n${ran(0, OK)}\n Failed:    web#test`),
			`::error::${packages} failed`,
		].join("\n");
		expect(failedFiles(log)).toEqual(["lib/b.test.tsx"]);
		const both = `${log}\n::error::Server shard 1 of 12 failed\n(fail) test 0`;
		expect(failedFiles(both)).toEqual(["lib/b.test.tsx", "src/a.test.ts"]);
	});

	test("of the second run of a server shard, which decides", () => {
		const again = "One process: exit 1. Again with --isolate: ./src/a.test.ts";
		const name = "Server shard 4 of 12";
		const log = part(name, `cut off\n${again}\n${ran(1, A)}`);
		expect(failedFiles(`${log}\n::error::${name} failed`)).toEqual([
			"src/a.test.ts",
		]);
	});

	test("unknown when the log does not name everything", () => {
		const unknown = (body: string, name = packages) =>
			failedFiles(`${part(name, body)}\n::error::${packages} failed`);
		// Another package was stopped in the middle, or failed without a failed test.
		expect(unknown(`${ran(1, B)}\nbun test v1.4.5`)).toBeNull();
		expect(unknown(`${ran(1, B)}\n Failed:    a#test, b#test`)).toBeNull();
		// An error outside a test; a failed test without its file; no failed test.
		expect(unknown(`${ran(1, B)}\n 1 error`)).toBeNull();
		expect(unknown(ran(2, B))).toBeNull();
		expect(unknown(ran(0, OK))).toBeNull();
		expect(unknown(ran(1, B), "Server shard 1 of 12")).toBeNull();
		expect(failedFiles("::error::The replica set did not start")).toBeNull();
	});

	test("in the package that has them", () => {
		const tracked = ["apps/web/src/a.test.ts", "apps/server/src/b.test.ts"];
		const dirs = ["apps/web", "apps/server"];
		expect(inPackages(["src/a.test.ts"], tracked, dirs)).toEqual([
			"apps/web src/a.test.ts",
		]);
		expect(inPackages(["src/a.test.ts", "x"], tracked, dirs)).toBeNull();
	});

	test("run with the flags of their package", () => {
		const files = ["./a.test.ts"];
		expect(testCommand("bun test ./src ./e2e/*.test.ts", files)).toEqual([
			"bun",
			"test",
			"./a.test.ts",
		]);
		expect(testCommand("bun test --isolate --timeout 30000", files)).toEqual([
			"bun",
			"test",
			"--isolate",
			"--timeout",
			"30000",
			"./a.test.ts",
		]);
		expect(testCommand("vitest run", files)).toBeNull();
	});
});
