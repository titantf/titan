// Asset paths as SourceMod configs, download lists and plugins write them,
// turned into game-folder paths. Used by the mode packs (mode-assets.ts) to
// find what a mode makes clients download. Pure functions, no file access.
import { posix } from "node:path";

const ASSET_EXT_RE = /\.(?:mdl|vvd|vtx|phy|ani|vmt|vtf|wav|mp3|ogg|pcf)$/iu;
const SOUND_EXT_RE = /\.(?:wav|mp3|ogg)$/iu;
const MATERIAL_EXT_RE = /\.(?:vmt|vtf)$/iu;
const PARTICLE_EXT_RE = /\.pcf$/iu;
const TOP_DIR_RE = /^(?:materials|models|sound|particles)\//iu;
/** A model or material written without its extension (`models/x/boss`). */
const STEM_RE = /^(?:materials|models)\/(?:[^/]+\/)+[^/]+$/iu;
/** Source sound-channel prefixes (`)`, `#`, `*`, `^`, ...) before a path. */
const SOUND_CHARS_RE = /^[*#@<>^)(}$!?&~]+/u;
/** Client commands that take a sound path (`playgamesound ui/x.wav`). */
const PLAY_COMMAND_RE = /^(?:play|playgamesound)\s+/iu;
const SLASHES_RE = /[\\/]+/gu;
const LEADING_RE = /^(?:\.\/|\/)+/u;
/** printf-style placeholders in plugin paths (`trade_%i`, `%02d`, `%s`). */
const FORMAT_RE = /%[-+ 0#]*\d*(?:\.\d+)?[cdisuxf]/gu;
/** A wildcard path must keep a real folder: `sound/*` would match it all. */
const FIXED_FOLDER_RE = /^[^/*]+\/[^/*]+\//u;
/** A folder, then a name: not `models/.mdl` or `models/dx80.vtx`. */
const NAMED_MODEL_RE = /^models\/.*[^/]\/(?!\.)[^/]*[\p{L}\p{N}][^/]*$/iu;
const NAMED_FILE_RE = /\/(?!\.)[^/]*[\p{L}\p{N}][^/]*\.[^/.]+$/u;
const MODEL_DIR_RE = /^models\//iu;
const UNSAFE_RE = /\.\.\/|[:;{}"|<>]/u;
/** A quoted string (kept), or a comment, which may hold quotes itself. */
const QUOTED_OR_COMMENT_RE = /"((?:\\"|[^"\r\n])*)"|\/\/[^\r\n]*/gu;
const LINE_COMMENT_RE = /\s*\/\/.*$/u;
const NEWLINE_RE = /\r?\n/u;
const QUOTE_RE = /\\?"/gu;
/** Rows of a file list that the pack can't serve: see `extractListRefs`. */
const UNSERVED_CELL_RE = /^(?:map$|missing:)/u;
const MAP_CFG_PLUGIN_RE = /^\s*sm\s+plugins\s+load\s+"?([\w./-]+?)"?\s*$/iu;
const SMX_EXT_RE = /\.smx$/iu;

/** Backslashes to `/`, no doubled or leading slashes, no surrounding blanks. */
export function normalizeAssetPath(raw: string): string {
	return raw.trim().replace(SLASHES_RE, "/").replace(LEADING_RE, "");
}

/**
 * `materials/<name>` for a name that may climb out of its folder, as models
 * and materials do (`models/player/x/../../effects/glow`); null when it leaves
 * `materials/`.
 */
export function materialPath(name: string): string | null {
	const path = posix.normalize(`materials/${normalizeAssetPath(name)}`);
	return path.startsWith("materials/") ? path : null;
}

function topDirFor(path: string): string {
	if (SOUND_EXT_RE.test(path)) {
		return "sound";
	}
	if (MATERIAL_EXT_RE.test(path)) {
		return "materials";
	}
	return PARTICLE_EXT_RE.test(path) ? "particles" : "models";
}

/**
 * The game-folder path for an asset name as configs and plugins write it:
 * sounds are relative to `sound/`, materials to `materials/`, particles to
 * `particles/`. A `models/` or `materials/` path without an extension (FF2's
 * `mod_download` and `mat_download`) becomes `<path>.*`, and a printf
 * placeholder becomes `*`; mode-assets.ts expands both. Null for anything
 * that names no client asset, or that would match a whole folder tree.
 */
export function qualifyAssetPath(raw: string): string | null {
	const text = raw
		.replace(QUOTE_RE, "")
		.trim()
		.replace(PLAY_COMMAND_RE, "")
		.replace(SOUND_CHARS_RE, "")
		.replace(FORMAT_RE, "*");
	const named = normalizeAssetPath(text);
	if (UNSAFE_RE.test(named) || named.endsWith("/")) {
		return null;
	}
	let path: string;
	if (!ASSET_EXT_RE.test(named)) {
		if (!STEM_RE.test(named)) {
			return null;
		}
		path = `${named}.*`;
	} else if (TOP_DIR_RE.test(named)) {
		path = named;
	} else {
		path = `${topDirFor(named)}/${named}`;
	}
	const namedRe = MODEL_DIR_RE.test(path) ? NAMED_MODEL_RE : NAMED_FILE_RE;
	if (!namedRe.test(path)) {
		return null;
	}
	return path.includes("*") && !FIXED_FOLDER_RE.test(path) ? null : path;
}

function collect(values: Iterable<string>): string[] {
	const refs = new Set<string>();
	for (const value of values) {
		const path = qualifyAssetPath(value);
		if (path) {
			refs.add(path);
		}
	}
	return [...refs].sort();
}

function* textValues(text: string): Generator<string> {
	for (const match of text.matchAll(QUOTED_OR_COMMENT_RE)) {
		if (match[1]) {
			yield match[1];
		}
	}
	// Download lists (`downloads.ini`) name one file per line, unquoted.
	for (const line of text.split(NEWLINE_RE)) {
		const bare = line.replace(LINE_COMMENT_RE, "").trim();
		if (bare && !bare.includes('"')) {
			yield bare;
		}
	}
}

/**
 * Asset paths a SourceMod config, download list or plugin source (`.sp`)
 * names: every quoted string and every unquoted line, comments left out.
 */
export const extractAssetRefs = (text: string): string[] =>
	collect(textValues(text));

/**
 * Asset paths in a tab-separated file list of this repo
 * (`game/custom/mvm/*.txt`), one file a line, `#` for comments. A row's file
 * is its last cell that is an asset path, since a cell before it can hold the
 * path at the source. Rows that say `map` (packed inside the map) or
 * `missing: <why>` are left out.
 */
export function extractListRefs(text: string): string[] {
	const refs = new Set<string>();
	for (const line of text.split(NEWLINE_RE)) {
		const cells = line.split("\t").map((cell) => cell.trim());
		if (
			line.startsWith("#") ||
			cells.some((cell) => UNSERVED_CELL_RE.test(cell))
		) {
			continue;
		}
		const path = cells.findLast(
			(cell) =>
				TOP_DIR_RE.test(cell) &&
				ASSET_EXT_RE.test(cell) &&
				!UNSAFE_RE.test(cell)
		);
		if (path) {
			refs.add(path);
		}
	}
	return [...refs].sort();
}

/** Asset paths among the strings compiled into a plugin (`.smx`). */
export const extractPluginRefs = (strings: readonly string[]): string[] =>
	collect(strings);

/**
 * Plugins a map config loads (`sm plugins load disabled/szf/szf`), as paths
 * under `addons/sourcemod/`.
 */
export function parseMapConfigPlugins(text: string): string[] {
	const plugins = new Set<string>();
	for (const line of text.split(NEWLINE_RE)) {
		const match = MAP_CFG_PLUGIN_RE.exec(line.replace(LINE_COMMENT_RE, ""));
		if (match?.[1]) {
			plugins.add(`plugins/${match[1].replace(SMX_EXT_RE, "")}.smx`);
		}
	}
	return [...plugins];
}
