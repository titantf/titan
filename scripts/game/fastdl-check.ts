/**
 * Every default file (configs/titan/content-defaults.txt) must be the same on
 * FastDL. The game servers get these files from the Titan Core pack, players
 * from FastDL, and FastDL never replaces a file: a file that changed under its
 * old name stays old for players. Three sounds were 48 kHz for players and
 * 44.1 kHz on the servers that way (titantf/titan#5037).
 *
 * Reads about 50 MB of public files and writes nothing. Run every day by
 * .github/workflows/launcher-packs.yml; needs the `bzip2` program:
 *
 *   bun scripts/game/fastdl-check.ts
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { spawn } from "bun";

import {
	type DefaultEntry,
	LIST_PATH,
	parseDefaults,
} from "./content-defaults";
import { ROOT } from "./plugin-deps";

const FASTDL = "https://fastdl.titan.tf/tf/";
/** The FastDL's firewall lets game clients through (game/server/README.md). */
const USER_AGENT = "Half-Life 2";
const TRIES = 3;
const AT_ONCE = 12;
const TIMEOUT_MS = 30_000;
/** Text files: another kind of line end changes nothing in the game. */
const TEXT_FILE = /\.(?:vmt|txt|res|cfg)$/u;

/**
 * Listed files that stay old on FastDL, each with the new name its items use
 * (apps/server/src/services/inventory/louder-sounds.ts). The new file is
 * compared instead. Take a line out once the list no longer has the old name.
 */
export const RENAMED: Readonly<Record<string, string>> = {
	"sound/Titan2.1/Content/Items/6/2741.mp3":
		"sound/Titan2.1/Content/Items/6/2741_44k.mp3",
	"sound/Titan2.1/Content/Items/9/1418.mp3":
		"sound/Titan2.1/Content/Items/9/1418_44k.mp3",
	"sound/Titan2.1/Content/Items/9/1887.mp3":
		"sound/Titan2.1/Content/Items/9/1887_44k.mp3",
};

const sha256 = (data: Uint8Array | string): string =>
	createHash("sha256").update(data).digest("hex");

/** True when the file is the listed one; for a text file, whatever its line ends. */
export function isListed(entry: DefaultEntry, data: Uint8Array): boolean {
	if (sha256(data) === entry.sha256) {
		return true;
	}
	if (!TEXT_FILE.test(entry.path)) {
		return false;
	}
	const unix = Buffer.from(data).toString("latin1").replaceAll("\r\n", "\n");
	return [unix, unix.replaceAll("\n", "\r\n")].some(
		(text) => sha256(Buffer.from(text, "latin1")) === entry.sha256
	);
}

/** The unpacked file at a path of FastDL, or null when it is not there. */
export type Download = (path: string) => Promise<Uint8Array | null>;

/** What is wrong with one listed file on FastDL, or null. */
async function problemOf(
	entry: DefaultEntry,
	download: Download
): Promise<string | null> {
	const path = RENAMED[entry.path] ?? entry.path;
	const data = await download(path);
	if (!data) {
		return `${path}: not on the download server`;
	}
	return isListed({ ...entry, path }, data)
		? null
		: `${path}: players download another version`;
}

/** What is wrong with the listed files on FastDL, one line each, by path. */
export async function problemsOnFastDl(
	entries: readonly DefaultEntry[],
	download: Download
): Promise<string[]> {
	const problems: string[] = [];
	const queue = [...entries];
	const worker = async () => {
		for (let entry = queue.shift(); entry; entry = queue.shift()) {
			// biome-ignore lint/performance/noAwaitInLoops: each worker takes one file at a time
			const problem = await problemOf(entry, download);
			if (problem) {
				problems.push(problem);
			}
		}
	};
	await Promise.all(Array.from({ length: AT_ONCE }, worker));
	return problems.sort();
}

async function unpack(packed: ArrayBuffer): Promise<Uint8Array> {
	const run = spawn(["bzip2", "-d", "-c"], {
		stdin: new Blob([packed]),
		stdout: "pipe",
	});
	const data = await new Response(run.stdout).arrayBuffer();
	if ((await run.exited) !== 0) {
		throw new Error("bzip2 cannot unpack it");
	}
	return new Uint8Array(data);
}

/** Players ask for `<file>.bz2`. A server that is busy gets two more chances. */
async function fromFastDl(
	path: string,
	attempt = 1
): Promise<Uint8Array | null> {
	try {
		const res = await fetch(`${FASTDL}${encodeURI(path)}.bz2`, {
			headers: { "User-Agent": USER_AGENT },
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		if (res.status === 404) {
			return null;
		}
		if (!res.ok) {
			throw new Error(`the download server answered ${res.status}`);
		}
		return await unpack(await res.arrayBuffer());
	} catch (error) {
		if (attempt === TRIES) {
			throw new Error(`${path}: ${error}`, { cause: error });
		}
		await sleep(attempt * 5000);
		return fromFastDl(path, attempt + 1);
	}
}

async function main(): Promise<void> {
	const entries = parseDefaults(readFileSync(join(ROOT, LIST_PATH), "utf8"));
	const problems = await problemsOnFastDl(entries, fromFastDl);
	console.log(`${entries.length} default files, ${problems.length} wrong`);
	for (const problem of problems) {
		console.log(`  ${problem}`);
	}
	if (problems.length > 0) {
		console.log(
			`::error::${problems.length} default files are missing or old on the download server. It never replaces a file: publish each under a new name and move its items (#5037)`
		);
		process.exitCode = 1;
	}
}

if (import.meta.main) {
	await main();
}
