#!/usr/bin/env bun
// Builds Titan Desktop content manifests from a content directory and
// upserts them into MongoDB (ContentPack), or prints / writes them as JSON.
//
//   bun apps/server/scripts/build-content-manifest.ts [options]
//
// Options:
//   --root <dir>        content root (default: <repo>/game/tf)
//   --pack <spec>       key[:Name]=dir1,dir2 (repeatable). Default:
//                       core:Titan Core=materials,models,sound  and  maps:Titan Maps=maps
//                       key[:Name]=ff2:[<sourcemod dir>] is the Freak Fortress
//                       pack: the files FF2 Rewrite sends for the bosses in
//                       <dir>/data/freak_fortress_2/characters.cfg, from their
//                       <dir>/configs/freak_fortress_2/<boss>.cfg (default:
//                       this repo's game/tf/addons/sourcemod), looked up under
//                       the root, then its custom/* folders. Its files are
//                       left out of the folder packs of the same run.
//                       key=mode:<sourcemod dir> is a game-mode pack from
//                       mode-packs.ts, or all of them with the key `all`: its
//                       maps, plus the assets its plugins and configs under
//                       <dir> and its plugin sources and file lists in this
//                       repo's game/ name. mode-sf2 needs the source that
//                       game/scripts/fetch-sf2.sh fetches first. Maps the root
//                       lacks stay as published, and so do all other files of
//                       mode-mvm. maps-mvm holds the maps of the servers'
//                       rotation only (game/server/rotations/mvm.txt).
//                       Also left out of the folder packs of the same run.
//   --stock <dir>       a folder with the stock *_dir.vpk files (repeatable; a
//                       server has them in tf/ and hl2/). Needed for every pack
//                       but maps: a pack that would replace one of TF2's own
//                       files fails, see stock-files.ts for the few that may
//   --published <file>  with mode: packs: a live manifest (API or --out JSON,
//                       repeatable) of the pack itself or of one it leaves
//                       out. Without --dry-run the rest comes from the
//                       database.
//   --allow-missing     publish a mode: pack although plugins or configs it is
//                       built from are not under its sourcemod dir
//   --base-url <url>    CDN / FastDL base (default: $CONTENT_CDN_URL);
//                       {pack} in it becomes the pack's key
//   --out <file>        also write the manifests as JSON
//   --dry-run           don't touch the database (prints a summary)
//   --include <regex>   only include manifest paths matching this regex
//                       (folder packs only)
//   --exclude <regex>   skip manifest paths matching this regex (folder and
//                       mode: packs)
//   --concurrency <n>   hashing parallelism, 1-32 (default 8)
//   --allow-empty       a pack with no files is unpublished instead of
//                       failing the run
//
// Env: DATABASE_URL (default: local dev replica set), CONTENT_CDN_URL.
// File URLs are `${baseUrl}/${path}` with `path` relative to the root, which
// matches the FastDL layout the game servers already use.
import { readFileSync } from "node:fs";
import { stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { createDb, mongoose } from "@hype/db";

import { FF2_PACK, ff2PackFiles } from "../src/services/content/ff2-pack";
import { oneFolderSpelling } from "../src/services/content/folder-case";
import {
	type ContentFileInput,
	computeTreeHash,
	contentUrl,
	defaultVersion,
	isAllowedContentUrl,
	type PublishPackInput,
	totalSize,
} from "../src/services/content/manifest";
import {
	buildModeFiles,
	type PackFiles,
	readManifestFile,
} from "../src/services/content/mode-build";
import {
	type ModePack,
	MVM_PACK,
	selectModePacks,
} from "../src/services/content/mode-packs";
import { formatModeBuild } from "../src/services/content/mode-report";
import {
	parseConcurrency,
	parseFilterPattern,
	scanContent,
	scanListedFiles,
} from "../src/services/content/scan";
import {
	assertNoStockClash,
	readStockPaths,
} from "../src/services/content/stock-files";
import {
	getManifest,
	publishPack,
	unpublishPack,
} from "../src/services/content/store";

const DEFAULT_ROOT = resolve(import.meta.dir, "../../../game/tf");
const DEFAULT_SOURCEMOD = join(DEFAULT_ROOT, "addons/sourcemod");
const GAME_DIR = resolve(import.meta.dir, "../../../game");
const MAP_CONFIGS = join(GAME_DIR, "custom/hub/map-cfg");
const PLUGIN_SOURCES = join(GAME_DIR, "server/plugins");
const FF2_SPEC = "ff2:";
const MODE_SPEC = "mode:";
const DEFAULT_DB = "mongodb://127.0.0.1:27017/hype?replicaSet=rs0";
const DEFAULT_PACKS = [
	"core:Titan Core=materials,models,sound",
	"maps:Titan Maps=maps",
];
const DESCRIPTIONS: Record<string, string> = {
	core: "Materials, models and sounds used on every Titan server.",
	maps: "Custom maps played on Titan servers.",
	[FF2_PACK.key]: FF2_PACK.description,
	[MVM_PACK.key]: MVM_PACK.description,
	"maps-ma":
		"Machine Attacks campaign maps (Episodes 1–16b) for Mann vs Machine.",
};
const PACK_SPEC_RE = /^([a-z0-9][a-z0-9-]*)(?::([^=]+))?=(.+)$/;

async function isDirectory(path: string): Promise<boolean> {
	try {
		return (await stat(path)).isDirectory();
	} catch {
		return false;
	}
}

interface PackSpec {
	dirs: string[];
	/** SourceMod folder of a Freak Fortress pack (`ff2:`). */
	ff2?: string;
	key: string;
	/** A game-mode pack (`mode:`) and the SourceMod folder it is built from. */
	mode?: { pack: ModePack; sourcemod: string };
	name: string;
}

function parsePackSpec(spec: string): PackSpec | PackSpec[] {
	const match = PACK_SPEC_RE.exec(spec);
	if (!(match?.[1] && match[3])) {
		throw new Error(`Invalid --pack "${spec}" (expected key[:Name]=dir1,dir2)`);
	}
	const [, key] = match;
	if (match[3].startsWith(FF2_SPEC)) {
		const dir = match[3].slice(FF2_SPEC.length).trim();
		return {
			dirs: [],
			ff2: dir ? resolve(dir) : DEFAULT_SOURCEMOD,
			key,
			name: match[2]?.trim() || FF2_PACK.name,
		};
	}
	if (match[3].startsWith(MODE_SPEC)) {
		const dir = match[3].slice(MODE_SPEC.length).trim();
		if (!dir) {
			throw new Error(`--pack "${spec}" needs a sourcemod dir after mode:`);
		}
		return selectModePacks(key).map((pack) => ({
			dirs: [],
			key: pack.key,
			mode: { pack, sourcemod: resolve(dir) },
			name: pack.name,
		}));
	}
	return {
		dirs: match[3]
			.split(",")
			.map((d) => d.trim())
			.filter(Boolean),
		key,
		name: match[2]?.trim() || `Titan ${key}`,
	};
}

/** `ff2:` and `mode:` packs: built from file lists, before folder packs. */
const isListed = (spec: PackSpec) => Boolean(spec.ff2 || spec.mode);

const formatBytes = (n: number) =>
	n > 1024 * 1024
		? `${(n / 1024 / 1024).toFixed(1)} MB`
		: `${(n / 1024).toFixed(1)} KB`;

interface RunOptions {
	allowEmpty: boolean;
	allowMissing: boolean;
	baseUrl: string;
	/** Lower-cased paths the `ff2:` and `mode:` packs of this run hold. */
	claimed: Set<string>;
	concurrency: number;
	dryRun: boolean;
	exclude?: RegExp;
	include?: RegExp;
	/** Live file lists for `mode:` packs, and the packs built in this run. */
	published: PackFiles;
	root: string;
	/** Lower-cased files of the stock game, which no pack may replace. */
	stock: ReadonlySet<string>;
}

const packBaseUrl = (baseUrl: string, key: string) =>
	baseUrl.replaceAll("{pack}", key);

const readText = (path: string) => {
	try {
		return readFileSync(path, "utf8");
	} catch {
		return null;
	}
};

/** Hashes the files FF2 Rewrite sends for a SourceMod folder's boss list. */
async function scanFf2Pack(key: string, dir: string, options: RunOptions) {
	const list = readText(join(dir, "data/freak_fortress_2/characters.cfg"));
	if (list === null) {
		throw new Error(`no data/freak_fortress_2/characters.cfg under ${dir}`);
	}
	const { files: wanted, missingConfigs } = ff2PackFiles(list, (boss) =>
		readText(join(dir, "configs/freak_fortress_2", `${boss}.cfg`))
	);
	if (missingConfigs.length > 0) {
		throw new Error(`bosses without a config: ${missingConfigs.join(", ")}`);
	}
	const { files, missing, skipped } = await scanListedFiles({
		baseUrl: packBaseUrl(options.baseUrl, key),
		concurrency: options.concurrency,
		files: wanted,
		root: options.root,
	});
	for (const path of missing) {
		console.warn(`  missing under ${options.root}: ${path}`);
	}
	for (const path of skipped) {
		console.warn(`  skip (unsafe path): ${path}`);
	}
	return files;
}

/** Live file lists the modes need that `--published` didn't give. */
async function loadPublished(specs: readonly PackSpec[], options: RunOptions) {
	const keys = new Set(
		specs.flatMap(({ key, mode }) =>
			mode ? [key, ...mode.pack.excludePacks] : []
		)
	);
	for (const key of keys) {
		if (!options.published.has(key)) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			const manifest = await getManifest(key);
			if (manifest) {
				options.published.set(key, manifest.files);
			}
		}
	}
}

