// File side of the mode packs: reads the plugins and configs a definition
// (mode-packs.ts) names and the published manifests,
// and returns the files the pack must hold.
import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

import type { ContentFileInput } from "./manifest";
import { type ResolvedAssets, resolveAssets } from "./mode-assets";
import type { ModePack } from "./mode-packs";
import { readRotationMaps } from "./mode-rotation";
import {
	createContentLookup,
	isIgnored,
	scanContent,
	scanListedFiles,
} from "./scan";
import {
	extractAssetRefs,
	extractListRefs,
	extractPluginRefs,
	parseMapConfigPlugins,
} from "./source-assets";
import { readSmxStrings } from "./source-formats";

const SMX_RE = /\.smx$/iu;
const PLUGIN_SOURCE_RE = /\.(?:sp|inc)$/iu;
/** Where a mode's `lists` and `sources` live in this repo, for reports. */
const GAME_DIR = "game/";
const PLUGIN_SOURCES_DIR = "game/server/plugins/";

/** File lists by pack key. */
export type PackFiles = Map<string, readonly ContentFileInput[]>;

/**
 * Pack manifests in a JSON file: one manifest as served by
 * `/api/content/packs/<key>/manifest`, or the array that `--out` writes.
 */
export async function readManifestFile(path: string): Promise<PackFiles> {
	const json: unknown = JSON.parse(await readFile(path, "utf8"));
	const packs: PackFiles = new Map();
	for (const pack of Array.isArray(json) ? json : [json]) {
		if (!(typeof pack?.key === "string" && Array.isArray(pack.files))) {
			throw new Error(`${path}: not a content pack manifest`);
		}
		packs.set(pack.key, pack.files);
	}
	return packs;
}

/** Null when there is no such file. */
async function readOptional(path: string): Promise<Buffer | null> {
	try {
		return await readFile(path);
	} catch (error) {
		const { code } = error as NodeJS.ErrnoException;
		if (code === "ENOENT" || code === "EISDIR") {
			return null;
		}
		throw error;
	}
}

/** A config path, or every file below it when it ends in `/`. */
async function listConfigs(root: string, config: string): Promise<string[]> {
	if (!config.endsWith("/")) {
		return [config];
	}
	const entries = await readdir(join(root, config), {
		recursive: true,
		withFileTypes: true,
	}).catch(() => []);
	const files = entries.flatMap((entry) =>
		entry.isFile() && !isIgnored(entry.name)
			? [
					relative(root, join(entry.parentPath, entry.name))
						.split(sep)
						.join("/"),
				]
			: []
	);
	return files.length > 0 ? files.sort() : [config];
}

export interface ModeReferences {
	/** Plugins and configs the definition needs that are not there. */
	missingSources: string[];
	/** Asset path or wildcard → the plugin or config that names it. */
	refs: Map<string, string>;
}

/** The `.sp` and `.inc` files of a `sources` entry, else the entry itself. */
async function listSources(dir: string, source: string): Promise<string[]> {
	const listed = await listConfigs(dir, source);
	const files = listed.filter((path) => PLUGIN_SOURCE_RE.test(path));
	return files.length > 0 ? files : [source];
}

interface RepoRefs {
	/** Files that are not there. */
	missing: string[];
	/** Asset path or wildcard, and the file that names it. */
	refs: [string, string][];
}

/** Asset references in files of this repo: `paths` under `dir`. */
async function readRepoRefs(
	paths: readonly string[],
	dir: string | undefined,
	repoDir: string,
	extract: (text: string) => string[]
): Promise<RepoRefs> {
	const missing: string[] = [];
	const refs: [string, string][] = [];
	for (const path of paths) {
		const from = `${repoDir}${path}`;
		// biome-ignore lint/performance/noAwaitInLoops: sequential by design
		const data = dir ? await readOptional(join(dir, path)) : null;
		if (data) {
			for (const ref of extract(data.toString("utf8"))) {
				refs.push([ref, from]);
			}
		} else {
			missing.push(from);
		}
	}
	return { missing, refs };
}

/** Asset references in a mode's plugin sources (`sources`, under `dir`). */
async function readSourceRefs(
	mode: ModePack,
	dir: string | undefined
): Promise<RepoRefs> {
	const entries = [...(mode.sources ?? [])];
	const files = dir
		? await Promise.all(entries.map((entry) => listSources(dir, entry)))
		: [entries];
	return readRepoRefs(files.flat(), dir, PLUGIN_SOURCES_DIR, extractAssetRefs);
}

