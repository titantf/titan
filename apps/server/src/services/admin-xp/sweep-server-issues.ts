// Admin XP for server issues (#1164): a game server bug a staff member
// reported pays them once its GitHub issue is closed as fixed. The issue is
// the one titan filed for their bug ticket (services/support/github-issues.ts)
// with the `area:game-server` label (a game category or a ticket sent from the
// game); tickets added as a comment to an earlier issue (`duplicateOf`) do not
// pay, the first report does.
//
// GitHub sends titan no issue events (services/github/webhook.ts takes pull
// requests only), so an hourly job (jobs/pkg-admin.ts) asks GitHub about the
// open candidates: staff-owned tickets filed in the last SERVER_ISSUE_DAYS.
// Closed as completed pays (at the close time); a paid issue that is reopened
// or closed as not planned takes it back. Off without GITHUB_ISSUES_TOKEN.
// The fixer is a GitHub account, not a titan one, so only the reporter earns.
import { staffRoleQuery } from "@hype/auth";
import {
	AdminXpEventModel,
	BugReportModel,
	type mongoose,
	UserModel,
} from "@hype/db";

import { ENV } from "../../env.server";
import { logEvent } from "../../lib/request-log";
import { ISSUES_REPO } from "../support/github-issue-api";
import { issueLabels } from "../support/github-issue-text";
import {
	adminXpKey,
	grantAdminXpSafely,
	takeBackAdminXpSafely,
} from "./ledger";

const API = "https://api.github.com";
const FETCH_TIMEOUT_MS = 15_000;
const DAY_MS = 86_400_000;
/** How long after filing an issue can still pay. */
export const SERVER_ISSUE_DAYS = 90;
/** GitHub calls per run, at most (the rest wait for a later run). */
export const SERVER_ISSUE_BATCH = 50;
const HOUR_MS = 3_600_000;

export interface ServerIssueDeps {
	fetch?: typeof fetch;
	now?: Date;
	repo?: string;
	signal?: AbortSignal;
	/** GITHUB_ISSUES_TOKEN by default; unset = off. */
	token?: string;
}

export interface IssueState {
	closedAt: Date | null;
	/** Closed as completed (fixed), not "not planned" or a duplicate. */
	fixed: boolean;
}

export interface CandidateRow {
	category: string;
	github: { issue: number };
	number: number;
	source?: string | null;
	userId: mongoose.Types.ObjectId;
}

/** One issue's state from GitHub; null when it could not be read. */
export async function issueState(
	deps: ServerIssueDeps,
	issue: number
): Promise<IssueState | null> {
	const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
	const res = await (deps.fetch ?? fetch)(
		`${API}/repos/${deps.repo ?? ISSUES_REPO}/issues/${issue}`,
		{
			headers: {
				accept: "application/vnd.github+json",
				authorization: `Bearer ${deps.token ?? ENV.GITHUB_ISSUES_TOKEN}`,
				"user-agent": "titan.tf",
				"x-github-api-version": "2022-11-28",
			},
			signal: deps.signal ? AbortSignal.any([deps.signal, timeout]) : timeout,
		}
	);
	if (!res.ok) {
		logEvent("warn", {
			action: "admin_xp.server_issue_fetch_failed",
			issue,
			status: res.status,
		});
		return null;
	}
	const body = (await res.json()) as {
		closed_at?: string | null;
		state?: string;
		state_reason?: string | null;
	};
	const closed = body.state === "closed";
	return {
		closedAt: closed && body.closed_at ? new Date(body.closed_at) : null,
		fixed: closed && (body.state_reason ?? "completed") === "completed",
	};
}

/** Staff-owned, first-filed game server bug tickets with an issue (filed since `since`; null: all). */
export async function serverIssueCandidates(
	since: Date | null
): Promise<CandidateRow[]> {
	const staff = await UserModel.find(
		{ role: staffRoleQuery() },
		{ _id: 1 }
	).lean<{ _id: mongoose.Types.ObjectId }[]>();
	if (staff.length === 0) {
		return [];
	}
	const rows = await BugReportModel.find(
		{
			"github.duplicateOf": { $exists: false },
			"github.filedAt": since ? { $gte: since } : { $exists: true },
			"github.issue": { $exists: true },
			userId: { $in: staff.map((s) => s._id) },
		},
		{ category: 1, "github.issue": 1, number: 1, source: 1, userId: 1 }
	).lean<CandidateRow[]>();
	return rows.filter((t) => issueLabels(t).includes("area:game-server"));
}

