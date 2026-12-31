// Contributor levels (#676): each linked GitHub account's merged pull
// requests and the issues they opened that were closed as completed, in the
// public repositories of the titantf organisation, all time. The level comes
// from the two counts (@hype/contracts/contributor-levels). A closed pull
// request with the label `landed` counts as merged: its change is on main in
// another commit (#3276).
//
// Part of the 6-hour GitHub sync (jobs/pkg-core.ts, after the Contributor
// badge, which follows the renamed logins of committers) and of the sync right
// after a player links GitHub (./contributors.ts). Every run counts all again,
// so the first run is the backfill of past work and a rerun changes nothing;
// src/scripts/backfill-contributor-levels.ts runs it by hand with a dry run.
//
// Read from GitHub's public search API: one request for an account with up to a
// hundred closed items. A bigger one takes GitHub's own totals, three requests
// more however much it did; reading every item took minutes, and a release in
// that time threw the whole run away (#6236). Paced under the search rate limit
// (30 a minute with GITHUB_SYNC_TOKEN, 10 without). Items count only when GitHub's
// numeric user id matches the linked account, so a login taken over by someone
// else counts nothing. When the stored login finds nothing any more, GitHub is
// asked for the account's login of today by that id. A short fault is asked
// again (./ask.ts); a request that still fails stops the run before anything is
// written.
import {
	CONTRIBUTOR_EXCLUDED_LABELS,
	CONTRIBUTOR_LANDED_LABEL,
	type ContributorCounts,
	contributorLevelFor,
} from "@hype/contracts/contributor-levels";
import { CONTRIBUTOR_GITHUB_ORG } from "@hype/contracts/linked-accounts";
import { AccountModel, mongoose } from "@hype/db";

import { ENV } from "../../env.server";
import { type Answer, askGithub, limitNote, realWait, type Wait } from "./ask";
import { GithubApiError, type GithubFetch, headersFor } from "./contributors";

const API = "https://api.github.com";
/** The most results GitHub puts on one page. */
const PAGE_SIZE = 100;
const LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
/** Gap between search requests: 30 a minute with a token, 10 without. */
export const SEARCH_GAP_MS = { anonymous: 6500, token: 2200 } as const;
export interface LevelSyncOptions {
	fetch?: GithubFetch;
	now?: Date;
	signal?: AbortSignal;
	/** GITHUB_SYNC_TOKEN by default; unset = unauthenticated. */
	token?: string;
	/** Only these players (the sync after a link). */
	userIds?: string[];
	/** Pacing and rate limit waits; tests pass a no-op. */
	wait?: Wait;
	/** false: count only and write nothing (the backfill's dry run). */
	write?: boolean;
}