/** The assets that a mode's plugins, configs, sources and file lists name. */
export async function readModeReferences(
	mode: ModePack,
	dirs: {
		game?: string;
		mapConfigs: string;
		pluginSources?: string;
		sourcemod: string;
	}
): Promise<ModeReferences> {
	const refs = new Map<string, string>();
	const missingSources: string[] = [];
	const plugins = new Set(mode.plugins);
	for (const name of mode.mapConfigs) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential by design
		const text = await readFile(join(dirs.mapConfigs, name), "utf8");
		for (const plugin of parseMapConfigPlugins(text)) {
			plugins.add(plugin);
		}
	}
	const configs = await Promise.all(
		mode.configs.map((config) => listConfigs(dirs.sourcemod, config))
	);
	for (const path of [...plugins, ...configs.flat()]) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential by design
		const data = await readOptional(join(dirs.sourcemod, path));
		if (!data) {
			missingSources.push(path);
			continue;
		}
		const named = SMX_RE.test(path)
			? extractPluginRefs(readSmxStrings(data))
			: extractAssetRefs(data.toString("utf8"));
		for (const ref of named) {
			if (!refs.has(ref)) {
				refs.set(ref, path);
			}
		}
	}
	const repo = [
		await readSourceRefs(mode, dirs.pluginSources),
		await readRepoRefs(mode.lists ?? [], dirs.game, GAME_DIR, extractListRefs),
	];
	missingSources.push(...repo.flatMap(({ missing }) => missing));
	for (const [ref, from] of repo.flatMap((found) => found.refs)) {
		if (!refs.has(ref)) {
			refs.set(ref, from);
		}
	}
	return { missingSources, refs };
}

export interface ModeBuildOptions {
	baseUrl: string;
	concurrency?: number;
	/** Maps and assets to leave out. */
	exclude?: RegExp;
	/**
	 * This repo's `game` folder, for modes with `lists` or a `rotation`;
	 * without it lists are reported as missing, and a rotation fails the build.
	 */
	game?: string;
	/** The hub's map configs (`game/custom/hub/map-cfg`). */
	mapConfigs: string;
	/**
	 * This repo's plugin sources (`game/server/plugins`), for modes with
	 * `sources`; without it those are reported as missing.
	 */
	pluginSources?: string;
	/** Live file lists: the packs to leave out, and the pack itself. */
	published: ReadonlyMap<string, readonly ContentFileInput[]>;
	root: string;
	sourcemod: string;
	stock: ReadonlySet<string>;
}

export interface ModeBuild extends Omit<ResolvedAssets, "files"> {
	/** Models, materials, sounds and particles. */
	assets: ContentFileInput[];
	/** Assets of 0 bytes (a broken copy of the content root), left out. */
	empty: string[];
	/** Other published files kept as they are (`keepPublished`). */
	keptAssets: ContentFileInput[];
	/** Published maps that are not under the root, kept as they are. */
	keptMaps: ContentFileInput[];
	/** Maps under the root. */
	maps: ContentFileInput[];
	missingSources: string[];
	/** Assets whose names are not portable / safe. */
	unsafe: string[];
}

/** Lower-cased paths of the packs a mode leaves out. */
function excludedPaths(
	mode: ModePack,
	published: ModeBuildOptions["published"]
): Set<string> {
	const paths = new Set<string>();
	for (const key of mode.excludePacks) {
		const files = published.get(key);
		if (!files) {
			throw new Error(`${mode.key}: needs the file list of the ${key} pack`);
		}
		for (const file of files) {
			paths.add(file.path.toLowerCase());
		}
	}
	return paths;
}

/** Is the path in a folder, or a file, of the mode's `leaveOut`? */
function isLeftOut(mode: ModePack, path: string): boolean {
	const lower = path.toLowerCase();
	return (mode.leaveOut ?? []).some((entry) =>
		lower.startsWith(entry.toLowerCase())
	);
}

/**
 * The maps of a mode: those under the root, and every published one that is
 * not there, so a root with a few new maps never drops the others. Maps in
 * `leaveOutMaps` are in neither. With a `rotation` only its maps count, and
 * those found nowhere are `missingMaps`.
 */
