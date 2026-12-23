// Bug tickets open GitHub issues (#972). Every ticket of a bug category (site
// form, in-game `!report`, Discord /bug) gets a public issue in the code repo,
// written by ./github-issue-text.ts without personal data. The same bug again
// within 24 h (same category and map, near-identical text) becomes a comment on
// the first one's issue. Staff tests are left out, and staff can say "Don't
// file" (or file one by hand) on the ticket page.
//
// Filed right after the ticket is made, and by the minutely
// `support-github-issues` job (jobs/pkg-support.ts), which retries failures and
// also files every open bug ticket made before this existed (the backfill).
// Off without GITHUB_ISSUES_TOKEN (a fine-grained token, Issues: write on the
// repo only), so dev and test never post.
//
// One issue per ticket: a try notes postedAt just before it posts, so when
// GitHub took the post but the answer was lost (timeout, crash before saving),
// the retry finds the ticket's hidden marker on GitHub instead of posting again.
import { hasRole } from "@hype/auth";
import type { TicketGithub } from "@hype/contracts/support";
import { GameServerModel, SupportTicketModel, TICKET_STATUS } from "@hype/db";

import { logEvent } from "../../lib/request-log";
import { membersOf } from "./categories";
import { SITE_URL } from "./constants";
import { supportConflict, supportNotFound } from "./errors";
import {
	GithubError,
	github,
	type IssueDeps,
	issueFilingEnabled,
} from "./github-issue-api";
import {
	duplicateComment,
	type IssueContext,
	type IssueTicket,
	isBugCategory,
	issueBody,
	issueLabels,
	issueTitle,
	looksLikeTest,
	publicText,
	sameBug,
	subjectPlace,
	ticketMarker,
} from "./github-issue-text";
import { loadPeople, personOrUnknown } from "./people";
import { ticketAttachmentView } from "./ticket-attachments";
import { adminTicketHref } from "./ticket-replies";

/** A claim older than this was a crash: the ticket may be tried again. */
const CLAIM_MS = 5 * 60_000;
/** Failed tries, one a minute, before the job slows down on a ticket. */
export const MAX_ATTEMPTS = 5;
/**
 * Then one try per SLOW_RETRY_MS, so a GitHub outage or an expired token of
 * about a day loses no ticket. After that only staff can still file it.
 */
export const SLOW_ATTEMPTS = 12;
export const SLOW_RETRY_MS = 2 * 3_600_000;
/** Window of the "same bug again" check. */
export const DEDUPE_MS = 24 * 3_600_000;
/** Clock slack when looking for what a lost try posted. */
const POSTED_SLACK_MS = 10 * 60_000;

export type FileOutcome =
	| { state: "off" }
	| { state: "busy" }
	| { state: "skipped"; reason: string }
	| { state: "filed"; issue: number; url: string }
	| { state: "duplicate"; issue: number; url: string; of: number }
	| { state: "error"; error: string };

type TicketDoc = NonNullable<
	Awaited<ReturnType<typeof SupportTicketModel.findOne>>
>;

/** Take the ticket for filing (one replica, one try at a time). */
function claim(number: number, now: Date) {
	return SupportTicketModel.findOneAndUpdate(
		{
			$or: [
				{ "github.claimAt": { $exists: false } },
				{ "github.claimAt": { $lt: new Date(now.getTime() - CLAIM_MS) } },
			],
			"github.issue": { $exists: false },
			"github.skip": { $exists: false },
			number,
		},
		{ $inc: { "github.attempts": 1 }, $set: { "github.claimAt": now } },
		{ returnDocument: "after" }
	);
}

const settle = (number: number, set: Record<string, unknown>) =>
	SupportTicketModel.updateOne(
		{ number },
		{
			$set: Object.fromEntries(
				Object.entries(set).map(([k, v]) => [`github.${k}`, v])
			),
			$unset: { "github.claimAt": "" },
		}
	);

async function staffTest(ticket: TicketDoc): Promise<boolean> {
	if (!looksLikeTest(ticket)) {
		return false;
	}
	const people = await loadPeople([ticket.userId]);
	return hasRole(personOrUnknown(people, ticket.userId).role, "mod");
}

/** The earlier ticket of the same bug that has an issue, within 24 h. */
async function earlierSameBug(ticket: TicketDoc, now: Date) {
	const candidates = await SupportTicketModel.find({
		category: ticket.category,
		createdAt: { $gte: new Date(now.getTime() - DEDUPE_MS) },
		"github.issue": { $exists: true },
		number: { $ne: ticket.number },
	})
		.sort({ number: -1 })
		.limit(50)
		.select({ category: 1, github: 1, message: 1, number: 1, subject: 1 })
		.lean();
	return candidates.find((c) => sameBug(c, ticket)) ?? null;
}

/**
 * Public server label: its name in the server browser, else its id and region
 * there, never its address. In-game subjects hold the name, or the address of
 * a server without one (and of every server before 19 Dec 2026).
 */
