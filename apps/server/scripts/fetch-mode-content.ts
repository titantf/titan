#!/usr/bin/env bun
// Fetches what a `mode:` pack needs from FastDL into an empty folder, so that
// build-content-manifest.ts can build the pack on a machine that is not a game
// server (.github/workflows/mode-pack-dry-run.yml).
//
//   bun apps/server/scripts/fetch-mode-content.ts --root <dir> --pack <key> \
//     --stock <dir> --published <file>
//
//   --root <dir>        where the files go (a new folder)
//   --pack <key>        a pack of mode-packs.ts (repeatable)
//   --stock <dir>       a folder with the stock *_dir.vpk files (repeatable)
//   --published <file>  the live manifest of a pack it leaves out (repeatable)
//
// Maps come from the hub's map cycle, or from the pack's own `rotation`. Assets
// come in rounds: what the plugins and configs name, then what those models,
// materials and particles name, until a round finds nothing new. FastDL has no
// file listing, so a name with a wildcard in the middle can't be fetched; those
// are printed.
import { execFile } from "node:child_process";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs, promisify } from "node:util";

import { isSafeContentPath } from "../src/services/content/manifest";
import { resolveAssets } from "../src/services/content/mode-assets";
import {
	readManifestFile,
	readModeReferences,
} from "../src/services/content/mode-build";
import {
	type ModePack,
	selectModePacks,
} from "../src/services/content/mode-packs";
import { readRotationMaps } from "../src/services/content/mode-rotation";
import { createContentLookup } from "../src/services/content/scan";
import { readStockPaths } from "../src/services/content/stock-files";

const run = promisify(execFile);

const FASTDL = "https://zeus.titan.tf/tf/";
/** FastDL answers game clients only, by their user agent. */
const USER_AGENT = "Half-Life 2";
const GAME_DIR = resolve(import.meta.dir, "../../../game");
const HUB_DIR = join(GAME_DIR, "custom/hub");
const CONCURRENCY = 24;
const ATTEMPTS = 3;
const TIMEOUT_MS = 300_000;
const MAX_ROUNDS = 20;
/** Highest number tried after a name without extension (`gib%i.mdl`). */
const MAX_NUMBER = 12;
const STEM_SUFFIX = ".*";
const CYCLE_MAP_RE = /^\s*"([a-z0-9_]+)"/iu;

/** Runs `task` on every item, `CONCURRENCY` at a time. */
async function each<T>(
	items: readonly T[],
	task: (item: T) => Promise<void>
): Promise<void> {
	const queue = [...items];
	const worker = async () => {
		for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
			// biome-ignore lint/performance/noAwaitInLoops: one worker, one file
			await task(item);
		}
	};
	await Promise.all(Array.from({ length: CONCURRENCY }, worker));
}

/** The body of a FastDL file, or null when there is no such file. */
async function request(path: string): Promise<Uint8Array | null> {
	const url = `${FASTDL}${path.split("/").map(encodeURIComponent).join("/")}.bz2`;
	let problem = "";
	for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: a retry waits its turn
			const response = await fetch(url, {
				headers: { "User-Agent": USER_AGENT },
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
			if (response.status === 404) {
				return null;
			}
			if (response.ok) {
				return new Uint8Array(await response.arrayBuffer());
			}
			problem = `HTTP ${response.status}`;
		} catch (error) {
			problem = error instanceof Error ? error.message : String(error);
		}
		await sleep(attempt * 2000);
	}
	throw new Error(`${url}: ${problem}`);
}

class Fetcher {
	bytes = 0;
	files = 0;
	private readonly folders = new Map<string, string>();
	private readonly root: string;
	private readonly tried = new Set<string>();

	constructor(root: string) {
		this.root = root;
	}

	isNew(path: string): boolean {
		return !this.tried.has(path.toLowerCase());
	}

	/** False when FastDL lacks the file, in its own case and in lower case. */
	async get(path: string): Promise<boolean> {
		const lower = path.toLowerCase();
		if (this.tried.has(lower) || !isSafeContentPath(path)) {
			return false;
		}
		this.tried.add(lower);
		for (const name of new Set([path, lower])) {
			// biome-ignore lint/performance/noAwaitInLoops: the first name wins
			const packed = await request(name);
			if (packed) {
				await this.unpack(name, packed);
				return true;
			}
		}
		return false;
	}

	/** One spelling per folder, as on a player's disk. */
	private place(path: string): string {
		let folder = "";
		const segments = path.split("/");
		const name = segments.pop() ?? "";
		for (const segment of segments) {
			const next = folder ? `${folder}/${segment}` : segment;
			const known = this.folders.get(next.toLowerCase());
			this.folders.set(next.toLowerCase(), known ?? next);
			folder = known ?? next;
		}
		return join(this.root, folder, name);
	}

	private async unpack(path: string, packed: Uint8Array): Promise<void> {
		const target = this.place(path);
		const part = `${target}.part`;
		await mkdir(dirname(target), { recursive: true });
		await writeFile(`${part}.bz2`, packed);
		// Fails the run when FastDL sent something that is not bzip2.
		await run("bunzip2", ["-f", `${part}.bz2`]);
		await rename(part, target);
		const { size } = await stat(target);
		this.bytes += size;
		this.files += 1;
	}
}

