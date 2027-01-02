import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

/** The change in the folder is the text of the file `change`; main's own is "all". */
const APPLY = 'echo "$1" > change; echo "$1" >> "$RUNNER_TEMP/applied"\n';

/** `bun`: the install works, one file failed, and it fails again for the changes in BAD. */
const BUN = `#!/usr/bin/env bash
case "$*" in
  install*) exit 0 ;;
  *"failed-tests.ts find"*) [ "$UNCLEAR" = 1 ] && exit 1; echo "apps/web src/a.test.ts" ;;
  *"failed-tests.ts run"*) ! grep -qE "$BAD" change ;;
  *) exit 9 ;;
esac
`;

function together(
	commands: string[],
	{ bad = "none", each = "", unclear = "" } = {}
) {
	const root = mkdtempSync(join(tmpdir(), "trial-together-"));
	const at = (...path: string[]) => join(root, ...path);
	for (const dir of ["bin", "ci", "repo", "temp"]) {
		mkdirSync(at(dir));
	}
	writeFileSync(at("bin", "bun"), BUN, { mode: 0o755 });
	writeFileSync(at("ci", "apply-patch.sh"), APPLY);
	copyFileSync(
		join(import.meta.dir, "trial-together.sh"),
		at("ci", "trial-together.sh")
	);
	writeFileSync(at("repo", "change"), "all\n");
	const mates = ["11 b:one", "22 b:two", "33 b:three"];
	writeFileSync(at("temp", "mates.txt"), `${mates.join("\n")}\n`);
	writeFileSync(at("temp", "out"), "");
	writeFileSync(at("temp", "env"), "");
	const env = {
		...process.env,
		BAD: bad,
		EACH: each,
		GITHUB_ENV: at("temp", "env"),
		GITHUB_OUTPUT: at("temp", "out"),
		PATCH: "b:own",
		PATH: `${at("bin")}${delimiter}${process.env.PATH}`,
		RUNNER_TEMP: at("temp"),
		UNCLEAR: unclear,
	};
	const run = (command: string, ...args: string[]) =>
		spawnSync(command, args, { cwd: at("repo"), encoding: "utf8", env });
	run("git", "init", "-q");
	run("git", "add", "change");
	const who = ["-c", "user.name=ci", "-c", "user.email=ci@example.com"];
	run("git", ...who, "commit", "-qm", "all");
	const { status } = run("bash", at("ci", "trial-together.sh"), ...commands);
	const read = (...path: string[]) => readFileSync(at(...path), "utf8").trim();
	const result = {
		done: read("temp", "env") === "TRIAL_DONE=1",
		folder: read("repo", "change"),
		passed: read("temp", "out").split("\n").filter(Boolean),
		status,
	};
	rmSync(root, { force: true, recursive: true });
	return result;
}

// The stand-in for bun is a shell script, which Windows does not start by its name.
describe.skipIf(process.platform === "win32")("trials together", () => {
	const all = ["pass1=11", "pass2=22", "pass3=33"];

	test("all pass: done, and the others are told", () => {
		expect(together(["true", "true"], { each: "commands" })).toEqual({
			done: true,
			folder: "all",
			passed: all,
			status: 0,
		});
	});

	test("one of the others is bad: only that one has to run again", () => {
		const result = together(["false"], { bad: "two", each: "tests" });
		expect(result).toMatchObject({ done: true, status: 0 });
		expect(result.passed).toEqual(["pass1=11", "pass2=33"]);
	});

	test("this change is bad: the others passed, this one is checked as a whole", () => {
		expect(together(["false"], { bad: "own", each: "tests" })).toEqual({
			done: false,
			folder: "b:own",
			passed: all,
			status: 0,
		});
	});

	test("nobody passes when the log is not clear, or the check is not split up", () => {
		const nobody = { done: false, folder: "b:own", passed: [], status: 0 };
		expect(together(["false"], { each: "tests", unclear: "1" })).toEqual(
			nobody
		);
		expect(together(["false"])).toEqual(nobody);
		const bad = "one|two|three|own";
		expect(together(["false"], { bad, each: "tests" })).toEqual(nobody);
	});

	test("only the command that failed runs again, for each change", () => {
		const good = 'echo first >> "$RUNNER_TEMP/first"';
		const once = '[ "$(wc -l < "$RUNNER_TEMP/first")" = 1 ]';
		const red = `${once} && ! grep -qE "all|three" change`;
		const result = together([good, red], { each: "commands" });
		expect(result).toMatchObject({ done: true, status: 0 });
		expect(result.passed).toEqual(["pass1=11", "pass2=22"]);
	});
});
