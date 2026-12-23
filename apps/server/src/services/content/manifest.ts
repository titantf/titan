// Pure manifest helpers shared by the content routes, the publish script and
// tests. No database access here.

import { createHash } from "node:crypto";
import {
	CONTENT_PACK_KEY_RE,
	CONTENT_PACK_TARGETS,
	type ContentPackTarget,
} from "@hype/db";
import { z } from "zod";
import { ENV } from "../../env.server";

/**
 * Where Titan Desktop installs a pack: `tf` (`tf/custom/titan-<key>/`) or
 * `pictures` (the player's Pictures folder, never TF2).
 */
export const CONTENT_TARGETS = CONTENT_PACK_TARGETS;
export type ContentTarget = ContentPackTarget;
export const contentTargetSchema = z.enum(CONTENT_TARGETS);
const isContentTarget = (value: unknown): value is ContentTarget =>
	(CONTENT_TARGETS as readonly unknown[]).includes(value);

/**
 * `GET /packs?targets=tf,pictures`. Without `targets` only `tf` packs are
 * listed: launchers released before targets existed would install any pack
 * into TF2, so they must never see a `pictures` pack.
 */
export const packListQuery = z.object({
	targets: z
		.string()
		.max(100)
		.optional()
		.transform((raw) =>
			raw === undefined
				? ["tf"]
				: [...new Set(raw.split(",").map((t) => t.trim()))].filter(Boolean)
		)
		.pipe(z.array(contentTargetSchema).min(1))
		.describe(
			"Install targets to list, comma-separated (tf, pictures); default tf"
		),
});

/** Hard cap on files per pack (the desktop client enforces the same). */
export const MAX_PACK_FILES = 20_000;
/** Per-file and per-pack size caps (the desktop client enforces the same). */
export const MAX_FILE_SIZE = 4 * 1024 ** 3;
export const MAX_PACK_SIZE = 64 * 1024 ** 3;
export const MAX_URL_LENGTH = 512;
/** Rough BSON budget for a pack document (MongoDB's limit is 16 MB). */
const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024;
const FILE_OVERHEAD_BYTES = 64;
const MAX_PATH_LENGTH = 240;
const SHA256_RE = /^[a-f0-9]{64}$/;
const SAFE_SEGMENT_RE = /^[\w .+()[\]-]+$/;
/** DOS device names, reserved in any folder and with any extension. */
const RESERVED_NAME_RE = /^(con|prn|aux|nul|com\d|lpt\d) *(\..*)?$/i;
/** The installer's own temp suffixes (`<file>.part`, `<state>.tmp`). */
const RESERVED_SUFFIX_RE = /\.(part|tmp)$/i;
const IPV4_RE = /^\d+\.\d+\.\d+\.\d+$/;
const BACKSLASH_RE = /\\/g;
const WEAK_ETAG_RE = /^W\//;
export const PACK_VERSION_RE = /^[\w.+-]{1,40}$/;

/**
 * A manifest path must stay inside the pack folder and be writable on every
 * OS: relative, forward slashes, no `.`/`..` or hidden (leading-dot)
 * segments, no drive letters or Windows device names (`con`, `nul.vtf`), no
 * installer temp suffixes (`.part` / `.tmp`), a conservative character set.
 * The desktop client applies the same rules (`is_safe_path`) before touching
 * disk.
 */
export function isSafeContentPath(path: string): boolean {
	if (
		path.length === 0 ||
		path.length > MAX_PATH_LENGTH ||
		path.startsWith("/") ||
		path.includes("\\") ||
		path.includes(":") ||
		RESERVED_SUFFIX_RE.test(path)
	) {
		return false;
	}
	return path
		.split("/")
		.every(
			(segment) =>
				segment.length > 0 &&
				!segment.startsWith(".") &&
				!segment.endsWith(".") &&
				!segment.endsWith(" ") &&
				!RESERVED_NAME_RE.test(segment) &&
				SAFE_SEGMENT_RE.test(segment)
		);
}

/** Hosts allowed for file URLs (`CONTENT_CDN_HOSTS`, comma-separated); empty = any. */
export function parseContentHosts(raw: string | undefined): string[] {
	return (raw ?? "")
		.split(",")
		.map((h) => h.trim().toLowerCase())
		.filter(Boolean);
}