export interface ServerIssueSweepResult {
	checked: number;
	granted: number;
	off?: true;
	takenBack: number;
}

/** Ask GitHub about one issue and pay or take back. */
async function settleIssue(
	deps: ServerIssueDeps,
	ticket: CandidateRow,
	paid: boolean
): Promise<"granted" | "taken_back" | null> {
	const sourceId = String(ticket.github.issue);
	const state = await issueState(deps, ticket.github.issue).catch(
		(error: unknown) => {
			logEvent(
				"warn",
				{ action: "admin_xp.server_issue_fetch_failed", issue: sourceId },
				error
			);
			return null;
		}
	);
	if (state?.fixed && !paid) {
		const grant = await grantAdminXpSafely({
			at: state.closedAt ?? new Date(),
			reason: `game server issue #${sourceId} fixed (ticket #${ticket.number})`,
			source: "server_issue",
			sourceId,
			userId: String(ticket.userId),
		});
		return grant?.status === "granted" ? "granted" : null;
	}
	if (state && !state.fixed && paid) {
		const xp = await takeBackAdminXpSafely({
			reason: `game server issue #${sourceId} reopened or not planned`,
			source: "server_issue",
			sourceId,
		});
		return xp > 0 ? "taken_back" : null;
	}
	return null;
}

/**
 * The issues this run asks about. With more than one run can ask, each hour
 * takes the next ones in line and starts over at the end: an issue can stay
 * open for months, and must not keep the same place in every run.
 */
function turnOf(rows: CandidateRow[], now: Date): CandidateRow[] {
	if (rows.length <= SERVER_ISSUE_BATCH) {
		return rows;
	}
	const line = [...rows].sort((a, b) => a.github.issue - b.github.issue);
	const run = Math.floor(now.getTime() / HOUR_MS);
	const start = (run * SERVER_ISSUE_BATCH) % line.length;
	return [...line.slice(start), ...line.slice(0, start)].slice(
		0,
		SERVER_ISSUE_BATCH
	);
}

/** Pay staff for their fixed game server issues; take back reopened ones. */
export async function sweepServerIssueXp(
	deps: ServerIssueDeps = {}
): Promise<ServerIssueSweepResult> {
	const result: ServerIssueSweepResult = {
		checked: 0,
		granted: 0,
		takenBack: 0,
	};
	if (!(deps.token ?? ENV.GITHUB_ISSUES_TOKEN)) {
		return { ...result, off: true };
	}
	const now = deps.now ?? new Date();
	const rows = await serverIssueCandidates(
		new Date(now.getTime() - SERVER_ISSUE_DAYS * DAY_MS)
	);
	const keyOf = (t: CandidateRow) =>
		adminXpKey("server_issue", String(t.github.issue), "grant");
	const grants = new Map(
		(
			await AdminXpEventModel.find(
				{ key: { $in: rows.map(keyOf) } },
				{ key: 1, revokedAt: 1 }
			).lean<{ key: string; revokedAt?: Date | null }[]>()
		).map((g) => [g.key, g])
	);
	// A taken-back issue never pays again (its key is spent).
	const due = turnOf(
		rows.filter((t) => !grants.get(keyOf(t))?.revokedAt),
		now
	);
	for (const ticket of due) {
		if (deps.signal?.aborted) {
			break;
		}
		result.checked += 1;
		// biome-ignore lint/performance/noAwaitInLoops: one GitHub call at a time (rate limits), and the ledger's daily cap counts earlier grants
		const outcome = await settleIssue(deps, ticket, grants.has(keyOf(ticket)));
		if (outcome === "granted") {
			result.granted += 1;
		} else if (outcome === "taken_back") {
			result.takenBack += 1;
		}
	}
	return result;
}
