// Remembers which changes the pre-push check (precheck.ts) has passed, so a
// push that lost the race to another one does not lint the same files again
// (#991). The key holds every changed file's id before and after, and the ids
// of the rules. Put the commit on a newer main: when nobody touched its files
// the key is the same, and when somebody did it is a new one and all checks run.
import { createHash } from "node:crypto";
import {
	mkdirSync,
	readdirSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";

const KEPT_MS = 24 * 60 * 60 * 1000;

/** `raw`: `git diff --raw --no-abbrev` of the push; `rules`: ids of the rules. */
export const changeKey = (raw: string, rules: string): string =>
	createHash("sha256").update(`${rules}\n\n${raw}`).digest("hex");

const isFresh = (file: string, now: number): boolean => {
	const time = statSync(file, { throwIfNoEntry: false })?.mtimeMs;
	return time !== undefined && now - time < KEPT_MS;
};

export const hasPassed = (dir: string, key: string, now = Date.now()) =>
	isFresh(join(dir, key), now);

/** Notes a pass and drops the notes older than a day. */
export function rememberPass(dir: string, key: string, now = Date.now()) {
	mkdirSync(dir, { recursive: true });
	for (const name of readdirSync(dir)) {
		if (!isFresh(join(dir, name), now)) {
			rmSync(join(dir, name), { force: true });
		}
	}
	writeFileSync(join(dir, key), "");
}