async function modeMaps(
	mode: ModePack,
	options: ModeBuildOptions,
	excluded: ReadonlySet<string>
) {
	if (mode.mapPrefixes.length === 0) {
		return { keptMaps: [], maps: [], missingMaps: [] };
	}
	const names = await readRotationMaps(mode, options.game, excluded);
	const played = names && new Set(names.map((name) => `maps/${name}.bsp`));
	const leftOut = new Set(
		(mode.leaveOutMaps ?? []).map((name) => `maps/${name}.bsp`.toLowerCase())
	);
	const scan = await scanContent({
		baseUrl: options.baseUrl,
		concurrency: options.concurrency,
		dirs: ["maps"],
		exclude: options.exclude,
		include: new RegExp(
			`^maps/(?:${mode.mapPrefixes.join("|")})[^/]*\\.bsp$`,
			"iu"
		),
		root: options.root,
	});
	const files = scan.files.filter((file) => {
		const path = file.path.toLowerCase();
		return !leftOut.has(path) && (played?.has(path) ?? true);
	});
	const fresh = new Set(files.map((file) => file.path.toLowerCase()));
	const kept = (options.published.get(mode.key) ?? []).filter((file) => {
		const path = file.path.toLowerCase();
		return (
			path.startsWith("maps/") &&
			(played?.has(path) ?? true) &&
			!(
				fresh.has(path) ||
				leftOut.has(path) ||
				options.exclude?.test(file.path)
			)
		);
	});
	if (files.length + kept.length === 0) {
		throw new Error(
			`${mode.key}: no maps under ${options.root} and none published`
		);
	}
	const held = new Set([
		...fresh,
		...kept.map((file) => file.path.toLowerCase()),
	]);
	const missingMaps = [...(played ?? [])]
		.filter((path) => !(held.has(path) || options.exclude?.test(path)))
		.map((path) => ({ from: `${GAME_DIR}${mode.rotation}`, path }));
	return { keptMaps: kept, maps: files, missingMaps };
}

const contentId = (file: ContentFileInput) =>
	`${file.sha256} ${file.path.toLowerCase()}`;

/**
 * For a `keepPublished` mode: its published files, maps aside, that are not in
 * `found` (lower-cased paths). Another pack's file under the same path takes
 * its place only when the content is the same.
 */
function publishedAssets(
	mode: ModePack,
	options: ModeBuildOptions,
	found: ReadonlySet<string>
): ContentFileInput[] {
	if (!mode.keepPublished) {
		return [];
	}
	const live = options.published.get(mode.key);
	if (!live) {
		throw new Error(`${mode.key}: needs its own published file list`);
	}
	const elsewhere = new Set(
		mode.excludePacks.flatMap((key) =>
			(options.published.get(key) ?? []).map(contentId)
		)
	);
	return live.filter((file) => {
		const path = file.path.toLowerCase();
		return !(
			path.startsWith("maps/") ||
			found.has(path) ||
			elsewhere.has(contentId(file)) ||
			isLeftOut(mode, path) ||
			options.exclude?.test(file.path)
		);
	});
}

/** Finds and hashes everything a mode pack must hold. */
export async function buildModeFiles(
	mode: ModePack,
	options: ModeBuildOptions
): Promise<ModeBuild> {
	const excluded = excludedPaths(mode, options.published);
	const { missingSources, refs } = await readModeReferences(mode, options);
	const lookup = createContentLookup(options.root);
	const { files, ...resolved } = await resolveAssets(refs, {
		excluded,
		lookup,
		read: (source) => readFile(join(options.root, source)),
		stock: options.stock,
	});
	const { files: found, skipped } = await scanListedFiles({
		baseUrl: options.baseUrl,
		concurrency: options.concurrency,
		files: files
			.filter((path) => !(isLeftOut(mode, path) || options.exclude?.test(path)))
			.map((path) => ({ optional: false, path })),
		lookup,
		root: options.root,
	});
	const { missingMaps, ...maps } = await modeMaps(mode, options, excluded);
	const assets = found.filter((file) => file.size > 0);
	const keptAssets = publishedAssets(
		mode,
		options,
		new Set(assets.map((file) => file.path.toLowerCase()))
	);
	const kept = new Set(keptAssets.map((file) => file.path.toLowerCase()));
	return {
		...resolved,
		...maps,
		assets,
		empty: found.filter((file) => file.size === 0).map((file) => file.path),
		keptAssets,
		missing: [
			...resolved.missing.filter(
				({ path }) => !(kept.has(path.toLowerCase()) || isLeftOut(mode, path))
			),
			...missingMaps,
		],
		missingSources,
		unsafe: skipped,
	};
}
