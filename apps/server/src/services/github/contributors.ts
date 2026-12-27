// The Contributor badge: a player whose linked GitHub account has at least
// one commit in a public repository of the titantf organisation.
//
// Read from the GitHub REST API (no manual lists): the organisation's public
// repositories (forks left out), then each repository's contributors, matched
// to linked GitHub accounts by GitHub's numeric user id (the account id Better
// Auth stores). Every page is kept in GithubApiCacheModel with its ETag and
// asked for again with If-None-Match, so an unchanged page costs a 304.
//
// Runs every 6 hours for everyone (jobs/pkg-core.ts) and right after a player
// links GitHub, for that player (services.ts). A short fault is asked again
// (./ask.ts); a request that still fails stops the whole sync before anything
// is written, so an outage never takes a badge away; the next run tries again.
//
// Without a token GitHub answers 60 requests an hour, 304s included, and one
// sync needs over 30. A run that a release cut off and that starts over must
// not ask for every page again, so pages are reused for an hour (#2918).
import {
	CONTRIBUTOR_GITHUB_ORG,
	type ContributorRepo,
} from "@hype/contracts/linked-accounts";
import {
	AccountModel,
	GithubApiCacheModel,
	mongoose,
	UserModel,
} from "@hype/db";

import { ENV } from "../../env.server";
import { logEvent } from "../../lib/request-log";
import { refreshGameTitles } from "../titles/game-tag";
import { syncRoleTitlesSoon } from "../titles/role-sync-soon";
import { askGithub, limitNote, type Wait } from "./ask";

const API = "https://api.github.com";
const PER_PAGE = 100;
/** A runaway Link header cannot loop forever. */
const MAX_PAGES = 20;
const NEXT_LINK_RE = /<([^>]+)>;\s*rel="next"/;

export type GithubFetch = (
	url: string,
	init: { headers: Record<string, string>; signal?: AbortSignal }
) => Promise<Response>;

export interface GithubSyncOptions {
	fetch?: GithubFetch;
	/**
	 * Use a stored page without asking GitHub when it is younger than this
	 * (PAGES_MAX_AGE_MS on the live site); 0, the default, always asks.
	 */
	maxAgeMs?: number;
	now?: Date;
	signal?: AbortSignal;
	/** GITHUB_SYNC_TOKEN by default; unset = unauthenticated. */
	token?: string;
	/** Waits before a request is asked again; tests pass a no-op. */
	wait?: Wait;
}

export class GithubApiError extends Error {
	readonly status: number;
	constructor(status: number, url: string, detail = "") {
		super(
			`GitHub API ${status} for ${url}${detail ? `: ${detail}` : ""}`.trim()
		);
		this.name = "GithubApiError";
		this.status = status;
	}
}