/**
 * Download URLs every client will fetch: https, a DNS host name (no IP
 * literals / localhost, no credentials, default port), bounded length, and
 * — when `CONTENT_CDN_HOSTS` is set — one of those hosts or a subdomain.
 */
export function isAllowedContentUrl(
	raw: string,
	hosts: string[] = parseContentHosts(ENV.CONTENT_CDN_HOSTS)
): boolean {
	if (raw.length > MAX_URL_LENGTH) {
		return false;
	}
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return false;
	}
	const host = url.hostname.toLowerCase();
	if (
		url.protocol !== "https:" ||
		url.username ||
		url.password ||
		url.port ||
		host === "localhost" ||
		host.endsWith(".localhost") ||
		host.startsWith("[") ||
		IPV4_RE.test(host) ||
		!host.includes(".")
	) {
		return false;
	}
	return (
		hosts.length === 0 ||
		hosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))
	);
}

/** Normalises an OS path (`a\b`) into a manifest path (`a/b`). */
export const toManifestPath = (path: string) => path.replace(BACKSLASH_RE, "/");

export const contentFileInput = z.object({
	path: z.string().refine(isSafeContentPath, "Unsafe path"),
	sha256: z
		.string()
		.transform((s) => s.toLowerCase())
		.pipe(z.string().regex(SHA256_RE, "Invalid sha256")),
	size: z.number().int().nonnegative().max(MAX_FILE_SIZE),
	url: z
		.string()
		.max(MAX_URL_LENGTH)
		.refine(
			isAllowedContentUrl,
			"File URLs must be https on an allowed CDN host (no IP, port or credentials)"
		),
});
export type ContentFileInput = z.infer<typeof contentFileInput>;

export const packKeySchema = z
	.string()
	.regex(CONTENT_PACK_KEY_RE, "Pack keys are lowercase slugs");

export const publishPackInput = z.object({
	description: z.string().trim().max(2000).default(""),
	files: z
		.array(contentFileInput)
		.max(MAX_PACK_FILES)
		.superRefine((files, ctx) => {
			const seen = new Set<string>();
			let total = 0;
			let documentBytes = 0;
			for (const file of files) {
				// Case-insensitive: Windows / macOS file systems fold case.
				const key = file.path.toLowerCase();
				if (seen.has(key)) {
					ctx.addIssue({
						code: "custom",
						message: `Duplicate path: ${file.path}`,
					});
				}
				seen.add(key);
				total += file.size;
				documentBytes +=
					file.path.length +
					file.url.length +
					file.sha256.length +
					FILE_OVERHEAD_BYTES;
			}
			for (const path of seen) {
				const parent = conflictingParent(path, seen);
				if (parent) {
					ctx.addIssue({
						code: "custom",
						message: `${parent} is both a file and a folder`,
					});
				}
			}
			if (total > MAX_PACK_SIZE) {
				ctx.addIssue({ code: "custom", message: "Pack is too large" });
			}
			if (documentBytes > MAX_DOCUMENT_BYTES) {
				ctx.addIssue({
					code: "custom",
					message: "Manifest is too large (shorten URLs or split the pack)",
				});
			}
		}),
	key: packKeySchema,
	name: z.string().trim().min(1).max(80),
	published: z.boolean().default(true),
	sort: z.number().int().default(0),
	target: contentTargetSchema.default("tf"),
	/** Optional explicit version; defaults to `YYYY.MM.DD-<treeHash[0:8]>`. */
	version: z.string().trim().regex(PACK_VERSION_RE).optional(),
});
export type PublishPackInput = z.input<typeof publishPackInput>;
export type PublishPack = z.output<typeof publishPackInput>;

/** A proper parent folder of `path` that is itself a file in `paths`. */
function conflictingParent(
	path: string,
	paths: ReadonlySet<string>
): string | null {
	let index = path.lastIndexOf("/");
	while (index > 0) {
		const parent = path.slice(0, index);
		if (paths.has(parent)) {
			return parent;
		}
		index = parent.lastIndexOf("/");
	}
	return null;
}

/** Files sorted by path (stable manifest order → stable hashes). */
export const sortFiles = <T extends { path: string }>(files: readonly T[]) =>
	[...files].sort((a, b) => (a.path < b.path ? -1 : Number(a.path > b.path)));