interface SearchItem {
	labels: string[];
	merged: boolean;
	pr: boolean;
	repoUrl: string;
	stateReason: string | null;
	userId: string;
	userType: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null;

function searchItem(value: unknown): SearchItem | null {
	if (!(isRecord(value) && isRecord(value.user))) {
		return null;
	}
	const labels = Array.isArray(value.labels)
		? value.labels
				.map((l) => (isRecord(l) && typeof l.name === "string" ? l.name : ""))
				.filter(Boolean)
				.map((name) => name.toLowerCase())
		: [];
	const pr = isRecord(value.pull_request) ? value.pull_request : null;
	return {
		labels,
		merged: typeof pr?.merged_at === "string",
		pr: pr !== null,
		repoUrl:
			typeof value.repository_url === "string" ? value.repository_url : "",
		stateReason:
			typeof value.state_reason === "string" ? value.state_reason : null,
		userId: typeof value.user.id === "number" ? String(value.user.id) : "",
		userType: typeof value.user.type === "string" ? value.user.type : "",
	};
}

const ORG_REPO_PREFIX = `${API}/repos/${CONTRIBUTOR_GITHUB_ORG}/`.toLowerCase();

/** What one account's closed items add up to. */
export function countItems(
	items: readonly SearchItem[],
	githubId: string
): ContributorCounts {
	const counts: ContributorCounts = { completedIssues: 0, mergedPrs: 0 };
	for (const item of items) {
		if (
			item.userId !== githubId ||
			item.userType === "Bot" ||
			!item.repoUrl.toLowerCase().startsWith(ORG_REPO_PREFIX) ||
			item.labels.some((l) => CONTRIBUTOR_EXCLUDED_LABELS.includes(l))
		) {
			continue;
		}
		if (item.pr) {
			const landed =
				item.merged || item.labels.includes(CONTRIBUTOR_LANDED_LABEL);
			counts.mergedPrs += landed ? 1 : 0;
		} else if (item.stateReason === null || item.stateReason === "completed") {
			// null: closed before GitHub recorded a reason, which was "completed".
			counts.completedIssues += 1;
		}
	}
	return counts;
}

const closedBy = (login: string) =>
	`org:${CONTRIBUTOR_GITHUB_ORG} is:public is:closed author:${login}`;

/** The first hundred of a login's closed issues and pull requests. */
export function searchUrl(login: string): string {
	return `${API}/search/issues?${new URLSearchParams({ order: "asc", per_page: String(PAGE_SIZE), q: closedBy(login), sort: "created" })}`;
}

/**
 * The searches whose totals are a login's counts, by the rules of `countItems`.
 * `reason:completed` and not "neither of the other two": GitHub follows only the
 * first of two excluded reasons.
 */
export function totalUrls(login: string) {
	const allowed = CONTRIBUTOR_EXCLUDED_LABELS.map(
		(label) => `-label:"${label}"`
	).join(" ");
	const url = (what: string) =>
		`${API}/search/issues?${new URLSearchParams({ per_page: "1", q: `${closedBy(login)} ${what} ${allowed}` })}`;
	return {
		completedIssues: url("is:issue reason:completed"),
		landedPrs: url(`is:pr is:unmerged label:${CONTRIBUTOR_LANDED_LABEL}`),
		mergedPrs: url("is:pr is:merged"),
	};
}

/** A search that ran out of time may have left items out. */
async function ranOutOfTime(res: Answer): Promise<boolean> {
	const body: unknown = await res.json();
	return isRecord(body) && body.incomplete_results === true;
}

/** Requests spaced under the search rate limit, waiting out a spent one. */
function searcher(options: LevelSyncOptions) {
	const token = options.token ?? ENV.GITHUB_SYNC_TOKEN;
	const gap = token ? SEARCH_GAP_MS.token : SEARCH_GAP_MS.anonymous;
	const wait = options.wait ?? realWait;
	const fetcher = options.fetch ?? fetch;
	let last = 0;
	const send = async (url: string) => {
		await wait(Math.max(0, last + gap - Date.now()), options.signal);
		last = Date.now();
		return fetcher(url, { headers: headersFor(token), signal: options.signal });
	};
	return (url: string): Promise<Response> =>
		askGithub(() => send(url), {
			signal: options.signal,
			unfinished: ranOutOfTime,
			wait,
		});
}

type Search = ReturnType<typeof searcher>;

/** One search's first page, or null when the login is unknown (422). */
async function runQuery(
	search: Search,
	url: string
): Promise<{ items: SearchItem[]; total: number } | null> {
	const res = await search(url);
	if (res.status === 422) {
		return null;
	}
	if (!res.ok) {
		throw new GithubApiError(res.status, url, limitNote(res));
	}
	const body: unknown = await res.json();
	if (!(isRecord(body) && Array.isArray(body.items))) {
		throw new GithubApiError(res.status, url, "expected search results");
	}
	// Still not complete after the tries of ./ask.ts: the next run counts.
	if (body.incomplete_results === true) {
		throw new GithubApiError(res.status, url, "incomplete results");
	}
	if (typeof body.total_count !== "number") {
		throw new GithubApiError(res.status, url, "results without a total");
	}
	return {
		items: body.items.flatMap((raw) => searchItem(raw) ?? []),
		total: body.total_count,
	};
}

/**
 * One login's counts, or null when GitHub cannot search that login (422:
 * renamed or deleted).
 */
async function countAccount(
	search: Search,
	login: string,
	githubId: string
): Promise<ContributorCounts | null> {
	const found = await runQuery(search, searchUrl(login));
	if (!found) {
		return null;
	}
	// A login's items all belong to one account: another one's count nothing.
	const theirs = found.items.some(
		(item) => item.userId === githubId && item.userType !== "Bot"
	);
	if (found.total <= PAGE_SIZE || !theirs) {
		return countItems(found.items, githubId);
	}
	const urls = totalUrls(login);
	const issues = await runQuery(search, urls.completedIssues);
	const merged = await runQuery(search, urls.mergedPrs);
	const landed = await runQuery(search, urls.landedPrs);
	return issues && merged && landed
		? {
				completedIssues: issues.total,
				mergedPrs: merged.total + landed.total,
			}
		: null;
}

/** The login a GitHub account goes by today, or null when it is gone. */
async function loginNow(
	search: Search,
	githubId: string
): Promise<string | null> {
	const url = `${API}/user/${githubId}`;
	const res = await search(url);
	if (res.status === 404) {
		return null;
	}
	if (!res.ok) {
		throw new GithubApiError(res.status, url, limitNote(res));
	}
	const body: unknown = await res.json();
	const login = isRecord(body) ? body.login : null;
	return typeof login === "string" && LOGIN_RE.test(login) ? login : null;
}

interface CountedRow {
	accountId: string;
	githubCompletedIssues?: number | null;
	githubMergedPrs?: number | null;
	username?: string | null;
}

/**
 * An account's counts and the login they were found under. The account was
 * renamed when its stored login is unknown to GitHub, or finds none of the work
 * it had (someone else took the login): then the new one is counted. `counts`
 * is null, and the stored ones are kept, while no login can be searched.
 */
async function countRow(
	search: Search,
	row: CountedRow
): Promise<{ counts: ContributorCounts | null; login: string }> {
	const login = row.username ?? "";
	const counts = LOGIN_RE.test(login)
		? await countAccount(search, login, row.accountId)
		: null;
	const had = (row.githubCompletedIssues ?? 0) + (row.githubMergedPrs ?? 0);
	if (counts && (had === 0 || counts.completedIssues + counts.mergedPrs > 0)) {
		return { counts, login };
	}
	const renamed = await loginNow(search, row.accountId);
	if (!renamed || renamed === login) {
		return { counts, login };
	}
	return {
		counts: await countAccount(search, renamed, row.accountId),
		login: renamed,
	};
}

export interface LevelSyncResult {
	/** Accounts whose counts changed in this run. */
	changed: number;
	/** Linked GitHub accounts checked. */
	checked: number;
	/** Accounts at each level now ("0" = none yet). */
	levels: Record<string, number>;
	/** Accounts left as they were: no searchable login. */
	skipped: number;
	/** Rows written (0 on a dry run). */
	written: number;
}

/**
 * Count every linked GitHub account's work again (or only `userIds`) and
 * store the counts that changed. Idempotent: a rerun writes nothing new.
 */
export async function syncContributorLevels(
	options: LevelSyncOptions = {}
): Promise<LevelSyncResult> {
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
			githubCompletedIssues: 1,
			githubMergedPrs: 1,
			username: 1,
		})
		.lean();
	const result: LevelSyncResult = {
		changed: 0,
		checked: accounts.length,
		levels: {},
		skipped: 0,
		written: 0,
	};
	const search = searcher(options);
	const writes: Parameters<typeof AccountModel.bulkWrite>[0] = [];
	for (const account of accounts) {
		// biome-ignore lint/performance/noAwaitInLoops: one account at a time, under the search rate limit
		const { counts, login } = await countRow(search, account);
		const kept = counts ?? {
			completedIssues: account.githubCompletedIssues ?? 0,
			mergedPrs: account.githubMergedPrs ?? 0,
		};
		const level = String(contributorLevelFor(kept)?.level ?? 0);
		result.levels[level] = (result.levels[level] ?? 0) + 1;
		if (!counts) {
			result.skipped += 1;
			continue;
		}
		const same =
			account.githubMergedPrs === counts.mergedPrs &&
			account.githubCompletedIssues === counts.completedIssues;
		result.changed += same ? 0 : 1;
		writes.push({
			updateOne: {
				filter: { _id: account._id },
				update: {
					$set: {
						githubCompletedIssues: counts.completedIssues,
						githubCountedAt: now,
						githubMergedPrs: counts.mergedPrs,
						...(login === account.username ? {} : { username: login }),
					},
				},
			},
		});
	}
	options.signal?.throwIfAborted();
	if (options.write !== false && writes.length > 0) {
		await AccountModel.bulkWrite(writes, { ordered: false });
		result.written = writes.length;
	}
	return result;
}
