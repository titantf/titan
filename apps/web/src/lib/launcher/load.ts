import type { DownloadsFetch, Failure, FetchFailure } from "./downloads-fetch";
import {
	failure,
	fetchDownload,
	LAUNCHER_FEED_REVALIDATE_SECONDS,
	LAUNCHER_FETCH_TIMEOUT_MS,
	logDetail,
	logUrl,
	readCapped,
} from "./downloads-fetch";
import type { FeedBuild } from "./feed";
import { feedOrigin, launcherFeedUrl, parseLauncherFeed } from "./feed";
import { memoizeFor, onceReporter } from "./once";
import type { LauncherBuild, LauncherRelease } from "./platforms";
import type { SidecarFailure } from "./sidecar";
import { readSidecarSha256 } from "./sidecar";

/** A Tauri `latest.json` is a few KiB; anything this big is not one. */
export const LAUNCHER_FEED_MAX_BYTES = 256 * 1024;

export type FeedFailure =
	| FetchFailure
	/** Bigger than LAUNCHER_FEED_MAX_BYTES. */
	| "oversize"
	/** Not UTF-8 JSON, or not the updater shape. */
	| "invalid"
	/** Valid, but no installer with a SHA-256 is left to offer. */
	| "empty"
	/** The loader itself threw (a bug): no promo until the next load. */
	| "error";

/** Why the promo, or one of its files, is not shown. Logged once per kind. */
export type LauncherProblem = { detail: string; url: string } & (
	| { reason: FeedFailure; source: "feed" }
	| { reason: SidecarFailure; source: "sidecar" }
);

export interface LauncherLoad {
	problems: LauncherProblem[];
	/** Null: no promo. */
	release: LauncherRelease | null;
}

/** A problem as it is logged: every detail cut to LOG_DETAIL_MAX_CHARS. */
const loggable = (item: LauncherProblem): LauncherProblem => ({
	...item,
	detail: logDetail(item.detail),
});

const noRelease = (
	reason: FeedFailure,
	detail: string,
	url: string,
	problems: LauncherProblem[] = []
): LauncherLoad => ({
	problems: [loggable({ detail, reason, source: "feed", url }), ...problems],
	release: null,
});

/** The feed's JSON, or why there is none. */
async function readFeed(
	feedUrl: URL,
	fetcher: DownloadsFetch,
	signal: AbortSignal
): Promise<{ ok: true; data: unknown } | Failure<FeedFailure>> {
	const fetched = await fetchDownload(fetcher, feedUrl, {
		accept: "application/json",
		signal,
	});
	if (!fetched.ok) {
		return fetched;
	}
	const body = await readCapped(fetched.response, LAUNCHER_FEED_MAX_BYTES);
	if (!body.ok) {
		// Bytes that are not UTF-8 are not a feed.
		return body.reason === "format"
			? failure("invalid", body.detail)
			: failure(body.reason, body.detail);
	}
	try {
		return { data: JSON.parse(body.text), ok: true };
	} catch {
		return failure("invalid", "not JSON");
	}
}

/**
 * Fetches and checks the feed under `base` (the downloads origin from the
 * environment), then reads the `.sha256` file of every build the feed lists
 * without a hash, all in parallel. The feed and its sidecars share one
 * deadline of `timeoutMs`. A build whose sidecar fails is dropped alone.
 * Never throws: every failure is a problem the caller logs, and anything
 * that throws on the way is "no release" (reason `error`, the error's name
 * as the detail, never its message), so the memo never keeps a rejection.
 */
export async function loadLauncherRelease(
	base: string,
	fetcher: DownloadsFetch = fetch,
	timeoutMs = LAUNCHER_FETCH_TIMEOUT_MS
): Promise<LauncherLoad> {
	const origin = feedOrigin(base);
	if (!origin) {
		return noRelease(
			"invalid",
			"DOWNLOADS_PUBLIC_URL is not a URL",
			"DOWNLOADS_PUBLIC_URL"
		);
	}
	const feedUrl = launcherFeedUrl(origin);
	try {
		return await loadFrom(origin, feedUrl, fetcher, timeoutMs);
	} catch (error) {
		return noRelease(
			"error",
			error instanceof Error ? error.name : typeof error,
			feedUrl
		);
	}
}

/** loadLauncherRelease once the origin is known; may throw on a bug. */
async function loadFrom(
	origin: string,
	feedUrl: string,
	fetcher: DownloadsFetch,
	timeoutMs: number
): Promise<LauncherLoad> {
	const signal = AbortSignal.timeout(timeoutMs);
	const feed = await readFeed(new URL(feedUrl), fetcher, signal);
	if (!feed.ok) {
		return noRelease(feed.reason, feed.detail, feedUrl);
	}
	const parsed = parseLauncherFeed(feed.data, origin);
	if (!parsed.ok) {
		return noRelease(parsed.reason, parsed.detail, feedUrl);
	}
	const { pubDate, version } = parsed.release;
	const problems: LauncherProblem[] = [];
	const withHash = async (build: FeedBuild): Promise<LauncherBuild | null> => {
		if (build.sha256) {
			return { ...build, sha256: build.sha256 };
		}
		const sidecar = await readSidecarSha256(
			build.url,
			{ origin, version },
			fetcher,
			signal
		);
		if (sidecar.ok) {
			return { ...build, sha256: sidecar.sha256 };
		}
		problems.push(
			loggable({
				detail: sidecar.detail,
				reason: sidecar.reason,
				source: "sidecar",
				url: logUrl(sidecar.url),
			})
		);
		return null;
	};
	const builds = (
		await Promise.all(parsed.release.builds.map(withHash))
	).filter((build): build is LauncherBuild => build !== null);
	if (builds.length === 0) {
		return noRelease("empty", "no installer with a SHA-256", feedUrl, problems);
	}
	return { problems, release: { builds, pubDate, version } };
}

/** The kind a problem is logged once per process for (`sidecar.missing`). */
export const problemKind = ({ reason, source }: LauncherProblem) =>
	`${source}.${reason}`;

/**
 * The release reader the pages use: one load of the feed and its sidecars
 * per process every LAUNCHER_FEED_REVALIDATE_SECONDS, whatever they
 * answered (so a render never fetches more than once per window), and one
 * `warn` per process per problem kind. `fetcher` left out means the global
 * fetch at call time (Next's; every read is `no-store`, so this memo is the
 * only cache).
 */
export function launcherReleaseReader({
	base,
	fetcher,
	now = Date.now,
	warn,
}: {
	base: string;
	fetcher?: DownloadsFetch;
	now?: () => number;
	warn: (problem: LauncherProblem) => void;
}): () => Promise<LauncherRelease | null> {
	const report = onceReporter(problemKind, warn);
	const load = memoizeFor(
		() => loadLauncherRelease(base, fetcher),
		LAUNCHER_FEED_REVALIDATE_SECONDS * 1000,
		now
	);
	return async () => {
		const { problems, release } = await load();
		for (const problem of problems) {
			report(problem);
		}
		return release;
	};
}
