import { z } from "zod";

import { type Failure, failure } from "./downloads-fetch";
import {
	buildKindOf,
	type InstallerKind,
	isLauncherArch,
	isLauncherOs,
	type LauncherBuild,
} from "./platforms";

/**
 * The Titan Desktop release feed: the Tauri updater's static `latest.json`,
 * published next to the installers on the downloads origin
 * (`<DOWNLOADS_PUBLIC_URL>/launcher/latest.json`). The website reads the same
 * file the launcher's updater reads, so the promo shows exactly the release
 * the updater would install. This module is the feed's shape and the rules
 * for which files the promo may link to; `load.ts` fetches it. Server side
 * only: the origin comes from the environment, never from a request.
 */
export const LAUNCHER_FEED_PATH = "/launcher/latest.json";
/**
 * Release files live under `/launcher/releases/<version>/` (write once on the
 * bucket); a file of the feed's release anywhere else is not offered.
 */
export const LAUNCHER_RELEASES_PATH = "/launcher/releases/";
/**
 * The most installer files one feed may offer. The real set is at most 28:
 * per architecture (x86_64, aarch64, i686, armv7) Windows has .exe, .msi and
 * the portable .zip, Linux .AppImage, .deb and .rpm, macOS .dmg, so 7 x 4.
 * A feed over this is invalid as a whole: each build without a sha256 costs
 * one parallel `.sha256` fetch, and no release of ours names more files.
 */
export const LAUNCHER_FEED_MAX_BUILDS = 32;

const SEMVER =
	/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
/** Tauri v2 updater keys: `<os>-<arch>` or `<os>-<arch>-<bundle>`. */
const PLATFORM_KEY = /^([a-z]+)-([a-z0-9_]+)(?:-([a-z]+))?$/;
const LEADING_V = /^v/;
/** The version folder of a release file's path. */
const VERSION_FOLDER = /^\/launcher\/releases\/(\d+\.\d+\.\d+)\//;
const SHA256_HEX = /^[0-9a-f]{64}$/i;
/**
 * Encoded dots, slashes, backslashes and percent signs: a file name never
 * needs them, and a host that decodes them could leave the release folder.
 * (The URL parser already turns a literal backslash into a slash.)
 */
const ENCODED_PATH_TRICK = /%(?:2e|2f|5c|25)/i;

/**
 * Unknown keys are dropped (z.object, not strict): the Tauri updater may add
 * fields, and the website must keep reading the file the updater reads.
 * `sha256` is optional (Tauri's own format has no such field) and checked in
 * toBuilds: absent means the `.sha256` file beside the installer is read, a
 * present but malformed value drops that platform.
 */
const platformEntrySchema = z.object({
	sha256: z.unknown().optional(),
	signature: z.string().min(1),
	size: z.number().int().positive().optional(),
	url: z.url({ protocol: /^https?$/ }),
});

/** The shape of `latest.json` as the publish step writes it (Tauri v2). */
export const launcherFeedSchema = z.object({
	notes: z.string(),
	platforms: z.record(z.string(), platformEntrySchema),
	pub_date: z.iso.datetime({ offset: true }),
	version: z.string().regex(SEMVER),
});

export type LauncherFeed = z.infer<typeof launcherFeedSchema>;

/**
 * A build as the feed states it. `sha256` null: the feed has none, so it
 * must come from the sidecar file before the build may be shown.
 */
export type FeedBuild = Omit<LauncherBuild, "sha256"> & {
	sha256: string | null;
};

export interface FeedRelease {
	builds: FeedBuild[];
	/** ISO 8601, as published. */
	pubDate: string;
	/** Without a leading "v": the release folder's name. */
	version: string;
}

export type ParsedFeed =
	| { ok: true; release: FeedRelease }
	/**
	 * invalid: not the updater shape, or more than LAUNCHER_FEED_MAX_BUILDS
	 * files. empty: no installer may be offered.
	 */
	| Failure<"invalid" | "empty">;

/** `https://downloads.titan.tf/` → `https://downloads.titan.tf`; null if not a URL. */
export function feedOrigin(base: string): string | null {
	try {
		return new URL(base).origin;
	} catch {
		return null;
	}
}

/**
 * A copy of `url` without its query and fragment: a file link the promo
 * shows or a sidecar it reads never carries what the feed appended.
 */
export function withoutQuery(url: URL): URL {
	const bare = new URL(url);
	bare.search = "";
	bare.hash = "";
	return bare;
}

/** Where the feed under a downloads origin lives (for requests and logs). */
export const launcherFeedUrl = (origin: string) =>
	`${origin}${LAUNCHER_FEED_PATH}`;

/** The SHA-256 in lowercase, or null when it is not 64 hex characters. */
export function normaliseSha256(value: unknown): string | null {
	return typeof value === "string" && SHA256_HEX.test(value)
		? value.toLowerCase()
		: null;
}

