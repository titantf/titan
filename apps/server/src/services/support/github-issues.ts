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
import { hasRole } from "@hype/auth";
import type { TicketGithub } from "@hype/contracts/support";
import { GameServerModel, SupportTicketModel, TICKET_STATUS } from "@hype/db";

import { ENV } from "../../env.server";
import { logEvent } from "../../lib/request-log";
import { membersOf } from "./categories";
import { SITE_URL } from "./constants";
import { supportConflict, supportNotFound } from "./errors";
import {
	duplicateComment,
	type IssueContext,
	type IssueTicket,
	isBugCategory,
	issueBody,
	issueLabels,
	issueTitle,
	looksLikeTest,
	sameBug,
	subjectPlace,
} from "./github-issue-text";
import { loadPeople, personOrUnknown } from "./people";
import { ticketAttachmentView } from "./ticket-attachments";
import { adminTicketHref } from "./ticket-replies";

const API = "https://api.github.com";
export const ISSUES_REPO = "titantf/titan";
/** A claim older than this was a crash: the ticket may be tried again. */
const CLAIM_MS = 5 * 60_000;
/** Failed tries before the job gives up on a ticket (staff can still file it). */
export const MAX_ATTEMPTS = 5;
/** Window of the "same bug again" check. */
export const DEDUPE_MS = 24 * 3_600_000;
const FETCH_TIMEOUT_MS = 15_000;

export interface IssueDeps {
	fetch?: typeof fetch;
	now?: Date;
	/** owner/name (tests); ISSUES_REPO by default. */
	repo?: string;
	signal?: AbortSignal;
	/** GITHUB_ISSUES_TOKEN by default; unset = filing is off. */
	token?: string;
}

export type FileOutcome =
	| { state: "off" }
	| { state: "busy" }
	| { state: "skipped"; reason: string }
	| { state: "filed"; issue: number; url: string }
	| { state: "duplicate"; issue: number; url: string; of: number }
	| { state: "error"; error: string };

const tokenOf = (deps: IssueDeps) => deps.token ?? ENV.GITHUB_ISSUES_TOKEN;
const repoOf = (deps: IssueDeps) => deps.repo ?? ISSUES_REPO;

export const issueFilingEnabled = (deps: IssueDeps = {}): boolean =>
	Boolean(tokenOf(deps));

async function github<T>(
	deps: IssueDeps,
	path: string,
	body: Record<string, unknown>
): Promise<T> {
	const doFetch = deps.fetch ?? fetch;
	const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
	const res = await doFetch(`${API}/repos/${repoOf(deps)}${path}`, {
		body: JSON.stringify(body),
		headers: {
			accept: "application/vnd.github+json",
			authorization: `Bearer ${tokenOf(deps)}`,
			"content-type": "application/json",
			"user-agent": "titan.tf",
			"x-github-api-version": "2022-11-28",
		},
		method: "POST",
		signal: deps.signal ? AbortSignal.any([deps.signal, timeout]) : timeout,
	});
	if (!res.ok) {
		// GitHub's message only (never the request, which holds the token).
		const detail = await res
			.json()
			.then((j) => (j as { message?: string } | null)?.message ?? "")
			.catch(() => "");
		throw new Error(`GitHub ${res.status} on ${path} ${detail}`.trim());
	}
	return (await res.json()) as T;
}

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
		{ new: true }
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
 * Public server label: the server browser's id and region (never its address).
 * No "#" before the id: GitHub would link "#12" to issue 12.
 */
async function serverName(subject: string): Promise<string | null> {
	const { address } = subjectPlace(subject);
	if (!address) {
		return null;
	}
	const server = await GameServerModel.findOne({ address })
		.select({ legacyId: 1, region: 1 })
		.lean<{ legacyId?: number | string | null; region?: string }>();
	if (!server) {
		return null;
	}
	const region = server.region || null;
	const id = String(server.legacyId ?? "");
	if (id === "") {
		return region;
	}
	return region ? `${id} (${region})` : id;
}

function issueTicket(ticket: TicketDoc): IssueTicket {
	return {
		attachments: (ticket.attachments ?? []).map((a) => {
			const view = ticketAttachmentView(ticket.number, a);
			return { name: view.name, url: `${SITE_URL}${view.url}` };
		}),
		category: ticket.category,
		createdAt: ticket.createdAt,
		message: ticket.message ?? "",
		number: ticket.number,
		source: ticket.source,
		subject: ticket.subject,
	};
}

async function post(
	ticket: TicketDoc,
	deps: IssueDeps,
	now: Date
): Promise<FileOutcome> {
	const t = issueTicket(ticket);
	const ctx: IssueContext = {
		serverName: await serverName(t.subject),
		staffUrl: `${SITE_URL}${adminTicketHref(t.number)}`,
	};
	const first = await earlierSameBug(ticket, now);
	if (first?.github?.issue) {
		await github(deps, `/issues/${first.github.issue}/comments`, {
			body: duplicateComment(t, ctx),
		});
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
	const issue = await github<{ html_url: string; number: number }>(
		deps,
		"/issues",
		{ body: issueBody(t, ctx), labels: issueLabels(t), title: issueTitle(t) }
	);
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

/** Bug tickets the job still has to file: open, no issue, not skipped, tries left. */
export function pendingIssueFilter() {
	return {
		category: { $in: membersOf(["bugs", "map-bugs"]).names },
		"github.attempts": { $not: { $gte: MAX_ATTEMPTS } },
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
	const pending = await SupportTicketModel.find(pendingIssueFilter())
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
