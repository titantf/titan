// Helpers shared by the doc and SourcePawn generators.
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export { DOMAINS, type Domain } from "../src";

export const REPO_ROOT = join(
	dirname(fileURLToPath(import.meta.url)),
	"..",
	"..",
	".."
);

export const SP_EVENTS_DIR = join(
	REPO_ROOT,
	"game/tf/addons/sourcemod/scripting/include/titan/events"
);
export const DOCS_DIR = join(REPO_ROOT, "docs/game");

/** Compare or write generated files; returns the list of drifted paths. */
export async function emit(
	files: Map<string, string>,
	check: boolean
): Promise<string[]> {
	const drift: string[] = [];
	for (const [path, content] of files) {
		let current: string | null = null;
		try {
			current = readFileSync(path, "utf8");
		} catch {
			current = null;
		}
		if (current === content) {
			continue;
		}
		drift.push(path);
		if (!check) {
			// biome-ignore lint/performance/noAwaitInLoops: few files, sequential writes
			await writeFile(path, content);
		}
	}
	return drift;
}

export function finish(drift: string[], check: boolean, what: string) {
	if (check && drift.length > 0) {
		console.error(
			`${what} drifted (run the generator and commit):\n${drift.map((d) => `  ${d}`).join("\n")}`
		);
		process.exit(1);
	}
	console.log(
		check ? `${what}: up to date` : `${what}: ${drift.length} file(s) written`
	);
}
