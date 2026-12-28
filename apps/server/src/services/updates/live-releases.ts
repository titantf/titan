// When a GitHub release was live for players (#4588). A release is published
// minutes after a push, but the site and the game servers get it later, and
// sometimes days later. The updates name a change on the day it went live:
//
// - a launcher release when it is out: the launcher updates itself;
// - a plugin release has every change of the repository. It is live when the
//   site runs its commit or a newer one, and most game servers run its build
//   or a newer one.
//
// The first run that finds a release live keeps that moment for good.
import { UpdateReleaseModel } from "@hype/db";

import { ENV } from "../../env.server";
import { type GithubFetch, headersFor } from "../github/contributors";
import {
	compareBuilds,
	isCommitBuild,
	listServerBuilds,
} from "../servers/builds";
import { siteVersion } from "../site-version";

const COMPARE_URL = "https://api.github.com/repos/titantf/titan/compare";
const FETCH_TIMEOUT_MS = 20_000;
const SHA_RE = /^[0-9a-f]{40}$/;
const PLUGIN_TAG_RE = /^plugins-v(\d.*)$/;
const LAUNCHER_TAG_RE = /^desktop-v\d/;
/**
 * The site's build when this rule came: what was released before it was live
 * already and keeps the day it came out.
 */
const RULE_SINCE = new Date("2026-12-28T06:15:03Z");

export interface Published {
	at: Date;
	/** The commit it was built from. */
	commit: string;
	tag: string;
}

/** What players have now. */
export interface LiveNow {
	/** The build most of the online game servers run, or a newer one; null = unknown. */
	servers: string | null;
	/** Whether the site has this commit. Throws when that cannot be read. */
	siteHas: (commit: string) => Promise<boolean>;
}

/** The newest build that more than half of these servers have. */
export function commonBuild(builds: readonly string[]): string | null {
	const newestFirst = builds.toSorted((a, b) => compareBuilds(b, a));
	return newestFirst[Math.floor(builds.length / 2)] ?? null;
}

export async function liveNow(options: {
	fetch?: GithubFetch;
	signal?: AbortSignal;
}): Promise<LiveNow> {
	const [{ commit: site }, { servers }] = await Promise.all([
		siteVersion(),
		listServerBuilds(),
	]);
	const doFetch = options.fetch ?? fetch;
	return {
		servers: commonBuild(
			servers.flatMap(({ dev, enabled, online, pluginVersion }) =>
				enabled &&
				online &&
				!dev &&
				pluginVersion &&
				!isCommitBuild(pluginVersion)
					? [pluginVersion]
					: []
			)
		),
		siteHas: async (commit) => {
			if (!(site && SHA_RE.test(commit))) {
				return false;
			}
			const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
			const res = await doFetch(
				`${COMPARE_URL}/${commit}...${site}?per_page=1&page=2`,
				{
					headers: headersFor(ENV.GITHUB_SYNC_TOKEN),
					signal: options.signal
						? AbortSignal.any([options.signal, timeout])
						: timeout,
				}
			);
			if (!res.ok) {
				throw new Error(`GitHub answered ${res.status}`);
			}
			const { status } = (await res.json()) as { status?: string };
			return status === "ahead" || status === "identical";
		},
	};
}

/**
 * How many of these releases, oldest first, the site has. The commits of main
 * are one line, so a few questions are enough for a long list.
 */
async function countOnSite(
	releases: readonly Published[],
	siteHas: LiveNow["siteHas"]
): Promise<number> {
	let low = 0;
	let high = releases.length;
	while (low < high) {
		const middle = Math.floor((low + high) / 2);
		// biome-ignore lint/performance/noAwaitInLoops: each answer decides the next question
		if (await siteHas(releases[middle]?.commit ?? "")) {
			low = middle + 1;
		} else {
			high = middle;
		}
	}
	return low;
}

/** The releases of `waiting` (oldest first) that players have now. */
async function nowLive(
	waiting: readonly Published[],
	live: LiveNow
): Promise<Published[]> {
	const { servers } = live;
	const onServers = servers
		? waiting.filter(({ tag }) => {
				const build = PLUGIN_TAG_RE.exec(tag)?.[1];
				return build && compareBuilds(build, servers) <= 0;
			})
		: [];
	return onServers.slice(0, await countOnSite(onServers, live.siteHas));
}

/** From when the releases have to be read, so that none is missed. */
export async function readFrom(since: Date): Promise<Date> {
	const oldest = await UpdateReleaseModel.findOne({
		$or: [{ liveAt: null }, { liveAt: { $gte: since } }],
	})
		.sort({ publishedAt: 1 })
		.select("publishedAt")
		.lean();
	return oldest && oldest.publishedAt < since ? oldest.publishedAt : since;
}

/**
 * The releases players have, newest first, with `at` = when they got them.
 * Other releases (content packs, tools) say nothing to players and are left out.
 */
export async function liveReleases<T extends Published>(
	releases: readonly T[],
	live: LiveNow,
	now: Date
): Promise<T[]> {
	const ours = releases.filter(
		({ tag }) => PLUGIN_TAG_RE.test(tag) || LAUNCHER_TAG_RE.test(tag)
	);
	if (ours.length === 0) {
		return [];
	}
	await UpdateReleaseModel.bulkWrite(
		ours.map(({ at, tag }) => ({
			updateOne: {
				filter: { _id: tag },
				update: {
					$setOnInsert: {
						liveAt: LAUNCHER_TAG_RE.test(tag) || at < RULE_SINCE ? at : null,
						publishedAt: at,
					},
				},
				upsert: true,
			},
		})),
		{ ordered: false }
	);
	const tags = ours.map(({ tag }) => tag);
	const waiting = new Set(
		(
			await UpdateReleaseModel.find({ _id: { $in: tags }, liveAt: null })
				.select("_id")
				.lean()
		).map((row) => row._id)
	);
	const found = await nowLive(
		ours
			.filter(({ tag }) => waiting.has(tag))
			.toSorted((a, b) => a.at.getTime() - b.at.getTime()),
		live
	);
	// Guarded: another server may have found the same a moment ago.
	await UpdateReleaseModel.updateMany(
		{ _id: { $in: found.map(({ tag }) => tag) }, liveAt: null },
		{ $set: { liveAt: now } }
	);
	const rows = await UpdateReleaseModel.find({
		_id: { $in: tags },
		liveAt: { $ne: null },
	})
		.select("liveAt")
		.lean();
	const liveAt = new Map(rows.map((row) => [row._id, row.liveAt]));
	return ours
		.flatMap((release) => {
			const at = liveAt.get(release.tag);
			return at ? [{ ...release, at }] : [];
		})
		.toSorted((a, b) => b.at.getTime() - a.at.getTime());
}