async function serverName(subject: string): Promise<string | null> {
	const { server: at } = subjectPlace(subject);
	if (!at) {
		return null;
	}
	const server = await GameServerModel.findOne({
		$or: [{ address: at }, { alias: at }],
	})
		.select({ alias: 1, legacyId: 1, region: 1 })
		.lean<{
			alias?: string;
			legacyId?: number | string | null;
			region?: string;
		}>();
	if (!server) {
		return null;
	}
	if (server.alias) {
		return publicText(server.alias);
	}
	const region = server.region || null;
	const id = String(server.legacyId ?? "");
	if (id === "") {
		return region;
	}
	return region ? `${id} (${region})` : id;
}

/** What ./people.ts calls an account it can not find. */
const UNKNOWN_NAME = "Unknown";

/** The author's name, to leave it out of the public text; null = no account. */
async function authorName(ticket: TicketDoc): Promise<string | null> {
	const people = await loadPeople([ticket.userId]);
	const { name } = personOrUnknown(people, ticket.userId);
	return name === UNKNOWN_NAME ? null : name;
}

function issueTicket(
	ticket: TicketDoc,
	playerName: string | null
): IssueTicket {
	return {
		attachments: (ticket.attachments ?? []).map((a) => {
			const view = ticketAttachmentView(ticket.number, a);
			return { name: view.name, url: `${SITE_URL}${view.url}` };
		}),
		category: ticket.category,
		createdAt: ticket.createdAt,
		message: ticket.message ?? "",
		number: ticket.number,
		playerName,
		source: ticket.source,
		subject: ticket.subject,
	};
}

interface Posted {
	body?: string | null;
	html_url: string;
	number?: number;
}

/**
 * What an earlier try of this ticket posted although it failed (its answer
 * was lost): the issue, or the comment on `onIssue`, with the ticket's marker.
 * Null when no earlier try got as far as posting. New issues are listed newest
 * first and not by label, so triage in between does not hide one.
 */
async function lostPost(
	ticket: TicketDoc,
	deps: IssueDeps,
	onIssue: number | null
): Promise<Posted | null> {
	const postedAt = ticket.github?.postedAt;
	if (!postedAt) {
		return null;
	}
	const since = new Date(postedAt.getTime() - POSTED_SLACK_MS).toISOString();
	const path = onIssue
		? `/issues/${onIssue}/comments?since=${since}&per_page=100`
		: `/issues?state=all&since=${since}&per_page=100`;
	const marker = ticketMarker(ticket.number);
	const found = await github<Posted[]>(deps, path);
	return found.find((p) => p.body?.includes(marker)) ?? null;
}

/** Post to GitHub, noting the moment first so a lost answer is found later. */
async function postOnce<T>(
	number: number,
	deps: IssueDeps,
	path: string,
	body: Record<string, unknown>,
	now: Date
): Promise<T> {
	await SupportTicketModel.updateOne(
		{ number },
		{ $set: { "github.postedAt": now } }
	);
	try {
		return await github<T>(deps, path, body);
	} catch (error) {
		// A 4xx answer means GitHub did not take it: nothing to look for later.
		if (error instanceof GithubError && error.status < 500) {
			await SupportTicketModel.updateOne(
				{ number },
				{ $unset: { "github.postedAt": "" } }
			);
		}
		throw error;
	}
}

async function post(
	ticket: TicketDoc,
	deps: IssueDeps,
	now: Date
): Promise<FileOutcome> {
	const t = issueTicket(ticket, await authorName(ticket));
	const ctx: IssueContext = {
		serverName: await serverName(t.subject),
		staffUrl: `${SITE_URL}${adminTicketHref(t.number)}`,
	};
	const first = await earlierSameBug(ticket, now);
	if (first?.github?.issue) {
		const lost = await lostPost(ticket, deps, first.github.issue);
		if (!lost) {
			await postOnce(
				t.number,
				deps,
				`/issues/${first.github.issue}/comments`,
				{ body: duplicateComment(t, ctx) },
				now
			);
		}
		const url = first.github.url ?? "";
		await settle(t.number, {
			duplicateOf: first.number,
			filedAt: now,
			issue: first.github.issue,
			url,
		});
		return {
			issue: first.github.issue,
			of: first.number,
			state: "duplicate",
			url,
		};
	}
	const lost = await lostPost(ticket, deps, null);
	const issue =
		lost?.number === undefined
			? await postOnce<{ html_url: string; number: number }>(
					t.number,
					deps,
					"/issues",
					{
						body: issueBody(t, ctx),
						labels: issueLabels(t),
						title: issueTitle(t),
					},
					now
				)
			: { html_url: lost.html_url, number: lost.number };
	await settle(t.number, {
		filedAt: now,
		issue: issue.number,
		url: issue.html_url,
	});
	return { issue: issue.number, state: "filed", url: issue.html_url };
}

/**
 * Open (or comment on) the GitHub issue of one bug ticket. Safe to call any
 * number of times and from any replica: a ticket is filed once.
 */