/**
 * True when `url` is a file of this release on the downloads origin: same
 * scheme, host and port, no credentials, and a normalised path (the URL
 * parser has already resolved `..` and `%2e%2e`) under
 * `/launcher/releases/<version>/` with nothing encoded that a host could
 * decode into a way out. The sidecar reader runs the same check on every
 * `.sha256` URL before it fetches.
 */
export function isReleaseFile(
	url: URL,
	origin: string,
	version: string
): boolean {
	const folder = `${LAUNCHER_RELEASES_PATH}${version}/`;
	return (
		url.origin === origin &&
		!url.username &&
		!url.password &&
		url.pathname.startsWith(folder) &&
		url.pathname.length > folder.length &&
		!ENCODED_PATH_TRICK.test(url.pathname)
	);
}

/**
 * The release a build's file belongs to: the feed's own, or for a Mac disk
 * image any other. A release GitHub had no Mac machine for keeps the last Mac
 * file (scripts/release/mac-feed.ts). Null: the file may not be offered.
 */
function releaseOf(
	url: URL,
	origin: string,
	version: string,
	kind: InstallerKind
): string | null {
	if (isReleaseFile(url, origin, version)) {
		return version;
	}
	const other =
		kind === "dmg" ? VERSION_FOLDER.exec(url.pathname)?.[1] : undefined;
	return other && isReleaseFile(url, origin, other) ? other : null;
}

/**
 * The build one platform entry offers (its URL without query or fragment),
 * or null when it is dropped.
 */
function toBuild(
	key: string,
	entry: LauncherFeed["platforms"][string],
	origin: string,
	version: string
): FeedBuild | null {
	const match = PLATFORM_KEY.exec(key);
	const os = match?.[1] ?? "";
	const arch = match?.[2] ?? "";
	const url = withoutQuery(new URL(entry.url));
	const kind = buildKindOf(os, match?.[3], url.pathname);
	const sha256 =
		entry.sha256 === undefined ? null : normaliseSha256(entry.sha256);
	const release = kind && releaseOf(url, origin, version, kind);
	if (
		!(isLauncherOs(os) && isLauncherArch(arch) && kind && release) ||
		(entry.sha256 !== undefined && sha256 === null)
	) {
		return null;
	}
	return {
		arch,
		kind,
		os,
		sha256,
		size: entry.size ?? null,
		url: url.href,
		...(release === version ? {} : { version: release }),
	};
}

/**
 * One build per installer file. A platform is dropped when its key is not a
 * Tauri target, its file is not in this release's folder on the downloads
 * origin (a Mac disk image may be an older release's), its `sha256` is
 * present but not 64 hex characters, or the file is an updater archive
 * (`.zip`, `.tar.gz`) rather than an installer (a `.zip` is offered only
 * under a `windows-<arch>-portable` key). Two keys
 * naming the same file (`windows-x86_64` and `windows-x86_64-nsis`) are one
 * build: a sha256 either states is kept, and two different ones drop the
 * file (the feed contradicts itself).
 */
function toBuilds(
	feed: LauncherFeed,
	origin: string,
	version: string
): FeedBuild[] {
	const builds = new Map<string, FeedBuild>();
	const contradicted = new Set<string>();
	for (const [key, entry] of Object.entries(feed.platforms)) {
		const build = toBuild(key, entry, origin, version);
		if (!build || contradicted.has(build.url)) {
			continue;
		}
		const seen = builds.get(build.url);
		if (!seen) {
			builds.set(build.url, build);
		} else if (seen.sha256 && build.sha256 && seen.sha256 !== build.sha256) {
			builds.delete(build.url);
			contradicted.add(build.url);
		} else {
			seen.sha256 ??= build.sha256;
		}
	}
	return [...builds.values()];
}

/** Checks a parsed `latest.json` and keeps what the promo may link to. */
export function parseLauncherFeed(data: unknown, origin: string): ParsedFeed {
	const parsed = launcherFeedSchema.safeParse(data);
	if (!parsed.success) {
		const [issue] = parsed.error.issues;
		return failure(
			"invalid",
			issue
				? `${issue.path.map(String).join(".") || "feed"}: ${issue.message}`
				: "shape"
		);
	}
	const version = parsed.data.version.replace(LEADING_V, "");
	const builds = toBuilds(parsed.data, origin, version);
	if (builds.length > LAUNCHER_FEED_MAX_BUILDS) {
		return failure(
			"invalid",
			`${builds.length} builds, over ${LAUNCHER_FEED_MAX_BUILDS}`
		);
	}
	if (builds.length === 0) {
		return failure("empty", "no installer in the release folder");
	}
	return {
		ok: true,
		release: { builds, pubDate: parsed.data.pub_date, version },
	};
}
