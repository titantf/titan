// Parsers for Source engine files, used to work out which files a game mode
// makes clients download (scripts/build-mode-packs.ts): VPK directory
// listings (the stock game files), the materials a model (.mdl) uses, the
// textures a material (.vmt) uses, and the asset paths that SourceMod
// configs and plugin sources name. Pure functions, no file access.

/** Files the engine loads next to a model's `.mdl` (when they exist). */
export const MODEL_COMPANIONS = [
	".vvd",
	".dx80.vtx",
	".dx90.vtx",
	".sw.vtx",
	".vtx",
	".phy",
	".ani",
] as const;

const ASSET_EXT_RE =
	/\.(?:mdl|vvd|vtx|phy|ani|vmt|vtf|wav|mp3|ogg|pcf|ttf|otf)$/iu;
const SOUND_EXT_RE = /\.(?:wav|mp3|ogg)$/iu;
const MATERIAL_EXT_RE = /\.(?:vmt|vtf)$/iu;
const MODEL_EXT_RE = /\.(?:mdl|vvd|vtx|phy|ani)$/iu;
const TOP_DIR_RE = /^(?:materials|models|sound|particles|resource)\//iu;
/** Source sound-channel prefixes (`)`, `#`, `*`, `^`, ...) before a path. */
const SOUND_CHARS_RE = /^[*#@<>^)(}$!?&~]+/u;
const SLASHES_RE = /[\\/]+/gu;
const LEADING_RE = /^(?:\.\/|\/)+/u;
/** printf-style placeholders in plugin paths (`trade_%i`, `%02d`, `%s`). */
const FORMAT_RE = /%[-+ 0#]*\d*(?:\.\d+)?[cdisuxf]/gu;
const QUOTED_RE = /"([^"\r\n]*)"/gu;
/** FF2 Rewrite `download` sections: `"models/x/y" "mdl"`, `"materials/x" "mat"`. */
const FF2_DOWNLOAD_RE = /"([^"\r\n]+)"\s+"(mdl|mat)"/giu;
const LINE_COMMENT_RE = /\s*\/\/.*$/u;
const NEWLINE_RE = /\r?\n/u;
const URL_RE = /^[a-z]+:\/\//iu;

/** Backslashes to `/`, no doubled or leading slashes, no surrounding blanks. */
export function normalizeAssetPath(raw: string): string {
	return raw.trim().replace(SLASHES_RE, "/").replace(LEADING_RE, "");
}

/**
 * The game-folder path for an asset name as configs and plugins write it:
 * sounds are relative to `sound/`, materials to `materials/`, particles to
 * `particles/`. Returns null for anything that is not a client asset.
 */
export function qualifyAssetPath(raw: string): string | null {
	const path = normalizeAssetPath(raw.trim().replace(SOUND_CHARS_RE, ""));
	if (!(path && ASSET_EXT_RE.test(path)) || URL_RE.test(path)) {
		return null;
	}
	if (path.includes("..") || path.includes(":")) {
		return null;
	}
	if (TOP_DIR_RE.test(path)) {
		return path;
	}
	if (SOUND_EXT_RE.test(path)) {
		return `sound/${path}`;
	}
	if (MATERIAL_EXT_RE.test(path)) {
		return `materials/${path}`;
	}
	if (path.toLowerCase().endsWith(".pcf")) {
		return `particles/${path}`;
	}
	return MODEL_EXT_RE.test(path) ? `models/${path}` : null;
}

/**
 * Asset paths named in a SourceMod config, download list or plugin source:
 * every quoted string or bare list line that ends in an asset extension, plus
 * FF2 Rewrite `"path" "mdl"` / `"path" "mat"` download entries. printf
 * placeholders become `*` (a glob the resolver expands against the tree).
 */
export function extractAssetRefs(text: string): string[] {
	const refs = new Set<string>();
	const add = (raw: string) => {
		const path = qualifyAssetPath(raw.replace(FORMAT_RE, "*"));
		if (path) {
			refs.add(path);
		}
	};
	for (const match of text.matchAll(QUOTED_RE)) {
		add(match[1] ?? "");
	}
	for (const match of text.matchAll(FF2_DOWNLOAD_RE)) {
		const base = normalizeAssetPath(match[1] ?? "");
		if (match[2]?.toLowerCase() === "mdl") {
			add(`${base}.mdl`);
		} else {
			add(`${base}.vmt`);
			add(`${base}.vtf`);
		}
	}
	for (const line of text.split(NEWLINE_RE)) {
		const bare = line.replace(LINE_COMMENT_RE, "").trim();
		if (bare && !bare.includes('"')) {
			add(bare);
		}
	}
	return [...refs].sort();
}

const VPK_SIGNATURE = 0x55_aa_12_34;
const VPK_ENTRY_BYTES = 18;

function readCString(view: DataView, start: number): [string, number] {
	let end = start;
	while (end < view.byteLength && view.getUint8(end) !== 0) {
		end++;
	}
	if (end >= view.byteLength) {
		throw new Error("truncated string");
	}
	const bytes = new Uint8Array(view.buffer, view.byteOffset + start, end - start);
	return [new TextDecoder("latin1").decode(bytes), end + 1];
}

