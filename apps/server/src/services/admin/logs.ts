// Staff action audit log (legacy `serverlogs`) + moderation follow-up workflow
// (legacy load_activities.php, update_followup.php, submit_followup.php and
// external/admin/_list_activity.php, _followup_update.php, _followup_submit.php).
import { AsyncLocalStorage } from "node:async_hooks";
import type { ServerLogRow } from "@hype/contracts/admin";
import { FOLLOWUP_MAX_LENGTH } from "@hype/contracts/admin";
import type { mongoose, ServerLogStatus } from "@hype/db";
import { NotificationModel, ServerLogModel } from "@hype/db";
import { escapeRegex } from "@hype/db/lib/text";
import { withTransaction } from "@hype/db/lib/tx";

import { AdminError } from "./errors";

type Id = string | mongoose.Types.ObjectId;

/** Activity window: legacy showed the last 7 days (604800 s). */
export const ACTIVITY_WINDOW_MS = 604_800 * 1000;

/** Legacy excluded map-rating logs (`log LIKE '%<> rated%'`) from the follow-up queue. */
const RATED_LOG = /<> rated/u;

export interface StaffActor {
	id: Id;
	name: string;
	steamId?: string | null;
}

/**
 * Per-request record of the staff actions written by `logStaffAction`. The
 * staff audit trail middleware (`lib/staff-audit.ts`) opens a scope around
 * every staff mutation; when the handler logged nothing it writes a generic
 * row itself, so no staff mutation is missing from `/admin/logs`.
 */
export interface StaffAuditScope {
	actions: string[];
}

export const staffAuditScope = new AsyncLocalStorage<StaffAuditScope>();

/**
 * Append a staff action to the audit log (legacy rows written by titanium.php,
 * rcon.php, …). Message format mirrors legacy: `"<name> <<steamid>><>" <action>`.
 * Other packages may import this to log their staff tools.
 */
export async function logStaffAction(
	actor: StaffActor,
	action: string,
	{
		hostname = "Website",
		session,
	}: { hostname?: string; session?: mongoose.ClientSession } = {}
) {
	const steamId = actor.steamId ?? "";
	const [doc] = await ServerLogModel.create(
		[
			{
				actorId: actor.id,
				hostname,
				message: `"${actor.name} <${steamId}><>" ${action}`,
				name: actor.name,
				status: "optional",
				steamId,
			},
		],
		{ session }
	);
	staffAuditScope.getStore()?.actions.push(action);
	return doc;
}

const since = (now: Date) => new Date(now.getTime() - ACTIVITY_WINDOW_MS);

const LIST_FIELDS = {
	actorId: 1,
	createdAt: 1,
	explainedAt: 1,
	explanation: 1,
	hostname: 1,
	legacyId: 1,
	message: 1,
	name: 1,
	reviewedAt: 1,
	status: 1,
	steamId: 1,
} as const;

const MAX_ROWS = 500;

interface ServerLogDoc {
	_id: Id;
	actorId?: Id | null;
	createdAt?: Date | null;
	explainedAt?: Date | null;
	explanation?: string | null;
	hostname?: string | null;
	legacyId?: number | null;
	message?: string | null;
	name?: string | null;
	reviewedAt?: Date | null;
	status?: string | null;
	steamId?: string | null;
}

const isoOrUndefined = (d: Date | null | undefined) =>
	d ? new Date(d).toISOString() : undefined;

/** Explicit `ServerLogRow` (`id`; `_id` is a deprecated alias until 2027-01-31). */
export function toServerLogDto(r: ServerLogDoc): ServerLogRow {
	const id = String(r._id);
	return {
		_id: id,
		...(r.actorId ? { actorId: String(r.actorId) } : {}),
		createdAt: isoOrUndefined(r.createdAt) ?? "",
		...(r.explainedAt ? { explainedAt: isoOrUndefined(r.explainedAt) } : {}),
		explanation: r.explanation ?? "",
		hostname: r.hostname ?? "",
		id,
		...(typeof r.legacyId === "number" ? { legacyId: r.legacyId } : {}),
		message: r.message ?? "",
		name: r.name ?? "",
		...(r.reviewedAt ? { reviewedAt: isoOrUndefined(r.reviewedAt) } : {}),
		status: (r.status ?? "none") as ServerLogStatus,
		steamId: r.steamId ?? "",
	};
}

/**
 * Root ("Team Activity") view: every log of the last 7 days split into the
 * follow-up queue (required/submitted, excluding map ratings) and the rest.
 */
export async function listTeamActivity(now = new Date()) {
	const rows = await ServerLogModel.find(
		{ createdAt: { $gte: since(now) } },
		LIST_FIELDS
	)
		.sort({ createdAt: -1 })
		.limit(MAX_ROWS)
		.lean();
	const queue = rows.filter(
		(r) =>
			(r.status === "required" || r.status === "submitted") &&
			!RATED_LOG.test(r.message)
	);
	const past = rows.filter(
		(r) => r.status !== "required" && r.status !== "submitted"
	);
	return { past: past.map(toServerLogDto), queue: queue.map(toServerLogDto) };
}

