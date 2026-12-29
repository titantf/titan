#!/usr/bin/env bun
// Builds the "We Are Titan" content pack (key weare-titan, target pictures:
// Titan Desktop saves it to the player's Pictures folder, never into TF2)
// from every visible picture of the /weare wall, and upserts it into MongoDB
// (ContentPack). Re-run it to add pictures approved since the last build.
//
//   bun apps/server/scripts/build-weare-pack.ts [options]
//
// Options:
//   --dry-run                  don't write to the database (prints a summary)
//   --out <file>               also write the pack (publish input) as JSON
//   --limit <n>                only the first n pictures, oldest first
//                              (with --dry-run only: never publishes a part)
//   --concurrency <n>          parallel downloads, 1-32 (default 8)
//   --cache <file>             sha256/size per gallery key (default
//                              .cache/weare-pack-hashes.json in the cwd)
//   --allow-missing            leave out pictures that fail to download
//                              instead of failing the run
//   --from-manifest <url|file> read the pictures from a wall archive
//                              manifest (gallery/weare/manifest.json) instead
//                              of the database (with --dry-run only: it
//                              does not know which pictures staff hid)
//   --download-from <template> read the bytes from a mirror instead of R2,
//                              e.g. https://weare.titan.tf/assets/images/{name}
//                              ({key}, {ext}, {name}); each file must still
//                              match its key (MD5), i.e. be the R2 original
//
// Env: DATABASE_URL (default: local dev replica set). CONTENT_CDN_HOSTS, when
// set, must allow media.titan.tf.
//
// Files: `<year>/<YYYY-MM-DD> <key>.<ext>` (UTC date taken, `Undated/` without
// one), URL `https://media.titan.tf/gallery/weare/orig/<key>.<ext>`. Every
// original is downloaded and hashed (players verify the sha256); the cache
// can never go stale because a gallery key is the MD5 prefix of the bytes.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";

import { createDb, GalleryImageModel, mongoose } from "@hype/db";

import {
	type DownloadHash,
	downloadHash,
	mapPool,
} from "../src/services/content/download-hash";
import {
	computeTreeHash,
	defaultVersion,
	publishPackInput,
	totalSize,
} from "../src/services/content/manifest";
import { parseConcurrency } from "../src/services/content/scan";
import { publishPack } from "../src/services/content/store";
import {
	fillUrlTemplate,
	type HashCache,
	parseArchiveManifest,
	parseHashCache,
	sortPictures,
	uniquePictures,
	WEARE_PACK,
	WEARE_SET,
	type WearePicture,
	weareOriginalUrl,
	wearePackFiles,
	wearePackInput,
} from "../src/services/content/weare-pack";

const DEFAULT_DB = "mongodb://127.0.0.1:27017/hype?replicaSet=rs0";
const DEFAULT_CACHE = ".cache/weare-pack-hashes.json";
const CACHE_SAVE_EVERY = 50;
const LIMIT_RE = /^[1-9]\d*$/;

const formatBytes = (n: number) =>
	n > 1024 ** 3
		? `${(n / 1024 ** 3).toFixed(2)} GB`
		: `${(n / 1024 / 1024).toFixed(1)} MB`;

async function loadManifest(source: string): Promise<WearePicture[]> {
	if (source.startsWith("https://") || source.startsWith("http://")) {
		const response = await fetch(source);
		if (!response.ok) {
			throw new Error(`${source}: HTTP ${response.status}`);
		}
		return parseArchiveManifest(await response.json());
	}
	return parseArchiveManifest(JSON.parse(await readFile(source, "utf8")));
}

/** Visible pictures of the wall (staff-hidden ones and videos stay out). */
async function loadFromDatabase(): Promise<WearePicture[]> {
	const rows = await GalleryImageModel.find({
		hidden: false,
		set: WEARE_SET,
		video: null,
	})
		.select("ext key name size takenAt")
		.lean();
	return rows.map((row) => ({
		ext: row.ext ?? "jpg",
		key: row.key,
		name: row.name,
		size: row.size ?? null,
		takenAt: row.takenAt,
	}));
}

async function readCache(path: string): Promise<HashCache> {
	try {
		return parseHashCache(await readFile(path, "utf8"));
	} catch {
		return {};
	}
}

async function writeCache(path: string, cache: HashCache): Promise<void> {
	await mkdir(dirname(path), { recursive: true });
	const tmp = `${path}.${process.pid}.tmp`;
	await writeFile(tmp, `${JSON.stringify(cache)}\n`);
	await rename(tmp, path);
}

interface HashRun {
	cache: HashCache;
	cachePath: string;
	concurrency: number;
	downloadFrom?: string;
}

