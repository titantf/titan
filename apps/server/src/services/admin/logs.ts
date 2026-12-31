// Staff action audit log (legacy `serverlogs`) + moderation follow-up workflow
// (legacy load_activities.php, update_followup.php, submit_followup.php and
// external/admin/_list_activity.php, _followup_update.php, _followup_submit.php).
import { AsyncLocalStorage } from "node:async_hooks";

import {
	FOLLOWUP_MAX_LENGTH,
	type ReviewAction,
	type ServerLogRow,
} from "@hype/contracts/admin";
import { plainPlayerName, stripNameTags } from "@hype/contracts/colour-codes";
import type {
	StaffContentKind,
	StaffThreadPatch,
} from "@hype/contracts/staff-content";
import {
	type mongoose,
	NotificationModel,
	ServerLogModel,
	type ServerLogStatus,
} from "@hype/db";
import { unescapeLegacyQuotes } from "@hype/db/lib/legacy-text";
import { escapeRegex } from "@hype/db/lib/text";
import { withTransaction } from "@hype/db/lib/tx";

import { AdminError } from "./errors";

type Id = string | mongoose.Types.ObjectId;

/** Activity window: legacy showed the last 7 days (604800 s). */
export const ACTIVITY_WINDOW_MS = 604_800 * 1000;

/** Legacy excluded map-rating logs (`log LIKE '%<> rated%'`) from the follow-up queue. */
export const RATED_LOG = /<> rated/;

export interface StaffActor {
	id: Id;
	name: string;
	steamId?: string | null;
}

/** Who a log line names: `id` is null for a change made on the server itself. */
export type LogActor = Omit<StaffActor, "id"> & { id: Id | null };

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

/** A server that got another map pool or template; null is none. */
export interface ServerMove {
	after: string | null;
	before: string | null;
	serverId: string;
}
export type MoveKind = "map-pool-servers" | "template-servers";
/** Which servers have a map pool or template (../servers/server-moves, #690). */
export interface MoveUndo {
	/** The map pool or template whose page the change was made on. */
	id: string;
	kind: MoveKind;
	servers: ServerMove[];
}

/** How an action is taken back from the staff log (./log-undo.ts, #498). */
export type LogUndo =
	| { key: string; kind: "access"; role: string }
	| { enabled: boolean; key: string; kind: "flag" }
	| { content: StaffContentKind; id: string; kind: "content" }
	| {
			id: string;
			kind: "ip-ban" | "reply" | "shadow-ban" | "thread" | "trade-ban";
	  }
	| { id: string; kind: "thread-update"; patch: StaffThreadPatch }
	| MoveUndo;

/**
 * What the action changed ("post:<id>"). An older entry with the same target
 * can no longer be undone, so a restore names its target too. `undo` only
 * when there is a safe way back.
 */
export interface LogTarget {
	target: string;
	undo?: LogUndo;
}

/**
 * Append a staff action to the audit log (legacy rows written by titanium.php,
 * rcon.php, …). Message format mirrors legacy: `"<name> <<steamid>><>" <action>`.
 * Other packages may import this to log their staff tools.
 */