/** sha256 over the sorted `path\0sha256\0size\n` list. Independent of URLs. */
export function computeTreeHash(
	files: readonly Pick<ContentFileInput, "path" | "sha256" | "size">[]
): string {
	const hash = createHash("sha256");
	for (const file of sortFiles(files)) {
		hash.update(`${file.path}\0${file.sha256}\0${file.size}\n`);
	}
	return hash.digest("hex");
}

export function defaultVersion(treeHash: string, at = new Date()): string {
	const y = at.getUTCFullYear();
	const m = String(at.getUTCMonth() + 1).padStart(2, "0");
	const d = String(at.getUTCDate()).padStart(2, "0");
	return `${y}.${m}.${d}-${treeHash.slice(0, 8)}`;
}

export const totalSize = (files: readonly { size: number }[]) =>
	files.reduce((sum, file) => sum + file.size, 0);

/**
 * Joins a CDN base URL with a manifest path, encoding each segment. With a
 * sha256 the URL gets `?v=<hash prefix>`: a changed file gets a new URL, so
 * caches in front of a FastDL host can't serve stale bytes for it (static
 * file servers ignore the query).
 */
export function contentUrl(
	baseUrl: string,
	path: string,
	sha256?: string
): string {
	const base = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
	const url = `${base}/${path.split("/").map(encodeURIComponent).join("/")}`;
	return sha256 ? `${url}?v=${sha256.slice(0, 16)}` : url;
}

/** Shape of `GET /api/content/packs` items. */
export interface ContentPackSummary {
	description: string;
	fileCount: number;
	key: string;
	name: string;
	publishedAt: string;
	/** Install location; old launchers never see non-`tf` packs. */
	target: ContentTarget;
	totalSize: number;
	treeHash: string;
	version: string;
}

/** Shape of `GET /api/content/packs/:key/manifest`. */
export interface ContentPackManifest extends ContentPackSummary {
	files: ContentFileInput[];
}

interface PackLike {
	description?: string | null;
	fileCount?: number | null;
	files?: readonly ContentFileInput[] | null;
	key: string;
	manifestHash?: string | null;
	name: string;
	publishedAt?: Date | null;
	/** Missing on documents written before targets existed (= `tf`). */
	target?: string | null;
	totalSize?: number | null;
	treeHash: string;
	version: string;
}

export function toSummary(pack: PackLike): ContentPackSummary {
	return {
		description: pack.description ?? "",
		fileCount: pack.fileCount ?? pack.files?.length ?? 0,
		key: pack.key,
		name: pack.name,
		publishedAt: (pack.publishedAt ?? new Date(0)).toISOString(),
		target: isContentTarget(pack.target) ? pack.target : "tf",
		totalSize: pack.totalSize ?? 0,
		treeHash: pack.treeHash,
		version: pack.version,
	};
}

export function toManifest(pack: PackLike): ContentPackManifest {
	return {
		...toSummary(pack),
		files: sortFiles(pack.files ?? []).map(({ path, sha256, size, url }) => ({
			path,
			sha256,
			size,
			url,
		})),
	};
}

/** sha256 of the exact manifest JSON served (stored at publish time). */
export const computeManifestHash = (manifest: ContentPackManifest) =>
	createHash("sha256").update(JSON.stringify(manifest)).digest("hex");

/**
 * Strong ETag for a manifest: the hash of the exact representation, so any
 * change (URLs, name, description) changes it. Packs published before
 * `manifestHash` existed fall back to tree hash + version + update time.
 */
export const manifestEtag = (pack: {
	manifestHash?: string | null;
	treeHash: string;
	updatedAt?: Date | null;
	version: string;
}) =>
	pack.manifestHash
		? `"m-${pack.manifestHash.slice(0, 32)}"`
		: `"${pack.treeHash.slice(0, 32)}-${pack.version}-${pack.updatedAt?.getTime() ?? 0}"`;

/** True when an `If-None-Match` header matches the ETag (handles lists / W/). */
export function etagMatches(header: string | undefined, etag: string): boolean {
	if (!header) {
		return false;
	}
	if (header.trim() === "*") {
		return true;
	}
	return header
		.split(",")
		.map((tag) => tag.trim().replace(WEAK_ETAG_RE, ""))
		.includes(etag);
}