/** A game-mode pack's maps and assets; prints what it could not find. */
async function scanModePack(
	{ pack, sourcemod }: NonNullable<PackSpec["mode"]>,
	options: RunOptions
) {
	if (options.stock.size === 0) {
		throw new Error(`${pack.key}: mode: packs need --stock <dir>`);
	}
	const build = await buildModeFiles(pack, {
		...options,
		baseUrl: packBaseUrl(options.baseUrl, pack.key),
		game: GAME_DIR,
		mapConfigs: MAP_CONFIGS,
		pluginSources: PLUGIN_SOURCES,
		sourcemod,
	});
	const size = formatBytes(totalSize(build.assets));
	console.log(formatModeBuild(pack.key, build, size));
	if (
		build.missingSources.length > 0 &&
		!(options.dryRun || options.allowMissing)
	) {
		throw new Error(
			`${pack.key}: plugins or configs are missing under ${sourcemod}, so its assets would be incomplete (game/scripts/fetch-sf2.sh gets slender/source/; pass --allow-missing to publish anyway)`
		);
	}
	return [
		...build.keptMaps,
		...build.maps,
		...build.keptAssets,
		...build.assets,
	];
}

/** Finds a pack's files, printing what was skipped or missing. */
function scanPack(spec: PackSpec, options: RunOptions) {
	if (spec.ff2) {
		return scanFf2Pack(spec.key, spec.ff2, options);
	}
	return spec.mode
		? scanModePack(spec.mode, options)
		: scanFolderPack(spec, options);
}