export async function fileTicketIssue(
	number: number,
	deps: IssueDeps = {}
): Promise<FileOutcome> {
	if (!issueFilingEnabled(deps)) {
		return { state: "off" };
	}
	const now = deps.now ?? new Date();
	const ticket = await claim(number, now);
	if (!ticket) {
		return { state: "busy" };
	}
	if (!isBugCategory(ticket.category)) {
		await settle(number, { skip: "not-a-bug" });
		return { reason: "not-a-bug", state: "skipped" };
	}
	if (await staffTest(ticket)) {
		await settle(number, { skip: "staff-test" });
		return { reason: "staff-test", state: "skipped" };
	}
	try {
		return await post(ticket, deps, now);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		await settle(number, { error: message.slice(0, 300) });
		logEvent("warn", { action: "support.github_issue_failed", number }, error);
		return { error: message, state: "error" };
	}
}

/** After a ticket is made: file it in the background when it is a bug. */
export function queueTicketIssue(number: number, category: string): void {
	if (!(isBugCategory(category) && issueFilingEnabled())) {
		return;
	}
	fileTicketIssue(number).catch((error: unknown) =>
		logEvent("warn", { action: "support.github_issue_failed", number }, error)
	);
}

/** Bug tickets the job still has to file: open, no issue, not skipped, a try due. */
function pendingIssueFilter(now: Date) {
	return {
		$or: [
			{ "github.attempts": { $not: { $gte: MAX_ATTEMPTS } } },
			{
				"github.attempts": { $lt: MAX_ATTEMPTS + SLOW_ATTEMPTS },
				// Every try touches the ticket.
				updatedAt: { $lt: new Date(now.getTime() - SLOW_RETRY_MS) },
			},
		],
		category: { $in: membersOf(["bugs", "map-bugs"]).names },
		"github.issue": { $exists: false },
		"github.skip": { $exists: false },
		status: { $ne: TICKET_STATUS.closed },
	};
}

/**
 * The job: file pending bug tickets, oldest first, a few per run (GitHub
 * limits how fast one token may open issues). The first runs are the backfill.
 */
export async function filePendingIssues(
	deps: IssueDeps = {},
	limit = 10
): Promise<Record<string, number>> {
	const counts: Record<string, number> = {};
	if (!issueFilingEnabled(deps)) {
		return { off: 1 };
	}
	const pending = await SupportTicketModel.find(
		pendingIssueFilter(deps.now ?? new Date())
	)
		.sort({ number: 1 })
		.limit(limit)
		.select({ number: 1 })
		.lean();
	for (const { number } of pending) {
		if (deps.signal?.aborted) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one GitHub write at a time
		const outcome = await fileTicketIssue(number, deps);
		counts[outcome.state] = (counts[outcome.state] ?? 0) + 1;
	}
	return counts;
}

interface StoredIssue {
	duplicateOf?: number | null;
	error?: string | null;
	issue?: number | null;
	skip?: string | null;
	url?: string | null;
}

/** What the staff ticket page shows; null for tickets that are no bug. */
export function ticketIssueView(ticket: {
	category: string;
	github?: StoredIssue | null;
}): TicketGithub | null {
	if (!isBugCategory(ticket.category)) {
		return null;
	}
	const g = ticket.github;
	return {
		duplicateOf: g?.duplicateOf ?? null,
		enabled: issueFilingEnabled(),
		error: g?.error ?? null,
		issue: g?.issue ?? null,
		skip: g?.skip ?? null,
		url: g?.url ?? null,
	};
}

async function issueViewOf(number: number): Promise<TicketGithub> {
	const ticket = await SupportTicketModel.findOne({ number })
		.select({ category: 1, github: 1 })
		.lean();
	if (!ticket) {
		throw supportNotFound("This ticket does not exist.");
	}
	const view = ticketIssueView(ticket);
	if (!view) {
		throw supportConflict("NOT_A_BUG", "Only bug tickets get a GitHub issue.");
	}
	return view;
}

/**
 * Staff "Don't file" (file false) or "File on GitHub" (file true, also after
 * a "Don't file" or failed tries). A ticket with an issue keeps it.
 */
export async function setTicketIssueFiling(
	number: number,
	file: boolean,
	deps: IssueDeps = {}
): Promise<TicketGithub> {
	await issueViewOf(number);
	const open = { "github.issue": { $exists: false }, number };
	if (!file) {
		await SupportTicketModel.updateOne(open, {
			$set: { "github.skip": "staff" },
			$unset: { "github.error": "" },
		});
		return await issueViewOf(number);
	}
	if (!issueFilingEnabled(deps)) {
		throw supportConflict(
			"GITHUB_OFF",
			"GitHub filing is off on this server (no GITHUB_ISSUES_TOKEN)."
		);
	}
	await SupportTicketModel.updateOne(open, {
		$unset: {
			"github.attempts": "",
			"github.claimAt": "",
			"github.error": "",
			"github.skip": "",
		},
	});
	await fileTicketIssue(number, deps);
	return await issueViewOf(number);
}