/** The names a reference without extension may stand for. */
function stemNames(ref: string): string[] {
	const stem = ref.slice(0, -STEM_SUFFIX.length);
	const types = ref.toLowerCase().startsWith("models/")
		? ["mdl"]
		: ["vmt", "vtf"];
	const numbers = Array.from({ length: MAX_NUMBER + 1 }, (_, i) => String(i));
	return ["", ...numbers].flatMap((number) =>
		types.map((type) => `${stem}${number}.${type}`)
	);
}

/** The pack's maps in the hub's map cycle. */
async function cycleMaps(pack: ModePack): Promise<string[]> {
	const cycle = await readFile(join(HUB_DIR, "umc_mapcycle.txt"), "utf8");
	const names = cycle
		.split("\n")
		.map((line) => CYCLE_MAP_RE.exec(line)?.[1] ?? "")
		.filter(
			(name) =>
				pack.mapPrefixes.some((prefix) => name.startsWith(prefix)) &&
				!pack.leaveOutMaps?.includes(name)
		);
	return [...new Set(names)];
}

async function fetchMaps(
	pack: ModePack,
	fetcher: Fetcher,
	excluded: ReadonlySet<string>
): Promise<void> {
	if (pack.mapPrefixes.length === 0) {
		return;
	}
	const maps =
		(await readRotationMaps(pack, GAME_DIR, excluded)) ??
		(await cycleMaps(pack));
	const lost: string[] = [];
	await each(maps, async (name) => {
		if (!(await fetcher.get(`maps/${name}.bsp`))) {
			lost.push(name);
		}
	});
	console.log(`${pack.key}: ${maps.length - lost.length}/${maps.length} maps`);
	for (const name of lost.sort()) {
		console.log(`  map not on FastDL: ${name}`);
	}
}

async function fetchAssets(
	pack: ModePack,
	fetcher: Fetcher,
	options: {
		excluded: ReadonlySet<string>;
		root: string;
		sourcemod: string;
		stock: ReadonlySet<string>;
	}
): Promise<void> {
	const { excluded, root, sourcemod, stock } = options;
	const { refs } = await readModeReferences(pack, {
		game: GAME_DIR,
		mapConfigs: join(HUB_DIR, "map-cfg"),
		pluginSources: join(GAME_DIR, "server/plugins"),
		sourcemod,
	});
	const wildcards = [...refs.keys()].filter((ref) => ref.includes("*"));
	const isStem = (ref: string) => ref.indexOf("*") === ref.length - 1;
	const stems = wildcards.filter(
		(ref) => ref.endsWith(STEM_SUFFIX) && isStem(ref)
	);
	await each(
		stems.flatMap(stemNames).filter((path) => !stock.has(path.toLowerCase())),
		async (path) => {
			await fetcher.get(path);
		}
	);
	for (let round = 1; round <= MAX_ROUNDS; round += 1) {
		const wanted = new Map<string, string>();
		// A new lookup each round: it reads every folder listing only once.
		const disk = createContentLookup(root);
		// biome-ignore lint/performance/noAwaitInLoops: a round needs the last
		await resolveAssets(refs, {
			excluded,
			lookup: {
				find: async (path) => {
					const found = await disk.find(path);
					if (!found && fetcher.isNew(path)) {
						wanted.set(path.toLowerCase(), path);
					}
					return found;
				},
				match: disk.match,
			},
			read: (source) => readFile(join(root, source)),
			stock,
		});
		const paths = [...wanted.values()].filter(isSafeContentPath);
		if (paths.length === 0) {
			const open = wildcards.filter((ref) => !stems.includes(ref));
			console.log(`${pack.key}: ${open.length} names with a wildcard`);
			for (const ref of open.sort()) {
				console.log(`  can't be listed on FastDL: ${ref} <- ${refs.get(ref)}`);
			}
			return;
		}
		const before = fetcher.files;
		await each(paths, async (path) => {
			await fetcher.get(path);
		});
		console.log(
			`${pack.key}: round ${round}, ${fetcher.files - before} of ${paths.length} names found`
		);
	}
	throw new Error(`${pack.key}: still new files after ${MAX_ROUNDS} rounds`);
}

async function main(): Promise<void> {
	const { values } = parseArgs({
		options: {
			pack: { default: [], multiple: true, type: "string" },
			published: { default: [], multiple: true, type: "string" },
			root: { type: "string" },
			stock: { default: [], multiple: true, type: "string" },
		},
	});
	if (!(values.root && values.pack.length > 0 && values.stock.length > 0)) {
		throw new Error("Pass --root, --pack and --stock");
	}
	const root = resolve(values.root);
	const stock = await readStockPaths(values.stock);
	const manifests = await Promise.all(values.published.map(readManifestFile));
	const published = new Map(manifests.flatMap((packs) => [...packs]));
	const fetcher = new Fetcher(root);
	for (const pack of values.pack.flatMap((key) => [...selectModePacks(key)])) {
		const files = pack.excludePacks.flatMap((key) => published.get(key) ?? []);
		const excluded = new Set(files.map((file) => file.path.toLowerCase()));
		// biome-ignore lint/performance/noAwaitInLoops: packs share their files
		await fetchMaps(pack, fetcher, excluded);
		await fetchAssets(pack, fetcher, {
			excluded,
			root,
			sourcemod: join(GAME_DIR, "tf/addons/sourcemod"),
			stock,
		});
	}
	console.log(
		`fetched ${fetcher.files} files, ${(fetcher.bytes / 1024 / 1024).toFixed(1)} MB`
	);
}

await main();