async function scanFolderPack(spec: PackSpec, options: RunOptions) {
	const present = await Promise.all(
		spec.dirs.map((dir) => isDirectory(join(options.root, dir)))
	);
	const missing = spec.dirs.filter((_, i) => !present[i]);
	if (missing.length > 0) {
		console.warn(`  missing under ${options.root}: ${missing.join(", ")}`);
	}
	const { files, skipped, symlinks } = await scanContent({
		baseUrl: packBaseUrl(options.baseUrl, spec.key),
		concurrency: options.concurrency,
		dirs: spec.dirs,
		exclude: options.exclude,
		include: options.include,
		root: options.root,
		skip: options.claimed,
	});
	for (const path of skipped) {
		console.warn(`  skip (unsafe path): ${path}`);
	}
	for (const path of symlinks) {
		console.warn(`  skip (symlink, not followed): ${path}`);
	}
	return files;
}

/**
 * A pack with no files fails the run (so a typo or an unmounted folder can't
 * silently leave the old manifest live) unless `--allow-empty`, which
 * unpublishes it.
 */
async function handleEmptyPack(spec: PackSpec, options: RunOptions) {
	const where = spec.ff2
		? `${options.root} for the bosses in ${spec.ff2}`
		: spec.dirs.join(", ");
	if (!options.allowEmpty) {
		throw new Error(
			`${spec.key}: no files under ${where} — refusing to leave the previous manifest live (pass --allow-empty to unpublish it)`
		);
	}
	if (options.dryRun) {
		console.log(`- ${spec.key}: no files, would unpublish (dry run)`);
		return;
	}
	const found = await unpublishPack(spec.key);
	console.log(
		`- ${spec.key}: no files under ${where}${found ? ", unpublished" : ""}`
	);
}