interface RepoRow {
	fork: boolean;
	name: string;
	private: boolean;
}
interface ContributorRow {
	commits: number;
	id: string;
	login: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null;

/** Only what the sync reads is stored, not GitHub's whole answer. */
function repoRow(value: unknown): RepoRow | null {
	if (!(isRecord(value) && typeof value.full_name === "string")) {
		return null;
	}
	return {
		fork: value.fork === true,
		name: value.full_name,
		private: value.private === true,
	};
}

function contributorRow(value: unknown): ContributorRow | null {
	if (
		!isRecord(value) ||
		typeof value.id !== "number" ||
		typeof value.login !== "string" ||
		typeof value.contributions !== "number" ||
		value.contributions < 1
	) {
		return null;
	}
	return {
		commits: value.contributions,
		id: String(value.id),
		login: value.login,
	};
}

export function headersFor(token: string | undefined, etag?: string) {
	const headers: Record<string, string> = {
		accept: "application/vnd.github+json",
		"user-agent": "titan.tf",
		"x-github-api-version": "2022-11-28",
	};
	if (token) {
		headers.authorization = `Bearer ${token}`;
	}
	if (etag) {
		headers["if-none-match"] = etag;
	}
	return headers;
}

interface Page<T> {
	items: T[];
	next: string | null;
}

/** One page, from the cache when unchanged (304) or fresh enough. */
async function getPage<T>(
	url: string,
	pick: (value: unknown) => T | null,
	options: GithubSyncOptions
): Promise<Page<T>> {
	const now = options.now ?? new Date();
	const cached = await GithubApiCacheModel.findOne({ url }).lean();
	const maxAgeMs = options.maxAgeMs ?? 0;
	if (
		cached &&
		maxAgeMs > 0 &&
		now.getTime() - cached.fetchedAt.getTime() < maxAgeMs
	) {
		return { items: cached.body as T[], next: cached.next ?? null };
	}
	const fetcher = options.fetch ?? fetch;
	const headers = headersFor(
		options.token ?? ENV.GITHUB_SYNC_TOKEN,
		cached?.etag ?? undefined
	);
	const res = await askGithub(
		() => fetcher(url, { headers, signal: options.signal }),
		options
	);
	if (res.status === 304 && cached) {
		await GithubApiCacheModel.updateOne({ url }, { $set: { fetchedAt: now } });
		return { items: cached.body as T[], next: cached.next ?? null };
	}
	let raw: unknown = [];
	if (res.status === 204) {
		// An empty repository has no contributors.
	} else if (res.ok) {
		raw = await res.json();
	} else {
		throw new GithubApiError(res.status, url, limitNote(res));
	}
	if (!Array.isArray(raw)) {
		throw new GithubApiError(res.status, url, "expected a list");
	}
	const items = raw.map(pick).filter((row): row is T => row !== null);
	// The token goes to the next page too: only ever to GitHub's API host.
	const link = res.headers.get("link")?.match(NEXT_LINK_RE)?.[1];
	const next = link?.startsWith(`${API}/`) ? link : null;
	const etag = res.headers.get("etag");
	await GithubApiCacheModel.replaceOne(
		{ url },
		{
			body: items,
			fetchedAt: now,
			url,
			...(etag ? { etag } : {}),
			...(next ? { next } : {}),
		},
		{ upsert: true }
	);
	return { items, next };
}

async function getAll<T>(
	firstUrl: string,
	pick: (value: unknown) => T | null,
	options: GithubSyncOptions
): Promise<T[]> {
	const all: T[] = [];
	let url: string | null = firstUrl;
	for (let page = 0; url && page < MAX_PAGES; page += 1) {
		options.signal?.throwIfAborted();
		// biome-ignore lint/performance/noAwaitInLoops: each page names the next
		const result: Page<T> = await getPage(url, pick, options);
		all.push(...result.items);
		url = result.next;
	}
	return all;
}

export interface GithubContributor {
	login: string;
	/** Most commits first, then by name. */
	repos: ContributorRepo[];
}

/**
 * Every contributor to the organisation's public repositories, by GitHub user
 * id. Forks are left out: commits made upstream are not commits to titan.tf.
 */
export async function fetchContributors(
	options: GithubSyncOptions = {}
): Promise<Map<string, GithubContributor>> {
	const repos = await getAll(
		`${API}/orgs/${CONTRIBUTOR_GITHUB_ORG}/repos?type=public&per_page=${PER_PAGE}`,
		repoRow,
		options
	);
	const byId = new Map<string, GithubContributor>();
	for (const repo of repos) {
		if (repo.fork || repo.private) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one repository at a time, gentle on GitHub's rate limit
		const rows = await getAll(
			`${API}/repos/${repo.name}/contributors?per_page=${PER_PAGE}`,
			contributorRow,
			options
		);
		for (const row of rows) {
			const entry = byId.get(row.id) ?? { login: row.login, repos: [] };
			entry.repos.push({ commits: row.commits, repo: repo.name });
			byId.set(row.id, entry);
		}
	}
	for (const entry of byId.values()) {
		entry.repos.sort(
			(a, b) => b.commits - a.commits || a.repo.localeCompare(b.repo)
		);
	}
	return byId;
}

export interface GithubSyncResult {
	/** Players who became or stopped being a Contributor in this run. */
	changed: number;
	/** Linked GitHub accounts checked. */
	checked: number;
	/** Of those, contributors now. */
	contributors: number;
}

const sameRepos = (
	a: readonly ContributorRepo[] | null | undefined,
	b: readonly ContributorRepo[]
) =>
	(a ?? []).length === b.length &&
	(a ?? []).every(
		(row, i) => row.repo === b[i]?.repo && row.commits === b[i]?.commits
	);

/** The chat tag in game and the Contributor title (#945) follow the badge. */
async function badgesChanged(
	userIds: mongoose.Types.ObjectId[],
	now: Date
): Promise<void> {
	const users = await UserModel.find(
		{ _id: { $in: userIds } },
		{ steamId: 1 }
	).lean<{ steamId?: string }[]>();
	await refreshGameTitles(
		users.map((u) => u.steamId),
		now
	);
	for (const userId of userIds) {
		syncRoleTitlesSoon(userId);
	}
}

/**
 * Write each linked GitHub account's contributions (all of them, or only
 * `userIds`) and update the in-game chat tag of players whose badge came or
 * went.
 */
export async function syncContributors(
	options: GithubSyncOptions & { userIds?: string[] } = {}
): Promise<GithubSyncResult> {
	const now = options.now ?? new Date();
	const filter: Record<string, unknown> = { providerId: "github" };
	if (options.userIds) {
		filter.userId = {
			$in: options.userIds
				.filter((id) => mongoose.isValidObjectId(id))
				.map((id) => new mongoose.Types.ObjectId(id)),
		};
	}
	const accounts = await AccountModel.find(filter)
		.select({
			accountId: 1,
			contributions: 1,
			contributionsHeldUntil: 1,
			userId: 1,
			username: 1,
		})
		.lean();
	if (accounts.length === 0) {
		// Nobody to check: spend no GitHub requests.
		return { changed: 0, checked: 0, contributors: 0 };
	}
	const contributors = await fetchContributors({ ...options, now });
	options.signal?.throwIfAborted();
	const statusChanged: mongoose.Types.ObjectId[] = [];
	const writes: Parameters<typeof AccountModel.bulkWrite>[0] = [];
	let count = 0;
	for (const account of accounts) {
		const match = contributors.get(account.accountId);
		const before = account.contributions ?? [];
		const listed = match?.repos ?? [];
		// A merge the webhook reported (services/github/webhook.ts) may not be
		// in GitHub's lists yet: its row stays until the hold runs out.
		const held =
			account.contributionsHeldUntil && account.contributionsHeldUntil > now
				? before.filter((row) => !listed.some((r) => r.repo === row.repo))
				: [];
		const repos = [
			...listed,
			...held.map((row) => ({ commits: row.commits, repo: row.repo })),
		];
		if (repos.length > 0) {
			count += 1;
		}
		if (before.length > 0 !== repos.length > 0) {
			statusChanged.push(account.userId);
		}
		const $set: Record<string, unknown> = { contributionsSyncedAt: now };
		if (!(sameRepos(before, repos) && account.contributions)) {
			$set.contributions = repos;
		}
		// A contributor's login comes with the list: follow a renamed account.
		if (match && match.login !== account.username) {
			$set.username = match.login;
		}
		writes.push({
			updateOne: { filter: { _id: account._id }, update: { $set } },
		});
	}
	await AccountModel.bulkWrite(writes, { ordered: false });
	if (statusChanged.length > 0) {
		await badgesChanged(statusChanged, now);
	}
	return {
		changed: statusChanged.length,
		checked: accounts.length,
		contributors: count,
	};
}

/**
 * Pages younger than this are reused: by the sync after a link, so many players
 * linking at once do not each walk the organisation, and by a scheduled run
 * that starts over after a release cut it off. As long as GitHub's limit window.
 */
export const PAGES_MAX_AGE_MS = 60 * 60_000;

/**
 * After a player links GitHub: check their badge and count their past work for
 * the contributor level (./contributor-levels.ts, #676) now instead of at the
 * next 6-hour run. Does not hold up the OAuth callback; a failure is logged
 * and the scheduled run catches up.
 */
export function syncContributorAfterLink(userId: string): void {
	const warn = (step: string) => (error: unknown) => {
		logEvent(
			"warn",
			{ action: "github.link_sync_failed", step, userId },
			error
		);
	};
	syncContributors({ maxAgeMs: PAGES_MAX_AGE_MS, userIds: [userId] })
		.catch(warn("badge"))
		.then(() => import("./contributor-levels"))
		.then(({ syncContributorLevels }) =>
			syncContributorLevels({ userIds: [userId] })
		)
		.catch(warn("level"));
}