const ACTION_REQUIRED: ServerLogStatus[] = [
	"required",
	"rejected",
	"not_accepted",
];

/**
 * Staff ("My Activity") view: own logs from the last 7 days plus any older
 * log still marked required / not accepted. Split into "action required"
 * (required, rejected, not accepted) and "past" (everything else).
 */
export async function listMyActivity(actorId: Id, now = new Date()) {
	const rows = await ServerLogModel.find(
		{
			$or: [
				{ createdAt: { $gte: since(now) } },
				{ status: { $in: ["required", "not_accepted"] } },
			],
			actorId,
		},
		LIST_FIELDS
	)
		.sort({ createdAt: -1 })
		.limit(MAX_ROWS)
		.lean();
	return {
		actionRequired: rows
			.filter((r) => ACTION_REQUIRED.includes(r.status as ServerLogStatus))
			.map(toServerLogDto),
		past: rows
			.filter((r) => !ACTION_REQUIRED.includes(r.status as ServerLogStatus))
			.map(toServerLogDto),
	};
}

const NOTIFY = {
	reject: {
		message:
			"Your previous follow up submission was rejected. A subsequent follow up has been requested for an action you performed in the last 7 days. You must briefly describe what happened and why you took this action.",
		title: "Moderation Activity — Rejected",
	},
	request: {
		message:
			"A follow up has been requested for an action you performed in the last 7 days. You must briefly describe what happened and why you took this action.",
		title: "Moderation Activity — Action Required",
	},
} as const;

/**
 * Root reviews a log: `request` (→ required; allowed from any status except
 * required) or `reject` (submitted → rejected). The owner is notified only
 * when the transition actually happened (legacy notified even on failure).
 */
export function reviewFollowup(
	logId: Id,
	action: "request" | "reject",
	reviewerId: Id
) {
	return withTransaction(async (session) => {
		const filter: Record<string, unknown> =
			action === "request"
				? { _id: logId, status: { $ne: "required" } }
				: { _id: logId, status: "submitted" };
		const updated = await ServerLogModel.findOneAndUpdate(
			filter,
			{
				$set: {
					reviewedAt: new Date(),
					reviewedBy: reviewerId,
					status: action === "request" ? "required" : "rejected",
				},
			},
			{ returnDocument: "after", session }
		).lean();
		if (!updated) {
			const exists = await ServerLogModel.exists({ _id: logId }).session(
				session
			);
			if (!exists) {
				throw new AdminError(404, "NOT_FOUND", "Log not found");
			}
			throw new AdminError(
				409,
				"INVALID_STATUS",
				action === "request"
					? "A follow up was already requested for this log"
					: "Only submitted follow ups can be rejected"
			);
		}
		if (updated.actorId) {
			await NotificationModel.create(
				[
					{
						category: "system",
						message: NOTIFY[action].message,
						payload: { href: "/admin", logId: String(updated._id) },
						recipientId: updated.actorId,
						title: NOTIFY[action].title,
						type: `admin.followup.${action}`,
					},
				],
				{ session }
			);
		}
		return toServerLogDto(updated);
	});
}

/**
 * Staff explains one of their OWN logs (→ submitted). Empty explanations are
 * rejected (legacy silently ignored them).
 */
export async function submitFollowup(
	logId: Id,
	actorId: Id,
	explanation: string
) {
	const text = explanation.trim().slice(0, FOLLOWUP_MAX_LENGTH);
	if (!text) {
		throw new AdminError(400, "EMPTY_EXPLANATION", "Explanation is required");
	}
	const updated = await ServerLogModel.findOneAndUpdate(
		{ _id: logId, actorId },
		{
			$set: {
				explainedAt: new Date(),
				explanation: text,
				status: "submitted",
			},
		},
		{ returnDocument: "after" }
	).lean();
	if (!updated) {
		// Same answer for "missing" and "not yours" (no existence oracle).
		throw new AdminError(404, "NOT_FOUND", "Log not found");
	}
	return toServerLogDto(updated);
}

export interface LogSearch {
	actorId?: Id;
	before?: Date;
	hostname?: string;
	limit: number;
	q?: string;
	status?: ServerLogStatus;
}

/** Full server log browser (newest first, keyset on createdAt/_id). */
export async function searchLogs(input: LogSearch, cursorFilter = {}) {
	const filter: Record<string, unknown> = { ...cursorFilter };
	if (input.actorId) {
		filter.actorId = input.actorId;
	}
	if (input.hostname) {
		filter.hostname = input.hostname;
	}
	if (input.status) {
		filter.status = input.status;
	}
	if (input.q) {
		filter.message = { $options: "i", $regex: escapeRegex(input.q) };
	}
	return await ServerLogModel.find(filter, LIST_FIELDS)
		.sort({ _id: -1 })
		.limit(input.limit + 1)
		.lean();
}

/** Distinct hostnames (filter dropdown). */
export async function listLogHostnames(): Promise<string[]> {
	const values = await ServerLogModel.distinct("hostname");
	return (values as string[]).filter(Boolean).sort();
}