async function buildPack(
	spec: PackSpec,
	index: number,
	options: RunOptions
): Promise<PublishPackInput | null> {
	const listed = isListed(spec);
	const files: ContentFileInput[] = oneFolderSpelling(
		await scanPack(spec, options)
	);
	if (listed) {
		options.published.set(spec.key, files);
		for (const file of files) {
			options.claimed.add(file.path.toLowerCase());
		}
	}
	if (files.length === 0) {
		await handleEmptyPack(spec, options);
		return null;
	}
	assertNoStockClash(spec.key, files, options.stock);
	const input: PublishPackInput = {
		description: spec.mode?.pack.description ?? DESCRIPTIONS[spec.key] ?? "",
		files,
		key: spec.key,
		name: spec.name,
		// An `ff2:` or `mode:` pack keeps the place it has in the list.
		...(listed ? {} : { sort: index }),
	};
	const size = formatBytes(totalSize(files));
	if (options.dryRun) {
		const tree = computeTreeHash(files);
		console.log(
			`- ${spec.key}: ${files.length} files, ${size}, version ${defaultVersion(tree)} (dry run)`
		);
		return input;
	}
	const { changed, pack } = await publishPack(input);
	console.log(
		`- ${spec.key}: ${pack.fileCount} files, ${size}, version ${pack.version}${changed ? "" : " (unchanged)"}`
	);
	return input;
}

async function main() {
	const { values } = parseArgs({
		options: {
			"allow-empty": { default: false, type: "boolean" },
			"allow-missing": { default: false, type: "boolean" },
			"base-url": { type: "string" },
			concurrency: { type: "string" },
			"dry-run": { default: false, type: "boolean" },
			exclude: { type: "string" },
			include: { type: "string" },
			out: { type: "string" },
			pack: { multiple: true, type: "string" },
			published: { default: [], multiple: true, type: "string" },
			root: { type: "string" },
			stock: { default: [], multiple: true, type: "string" },
		},
	});
	const baseUrl = values["base-url"] ?? process.env.CONTENT_CDN_URL;
	if (!baseUrl) {
		throw new Error("Set CONTENT_CDN_URL or pass --base-url");
	}
	// Fail before hashing anything: the server would reject every file.
	if (
		!isAllowedContentUrl(
			contentUrl(
				packBaseUrl(baseUrl, "core"),
				"materials/x.vtf",
				"0".repeat(64)
			)
		)
	) {
		throw new Error(
			`Invalid base URL "${baseUrl}" (https, DNS host, no port/credentials; CONTENT_CDN_HOSTS when set)`
		);
	}
	const options: RunOptions = {
		allowEmpty: values["allow-empty"],
		allowMissing: values["allow-missing"],
		baseUrl,
		claimed: new Set(),
		concurrency: parseConcurrency(values.concurrency),
		dryRun: values["dry-run"],
		exclude: parseFilterPattern(values.exclude, "--exclude"),
		include: parseFilterPattern(values.include, "--include"),
		published: new Map(),
		root: resolve(values.root ?? DEFAULT_ROOT),
		stock: await readStockPaths(values.stock),
	};
	for (const path of values.published) {
		for (const [key, files] of await readManifestFile(path)) {
			options.published.set(key, files);
		}
	}
	const specs = (values.pack?.length ? values.pack : DEFAULT_PACKS).flatMap(
		parsePackSpec
	);

	if (!options.dryRun) {
		await createDb({ DATABASE_URL: process.env.DATABASE_URL ?? DEFAULT_DB });
		await loadPublished(specs, options);
	}

	const manifests: PublishPackInput[] = [];
	// `ff2:` packs first, then `mode:` ones, so that each pack knows which
	// files the ones before it hold.
	const rank = (spec: PackSpec) => (isListed(spec) ? Number(!spec.ff2) : 2);
	const order = [...specs.entries()].sort(([, a], [, b]) => rank(a) - rank(b));
	for (const [index, spec] of order) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential by design
		const input = await buildPack(spec, index, options);
		if (input) {
			manifests.push(input);
		}
	}

	if (values.out) {
		await writeFile(values.out, `${JSON.stringify(manifests, null, 2)}\n`);
		console.log(`wrote ${values.out}`);
	}
	if (!options.dryRun) {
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
