// The published build (Admin → Servers → Builds, and the `version` the game
// servers compare their own build with) follows the plugins-stable release on
// GitHub (titantf/titan#952). plugin-release.yml moves plugins-stable to each
// build it promotes and every server's plugin pull installs that release, so
// its manifest.json names the build the servers run: its version (numbered by
// game/scripts/release_version.py, #1414) and its commit.
// A rollback (promote of an older release) is followed too. The repository is
// public: no token. A failed read changes nothing; the next run tries again.
// The job runs every 5 minutes and once when the API starts, so each plugin
// release and each backend deploy writes the build. Servers install a release
// sooner than that: a server that reports a newer build than the stored one
// makes the API read the release at once (followReportedBuild, #1072), so it
// is never told that it runs ahead of the network. Nothing else can set the
// version numbers (the admin panel and the CI hook only mark it required).
import { log } from "evlog";

import { getGameVersion, setGameVersion } from "./game";

export const STABLE_MANIFEST_URL =
	"https://github.com/titantf/titan/releases/download/plugins-stable/manifest.json";
const FETCH_TIMEOUT_MS = 15_000;
const VERSION_RE = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;
const COMMIT_RE = /^[0-9a-f]{40}$/;
const TAG_RE = /^plugins-v[0-9.]{1,40}$/;

export interface StableBuild {
	build: number;
	commit: string;
	major: number;
	minor: number;
	revision: number;
	tag: string;
	version: string;
}

/** The build a plugins-stable manifest.json names, or null when it is not one. */
export function parseStableManifest(body: unknown): StableBuild | null {
	if (!body || typeof body !== "object") {
		return null;
	}
	const { commit, repo, tag, version } = body as Record<string, unknown>;
	if (
		repo !== "titantf/titan" ||
		typeof version !== "string" ||
		typeof commit !== "string" ||
		typeof tag !== "string"
	) {
		return null;
	}
	const parts = VERSION_RE.exec(version);
	const sha = commit.toLowerCase();
	if (!(parts && COMMIT_RE.test(sha) && TAG_RE.test(tag))) {
		return null;
	}
	const [major, minor, revision, build] = parts.slice(1).map(Number);
	return {
		build: build ?? 0,
		commit: sha,
		major: major ?? 0,
		minor: minor ?? 0,
		revision: revision ?? 0,
		tag,
		version,
	};
}

export type StableSyncResult =
	| { changed: false; reason?: string; version?: string }
	| { changed: true; from: string; to: string };

/** Sets the published build to the plugins-stable one when they differ. */
export async function syncPublishedBuild(
	options: { fetch?: typeof fetch; signal?: AbortSignal } = {}
): Promise<StableSyncResult> {
	const doFetch = options.fetch ?? fetch;
	const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
	let body: unknown;
	try {
		const res = await doFetch(STABLE_MANIFEST_URL, {
			headers: { accept: "application/octet-stream, application/json" },
			redirect: "follow",
			signal: options.signal
				? AbortSignal.any([options.signal, timeout])
				: timeout,
		});
		if (!res.ok) {
			return { changed: false, reason: `manifest answered ${res.status}` };
		}
		body = JSON.parse(await res.text());
	} catch (error) {
		return {
			changed: false,
			reason: `manifest not read: ${error instanceof Error ? error.message : String(error)}`,
		};
	}
	const stable = parseStableManifest(body);
	if (!stable) {
		throw new Error("plugins-stable manifest.json names no build");
	}
	const current = await getGameVersion();
	const next = publishedBuildUpdate(current, stable);
	if (!next) {
		return { changed: false, version: current.version };
	}
	await setGameVersion(next);
	return { changed: true, from: current.version, to: stable.version };
}

/** Whether `reported` is a later release build than `stored` (dev builds never are). */
export function isNewerBuild(reported: string, stored: string): boolean {
	const a = VERSION_RE.exec(reported)?.slice(1).map(Number);
	const b = VERSION_RE.exec(stored)?.slice(1).map(Number);
	if (!(a && b)) {
		return false;
	}
	for (const [i, part] of a.entries()) {
		const other = b[i] ?? 0;
		if (part !== other) {
			return part > other;
		}
	}
	return false;
}

/** How long the stored build is remembered, and the least time between two reads of GitHub. */
const FOLLOW_MS = 15_000;

/**
 * Reads the release when a server reports a newer build than the stored one.
 * The report is only the reason to look: what gets stored always comes from
 * the plugins-stable manifest. Waits for a first release to be stored (the
 * job at the API start), and after a rollback it reads GitHub at most every
 * 15 s until the servers changed map.
 */
export function createBuildFollower(
	options: { fetch?: typeof fetch; now?: () => number } = {}
) {
	const now = options.now ?? Date.now;
	let stored: { at: number; version: string } | null = null;
	let nextReadAt = 0;
	return async (reported: string): Promise<StableSyncResult | null> => {
		const at = now();
		if (!stored || at - stored.at >= FOLLOW_MS) {
			const current = await getGameVersion();
			stored = { at, version: current.buildName ? current.version : "" };
		}
		if (at < nextReadAt || !isNewerBuild(reported, stored.version)) {
			return null;
		}
		nextReadAt = at + FOLLOW_MS;
		const result = await syncPublishedBuild({ fetch: options.fetch });
		stored = null;
		return result;
	};
}

const follow = createBuildFollower();

/** A game server reported its build; never delays or fails its request. */
export function followReportedBuild(reported: string): void {
	follow(reported).then(
		(result) => {
			if (result?.changed) {
				log.info({
					action: "published-build",
					from: result.from,
					message: "published build follows a server's newer release",
					to: result.to,
				});
			}
		},
		(error: unknown) => {
			log.error({
				action: "published-build",
				error: error instanceof Error ? error.message : String(error),
				message: "published build not read after a server's report",
			});
		}
	);
}

type StoredBuild = Pick<
	Awaited<ReturnType<typeof getGameVersion>>,
	"buildName" | "commit" | "required" | "version"
>;

/**
 * What the stored published build becomes for this plugins-stable build, or
 * null when it already is that build. Whatever was stored before (the legacy
 * 2.1.100.1696, a hand edit, an older release) gives way to the release
 * (titantf/titan#1044). A new build is never a required one: servers take it
 * at the next map change (an empty one at once), as for every plugin release;
 * staff can still mark the build they are on as required.
 */
export function publishedBuildUpdate(
	current: StoredBuild,
	stable: StableBuild
) {
	if (
		current.version === stable.version &&
		current.commit.toLowerCase() === stable.commit &&
		current.buildName === stable.tag
	) {
		return null;
	}
	return {
		build: stable.build,
		buildName: stable.tag,
		commit: stable.commit,
		major: stable.major,
		minor: stable.minor,
		required: current.version === stable.version ? current.required : false,
		revision: stable.revision,
	};
}

/**
 * Staff's only change to the published build: whether servers must take it at
 * once (`required`). The build itself (numbers, tag, commit) is the
 * plugins-stable one and is never typed in (titantf/titan#1044).
 */
export async function setPublishedBuildRequired(
	required: boolean,
	updatedBy?: string | null
) {
	const current = await getGameVersion();
	return setGameVersion(
		{
			build: current.build,
			buildName: current.buildName,
			commit: current.commit,
			major: current.major,
			minor: current.minor,
			required,
			revision: current.revision,
		},
		updatedBy
	);
}