/** Every file path in a VPK `_dir.vpk` (version 1 or 2) directory tree. */
export function parseVpkDirectory(data: Uint8Array): string[] {
	const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
	if (view.byteLength < 12 || view.getUint32(0, true) !== VPK_SIGNATURE) {
		throw new Error("not a VPK directory file");
	}
	const version = view.getUint32(4, true);
	if (version !== 1 && version !== 2) {
		throw new Error(`unsupported VPK version ${version}`);
	}
	let at = version === 1 ? 12 : 28;
	const paths: string[] = [];
	for (;;) {
		const [ext, afterExt] = readCString(view, at);
		at = afterExt;
		if (ext === "") {
			return paths;
		}
		for (;;) {
			const [dir, afterDir] = readCString(view, at);
			at = afterDir;
			if (dir === "") {
				break;
			}
			for (;;) {
				const [name, afterName] = readCString(view, at);
				at = afterName;
				if (name === "") {
					break;
				}
				const preload = view.getUint16(at + 4, true);
				at += VPK_ENTRY_BYTES + preload;
				const folder = dir === " " ? "" : `${dir}/`;
				paths.push(`${folder}${name}${ext === " " ? "" : `.${ext}`}`);
			}
		}
	}
}

const MDL_ID = 0x54_53_44_49; // "IDST"
const MDL_TEXTURE_BYTES = 64;

/**
 * What a model needs besides its own files: the `.vmt` candidates for each
 * texture (every `$cdmaterials` folder, in order; the engine uses the first
 * that exists) and the animation models it includes.
 */
export function parseMdlReferences(data: Uint8Array): {
	includes: string[];
	textures: string[][];
} {
	const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
	if (view.byteLength < 344 || view.getUint32(0, true) !== MDL_ID) {
		throw new Error("not a studio model");
	}
	const int = (offset: number) => view.getInt32(offset, true);
	const str = (offset: number) => {
		if (offset <= 0 || offset >= view.byteLength) {
			throw new Error("bad string offset");
		}
		return readCString(view, offset)[0];
	};
	const dirs: string[] = [];
	for (let i = 0; i < int(212); i++) {
		dirs.push(normalizeAssetPath(str(int(int(216) + i * 4))));
	}
	const textures: string[][] = [];
	for (let i = 0; i < int(204); i++) {
		const base = int(208) + i * MDL_TEXTURE_BYTES;
		const name = normalizeAssetPath(str(base + int(base)));
		textures.push(
			dirs.map((dir) =>
				normalizeAssetPath(`materials/${dir}/${name}.vmt`.replace("//", "/"))
			)
		);
	}
	const includes: string[] = [];
	for (let i = 0; i < int(336); i++) {
		const base = int(340) + i * 8;
		includes.push(normalizeAssetPath(str(base + int(base + 4))));
	}
	return { includes, textures };
}

/** Material parameters whose value is a texture under `materials/`. */
const TEXTURE_KEYS = new Set([
	"$ambientoccltexture",
	"$basetexture",
	"$basetexture2",
	"$blendmodulatetexture",
	"$bumpmap",
	"$bumpmap2",
	"$corneatexture",
	"$detail",
	"$detail1",
	"$detail2",
	"$dudvmap",
	"$emissiveblendbasetexture",
	"$emissiveblendflowtexture",
	"$emissiveblendtexture",
	"$envmapmask",
	"$envmapmask2",
	"$flowmap",
	"$hdrbasetexture",
	"$hdrcompressedtexture",
	"$iris",
	"$lightwarptexture",
	"$normalmap",
	"$normalmap2",
	"$phongexponenttexture",
	"$phongwarptexture",
	"$selfillummask",
	"$sheenmap",
	"$sheenmapmask",
	"$texture2",
	"$tintmasktexture",
]);
const VMT_PARAM_RE =
	/^\s*"?([$%]?[\w]+)"?\s+"?([^"\r\n]*?)"?\s*(?:\/\/.*)?$/gmu;
const VTF_EXT_RE = /\.vtf$/iu;
const RENDER_TARGET_RE = /^_rt_/iu;

/**
 * Files a material needs: the `.vtf` textures its parameters name and, for
 * patch materials, the `.vmt` it includes.
 */
export function parseVmtReferences(text: string): string[] {
	const refs = new Set<string>();
	for (const match of text.matchAll(VMT_PARAM_RE)) {
		const key = (match[1] ?? "").toLowerCase();
		const value = normalizeAssetPath(match[2] ?? "");
		if (!value || value.includes(":")) {
			continue;
		}
		if (key === "include") {
			const path = qualifyAssetPath(value);
			if (path) {
				refs.add(path);
			}
		} else if (TEXTURE_KEYS.has(key) && !RENDER_TARGET_RE.test(value)) {
			const file = VTF_EXT_RE.test(value) ? value : `${value}.vtf`;
			refs.add(`materials/${file.replace(/^materials\//iu, "")}`);
		}
	}
	return [...refs].sort();
}