export async function logStaffAction(
	actor: LogActor,
	action: string,
	{
		hostname = "Website",
		on,
		session,
	}: {
		hostname?: string;
		on?: LogTarget;
		session?: mongoose.ClientSession;
	} = {}
) {
	const steamId = actor.steamId ?? "";
	const [doc] = await ServerLogModel.create(
		[
			{
				actorId: actor.id ?? undefined,
				hostname,
				message: `"${actor.name} <${steamId}><>" ${action}`,
				name: actor.name,
				status: "optional",
				steamId,
				...on,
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

/** Read by the log browser only, for its Undo button. */
const UNDO_FIELDS = {
	target: 1,
	undo: 1,
	undoneAt: 1,
	undoneBy: 1,
} as const;

/** Rows of one list: what waits and what is done each have their own limit. */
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
		explanation: unescapeLegacyQuotes(r.explanation ?? ""),
		hostname: r.hostname ?? "",
		id,
		...(typeof r.legacyId === "number" ? { legacyId: r.legacyId } : {}),
		message: stripNameTags(unescapeLegacyQuotes(r.message ?? "")),
		name: plainPlayerName(r.name),
		...(r.reviewedAt ? { reviewedAt: isoOrUndefined(r.reviewedAt) } : {}),
		status: (r.status ?? "none") as ServerLogStatus,
		steamId: r.steamId ?? "",
	};
}

/** What the team list calls waiting: asked for, or sent in and not reviewed. */
const REVIEW_WAITING: ServerLogStatus[] = ["required", "submitted"];

/** A follow-up the staff member still has to write, or write again. */
export const ACTION_REQUIRED: ServerLogStatus[] = [
	"required",
	"rejected",
	"not_accepted",
];

/**
 * The logs in a `waiting` status, however old, and the others of the last
 * 7 days. Two queries: a busy week never hides what waits (#4263). `openOnly`
 * narrows the waiting ones further.
 */
async function activityRows(
	filter: Record<string, unknown>,
	waiting: readonly ServerLogStatus[],
	now: Date,
	openOnly: Record<string, unknown> = {}
) {
	const [open, past] = await Promise.all([
		ServerLogModel.find(
			{ ...filter, ...openOnly, status: { $in: [...waiting] } },
			LIST_FIELDS
		)
			.sort({ _id: -1 })
			.limit(MAX_ROWS)
			.lean(),
		ServerLogModel.find(
			{
				...filter,
				createdAt: { $gte: since(now) },
				status: { $nin: [...waiting] },
			},
			LIST_FIELDS
		)
			.sort({ createdAt: -1 })
			.limit(MAX_ROWS)
			.lean(),
	]);
	open.sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
	return [...open, ...past];
}

/**
 * The entry a link names (#3323), when the list does not reach it: it is older
 * than the window or past the last row. Only one of `actorId`, when given.
 */
function missingEntry(
	rows: readonly { _id: Id }[],
	entry: string | undefined,
	actorId?: Id
) {
	if (!entry || rows.some((r) => String(r._id) === entry.toLowerCase())) {
		return [];
	}
	const filter: Record<string, unknown> = {
		_id: entry,
		...(actorId ? { actorId } : {}),
	};
	return ServerLogModel.find(filter, LIST_FIELDS).lean();
}

/**
 * Root ("Team Activity") view: the follow-up queue (required/submitted of any
 * age, excluding map ratings) and every other log of the last 7 days.
 * `entry` is in it however old it is.
 */
export async function listTeamActivity(entry?: string, now = new Date()) {
	const rows = await activityRows({}, REVIEW_WAITING, now, {
		message: { $not: RATED_LOG },
	});
	rows.push(...(await missingEntry(rows, entry)));
	const waits = (r: { status?: string | null }) =>
		REVIEW_WAITING.includes(r.status as ServerLogStatus);
	const queue = rows.filter((r) => waits(r) && !RATED_LOG.test(r.message));
	const past = rows.filter((r) => !waits(r));
	return { past: past.map(toServerLogDto), queue: queue.map(toServerLogDto) };
}

/**
 * Staff ("My Activity") view: "action required" (own logs marked required,
 * rejected or not accepted, of any age) and "past" (every other own log of the
 * last 7 days). `entry`, when it is their own, is in it however old it is.
 */
export async function listMyActivity(
	actorId: Id,
	entry?: string,
	now = new Date()
) {
	const rows = await activityRows({ actorId }, ACTION_REQUIRED, now);
	rows.push(...(await missingEntry(rows, entry, actorId)));
	return {
		actionRequired: rows
			.filter((r) => ACTION_REQUIRED.includes(r.status as ServerLogStatus))
			.map(toServerLogDto),
		past: rows
			.filter((r) => !ACTION_REQUIRED.includes(r.status as ServerLogStatus))
			.map(toServerLogDto),
	};
}

interface ReviewStep {
	/** The answer when the log is not in a `from` status. */
	conflict: string;
	from: ServerLogStatus | { $ne: ServerLogStatus };
	/** The notice to the staff member who did the action. */
	message: string;
	title: string;
	to: ServerLogStatus;
}

const REVIEW: Record<ReviewAction, ReviewStep> = {
	accept: {
		conflict: "Only submitted follow ups can be accepted",
		from: "submitted",
		message:
			"Your follow up was accepted. You don't need to do anything else for this action.",
		title: "Moderation Activity — Accepted",
		to: "accepted",
	},
	reject: {
		conflict: "Only submitted follow ups can be rejected",
		from: "submitted",
		message:
			"Your previous follow up submission was rejected. A subsequent follow up has been requested for an action you performed in the last 7 days. You must briefly describe what happened and why you took this action.",
		title: "Moderation Activity — Rejected",
		to: "rejected",
	},
	request: {
		conflict: "A follow up was already requested for this log",
		from: { $ne: "required" },
		message:
			"A follow up has been requested for an action you performed in the last 7 days. You must briefly describe what happened and why you took this action.",
		title: "Moderation Activity — Action Required",
		to: "required",
	},
};

/** The address of one entry in "My activity" on the staff home (#3323). */
const myEntryPath = (logId: Id) => `/admin?activity=mine&entry=${logId}`;

/**
 * Root reviews a log: `request` (→ required; allowed from any status except
 * required), `accept` (submitted → accepted) or `reject` (submitted →
 * rejected). An entry without a staff account cannot be asked for: nobody
 * could answer it. The owner is notified only when the transition actually happened
 * (legacy notified even on failure).
 */
export function reviewFollowup(
	logId: Id,
	action: ReviewAction,
	reviewerId: Id
) {
	const step = REVIEW[action];
	return withTransaction(async (session) => {
		const filter: Record<string, unknown> = {
			_id: logId,
			status: step.from,
			...(action === "request" ? { actorId: { $ne: null } } : {}),
		};
		const updated = await ServerLogModel.findOneAndUpdate(
			filter,
			{
				$set: {
					reviewedAt: new Date(),
					reviewedBy: reviewerId,
					status: step.to,
				},
			},
			{ returnDocument: "after", session }
		).lean();
		if (!updated) {
			const log = await ServerLogModel.findById(logId, { actorId: 1 })
				.session(session)
				.lean();
			if (!log) {
				throw new AdminError(404, "NOT_FOUND", "Log not found");
			}
			if (action === "request" && !log.actorId) {
				throw new AdminError(
					409,
					"NO_STAFF_MEMBER",
					"Nobody can answer this entry: no staff member is linked to it."
				);
			}
			throw new AdminError(409, "INVALID_STATUS", step.conflict);
		}
		if (updated.actorId) {
			await NotificationModel.create(
				[
					{
						category: "system",
						message: step.message,
						payload: {
							href: myEntryPath(updated._id),
							logId: String(updated._id),
						},
						recipientId: updated.actorId,
						title: step.title,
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
 * rejected (legacy silently ignored them). An accepted one is closed: it only
 * opens again when root requests a new follow up.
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
		{ _id: logId, actorId, status: { $ne: "accepted" } },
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
		if (await ServerLogModel.exists({ _id: logId, actorId })) {
			throw new AdminError(
				409,
				"INVALID_STATUS",
				"This follow up was already accepted"
			);
		}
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
	/** Oldest first instead of newest first (keyset on _id either way). */
	oldestFirst?: boolean;
	q?: string;
	status?: ServerLogStatus;
}

/** Full server log browser (newest first unless asked, keyset on _id). */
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
	return await ServerLogModel.find(filter, { ...LIST_FIELDS, ...UNDO_FIELDS })
		.sort({ _id: input.oldestFirst ? 1 : -1 })
		.limit(input.limit + 1)
		.lean();
}

/** Distinct hostnames (filter dropdown). */
export async function listLogHostnames(): Promise<string[]> {
	const values = await ServerLogModel.distinct("hostname");
	return (values as string[]).filter(Boolean).sort();
}