/** Downloads and hashes every picture not in the cache; returns failures. */
async function hashPictures(
	pictures: readonly WearePicture[],
	run: HashRun
): Promise<{ key: string; reason: string }[]> {
	const todo = pictures.filter((p) => !run.cache[p.key]);
	console.log(
		`${pictures.length - todo.length} cached, ${todo.length} to download (${run.concurrency} at a time)`
	);
	let done = 0;
	let bytes = 0;
	let saving = Promise.resolve();
	const progress = (final = false) => {
		const line = `  ${done}/${todo.length} downloaded, ${formatBytes(bytes)}`;
		if (process.stderr.isTTY) {
			process.stderr.write(`\r${line}${final ? "\n" : ""}`);
		} else if (final || done % 100 === 0) {
			console.error(line);
		}
	};
	const results = await mapPool(todo, run.concurrency, async (picture) => {
		const url = run.downloadFrom
			? fillUrlTemplate(run.downloadFrom, picture)
			: weareOriginalUrl(picture);
		let hash: DownloadHash;
		try {
			hash = await downloadHash(url);
		} finally {
			done += 1;
			progress();
		}
		if (!hash.md5.startsWith(picture.key)) {
			throw new Error(`bytes from ${url} are not picture ${picture.key}`);
		}
		bytes += hash.size;
		run.cache[picture.key] = { sha256: hash.sha256, size: hash.size };
		if (done % CACHE_SAVE_EVERY === 0) {
			saving = saving.then(() => writeCache(run.cachePath, run.cache));
		}
	});
	if (todo.length > 0) {
		progress(true);
	}
	await saving;
	await writeCache(run.cachePath, run.cache);
	return results.flatMap((result, i) =>
		result.status === "rejected"
			? [
					{
						key: todo[i]?.key ?? "?",
						reason:
							result.reason instanceof Error
								? result.reason.message
								: String(result.reason),
					},
				]
			: []
	);
}

/** Pictures whose downloaded size differs from the size on record. */
const sizeMismatches = (pictures: readonly WearePicture[], cache: HashCache) =>
	pictures.filter((p) => {
		const hashed = cache[p.key];
		return hashed && typeof p.size === "number" && hashed.size !== p.size;
	});

function parseOptions() {
	const { values } = parseArgs({
		options: {
			"allow-missing": { default: false, type: "boolean" },
			cache: { type: "string" },
			concurrency: { type: "string" },
			"download-from": { type: "string" },
			"dry-run": { default: false, type: "boolean" },
			"from-manifest": { type: "string" },
			limit: { type: "string" },
			out: { type: "string" },
		},
	});
	if (values.limit !== undefined && !LIMIT_RE.test(values.limit)) {
		throw new Error(`Invalid --limit "${values.limit}"`);
	}
	if (values.limit !== undefined && !values["dry-run"]) {
		throw new Error("--limit builds part of the pack: use it with --dry-run");
	}
	if (values["from-manifest"] !== undefined && !values["dry-run"]) {
		throw new Error(
			"--from-manifest ignores pictures staff hid: use it with --dry-run"
		);
	}
	const downloadFrom = values["download-from"];
	if (downloadFrom && !downloadFrom.startsWith("https://")) {
		throw new Error("--download-from needs an https:// address");
	}
	return {
		allowMissing: values["allow-missing"],
		cachePath: resolve(values.cache ?? DEFAULT_CACHE),
		concurrency: parseConcurrency(values.concurrency),
		downloadFrom,
		dryRun: values["dry-run"],
		fromManifest: values["from-manifest"],
		limit: values.limit === undefined ? undefined : Number(values.limit),
		out: values.out,
	};
}

async function main() {
	const options = parseOptions();
	const needsDb = options.fromManifest === undefined;
	if (needsDb) {
		await createDb({ DATABASE_URL: process.env.DATABASE_URL ?? DEFAULT_DB });
	}
	const source = options.fromManifest
		? await loadManifest(options.fromManifest)
		: await loadFromDatabase();
	const all = sortPictures(uniquePictures(source));
	const pictures = options.limit ? all.slice(0, options.limit) : all;
	console.log(
		`${WEARE_PACK.key}: ${all.length} pictures in ${options.fromManifest ?? "the database"}${options.limit ? `, using the first ${pictures.length}` : ""}`
	);

	const cache = await readCache(options.cachePath);
	const failures = await hashPictures(pictures, {
		cache,
		cachePath: options.cachePath,
		concurrency: options.concurrency,
		downloadFrom: options.downloadFrom,
	});
	for (const failure of failures.slice(0, 10)) {
		console.warn(`  failed ${failure.key}: ${failure.reason}`);
	}
	if (failures.length > 0 && !options.allowMissing) {
		throw new Error(
			`${failures.length} of ${pictures.length} pictures failed to download: not publishing a partial pack (--allow-missing leaves them out)`
		);
	}

	const files = wearePackFiles(pictures, cache);
	if (files.length === 0) {
		throw new Error("No pictures to put in the pack");
	}
	// Same checks as the publish route (paths, URLs vs CONTENT_CDN_HOSTS, caps).
	const input = publishPackInput.parse(wearePackInput(files));
	const mismatched = sizeMismatches(pictures, cache);
	const undated = files.filter((f) => f.path.startsWith("Undated/")).length;
	console.log(
		`- ${files.length} files, ${formatBytes(totalSize(files))}, ${undated} undated, version ${defaultVersion(computeTreeHash(files))}`
	);
	console.log(
		`  sizes: ${mismatched.length === 0 ? "all match the source" : `${mismatched.length} differ from the source (${mismatched.map((p) => p.key).join(", ")})`}`
	);
	for (const file of [...files.slice(0, 3), ...files.slice(-2)]) {
		console.log(`  ${file.path}  ${file.size} B  ${file.url}`);
	}

	if (options.out) {
		await writeFile(options.out, `${JSON.stringify(input, null, 2)}\n`);
		console.log(`wrote ${options.out}`);
	}
	if (options.dryRun) {
		console.log("dry run: nothing published");
	} else {
		const { changed, pack } = await publishPack(input);
		console.log(
			`published ${pack.key} ${pack.version}${changed ? "" : " (unchanged)"}`
		);
	}
	if (needsDb) {
		await mongoose.disconnect();
	}
}

try {
	await main();
} catch (error: unknown) {
	console.error(error instanceof Error ? error.message : error);
	await mongoose.disconnect().catch(() => undefined);
	process.exit(1);
}
