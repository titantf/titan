// Admin XP backfill sources for website work (#1202, ./backfill.ts): closed
// tickets and report approvals, gallery decisions, and staff removals (and
// the restores that took them back). Hosted events, server issues and ban
// appeals without a case are in ./backfill-work.ts. Every step uses the live
// hook's ledger key (./hooks-site.ts). Staff are found by user id, else by
// SteamID (legacy rows were imported before many staff had an account).
//
// Tickets keep no closer, so a closed ticket pays the staff member whose
// reply is its last word (the live "answered" rule), at that reply; a report
// closed without one pays its assignee. Approvals, "show it again" and
// reversed approvals come from the staff log. Removals still removed pay
// their `deletedById`; removals that were restored since are only in the
// staff log (removed, then restored), so they pay and are taken back there.
import {
	ForumCommentModel,
	ForumThreadModel,
	GallerySubmissionModel,
	GuestbookPostModel,
	mongoose,
	PostModel,
	ReplyModel,
	ServerLogModel,
	SupportReplyModel,
	SupportTicketModel,
	TICKET_STATUS,
} from "@hype/db";
import { isSteamId64 } from "@hype/db/lib/steamid";

import { categoryGroup } from "../support/categories";
import {
	type BackfillCollector,
	type BackfillCtx,
	type BackfillStep,
	grantStep,
	isStaffId,
	sinceFilter,
	staffIdOf,
	takeBackStep,
} from "./backfill";
import {
	REMOVAL_KINDS,
	type RemovalKind,
	removalId,
	ticketHasOutcome,
} from "./hooks-site";

type ObjectId = mongoose.Types.ObjectId;

const BATCH = 500;

const staffOids = (ctx: BackfillCtx) =>
	[...ctx.staff.keys()].map((id) => new mongoose.Types.ObjectId(id));

export interface TicketRow {
	_id: ObjectId;
	assigneeId?: ObjectId | null;
	category: string;
	number: number;
	ref?: { type?: string | null } | null;
	steamId?: string | null;
	updatedAt: Date;
	userId: ObjectId;
}

export const TICKET_FIELDS = {
	assigneeId: 1,
	category: 1,
	number: 1,
	ref: 1,
	steamId: 1,
	updatedAt: 1,
	userId: 1,
} as const;

const reportGrant = (t: TicketRow, staffId: unknown, at: Date) =>
	grantStep({
		at,
		reason: `closed ticket #${t.number} (${t.category || "report"})`,
		source: "report",
		sourceId: String(t.number),
		target: { steamId: t.steamId ?? null, userId: t.userId },
		userId: String(staffId),
	});

export interface LastReply {
	_id: ObjectId;
	at: Date;
	staff: boolean;
	steamId?: string | null;
	userId: ObjectId;
}

/** The last reply of each ticket. */
export async function lastReplies(
	ids: ObjectId[]
): Promise<Map<string, LastReply>> {
	const rows = await SupportReplyModel.aggregate<LastReply>([
		{ $match: { ticketId: { $in: ids } } },
		{ $sort: { ticketId: 1, createdAt: 1 } },
		{
			$group: {
				_id: "$ticketId",
				at: { $last: "$createdAt" },
				staff: { $last: "$staff" },
				steamId: { $last: "$steamId" },
				userId: { $last: "$userId" },
			},
		},
	]);
	return new Map(rows.map((r) => [String(r._id), r]));
}

/** Closed tickets: the staff reply that is the last word, else the assignee of a report. */
async function closedTicketSteps(ctx: BackfillCtx): Promise<BackfillStep[]> {
	const tickets = (
		await SupportTicketModel.find(
			{ status: TICKET_STATUS.closed, ...sinceFilter(ctx, "updatedAt") },
			TICKET_FIELDS
		).lean<TicketRow[]>()
	).filter((t) => categoryGroup(t.category ?? "") !== "bans");
	const steps: BackfillStep[] = [];
	for (let at = 0; at < tickets.length; at += BATCH) {
		const batch = tickets.slice(at, at + BATCH);
		// biome-ignore lint/performance/noAwaitInLoops: one batch at a time keeps the load flat
		const last = await lastReplies(batch.map((t) => t._id));
		for (const t of batch) {
			const reply = last.get(String(t._id));
			// Legacy replies may point at an account made later (or none): the SteamID decides.
			const by = reply?.staff
				? staffIdOf(ctx, reply.userId, reply.steamId)
				: null;
			if (reply && by) {
				steps.push(reportGrant(t, by, reply.at));
			} else if (ticketHasOutcome(t, false) && isStaffId(ctx, t.assigneeId)) {
				steps.push(reportGrant(t, t.assigneeId, t.updatedAt));
			}
		}
	}
	return steps;
}

interface LogRow {
	actorId?: ObjectId | null;
	createdAt: Date;
	message: string;
	steamId?: string | null;
}

const NOUN_KIND = new Map<string, RemovalKind>(
	Object.entries(REMOVAL_KINDS).map(([kind, noun]) => [
		noun,
		kind as RemovalKind,
	])
);
const STAFF_LOG_NOUNS = [...NOUN_KIND.keys()]
	.filter((noun) => noun !== REMOVAL_KINDS.event_comment)
	.join("|");
const REMOVAL_LINE = new RegExp(
	`" (removed|deleted|restored) (${STAFF_LOG_NOUNS}) ([0-9a-f]{24}) by "([^"]*)"`
);
const OBJECT_ID = /^[0-9a-f]{24}$/i;
const APPROVED_LINE = /" approved report ticket #(\d+)/;
const REVERSED_LINE = /" reversed the approval of report ticket #(\d+)/;
const SHOWN_LINE = /" showed reported .+ again \(report ticket #(\d+)\)/;

const logLines = new WeakMap<BackfillCtx, Promise<LogRow[]>>();

/** Website staff log lines about removals and report decisions (read once a run). */
function staffLogLines(ctx: BackfillCtx): Promise<LogRow[]> {
	const read = logLines.get(ctx) ?? readStaffLogLines(ctx);
	logLines.set(ctx, read);
	return read;
}

async function readStaffLogLines(ctx: BackfillCtx): Promise<LogRow[]> {
	return await ServerLogModel.find(
		{
			hostname: "Website",
			message: {
				$regex: `" (?:(?:removed|deleted|restored) (?:${STAFF_LOG_NOUNS}) [0-9a-f]{24} by "|approved report ticket #|reversed the approval of report ticket #|showed reported .+ again \\(report ticket #)`,
			},
			...sinceFilter(ctx, "createdAt"),
		},
		{ actorId: 1, createdAt: 1, message: 1, steamId: 1 }
	)
		.sort({ createdAt: 1 })
		.lean<LogRow[]>();
}

/** Report approvals, "show it again" closes and reversed approvals. */
async function reportLogSteps(
	ctx: BackfillCtx,
	lines: LogRow[]
): Promise<BackfillStep[]> {
	const parsed = lines.flatMap((line) => {
		const grant =
			APPROVED_LINE.exec(line.message) ?? SHOWN_LINE.exec(line.message);
		const reversed = REVERSED_LINE.exec(line.message);
		const number = Number((grant ?? reversed)?.[1]);
		return Number.isSafeInteger(number)
			? [{ grant: Boolean(grant), line, number }]
			: [];
	});
	const tickets = new Map(
		(
			await SupportTicketModel.find(
				{ number: { $in: [...new Set(parsed.map((p) => p.number))] } },
				TICKET_FIELDS
			).lean<TicketRow[]>()
		).map((t) => [t.number, t])
	);
	return parsed.flatMap(({ grant, line, number }) => {
		const t = tickets.get(number);
		if (!grant) {
			return [
				takeBackStep({
					at: line.createdAt,
					reason: `report approval reversed (ticket #${number})`,
					source: "report",
					sourceId: String(number),
				}),
			];
		}
		const by = staffIdOf(ctx, line.actorId, line.steamId);
		return t && by && ticketHasOutcome(t, false)
			? [reportGrant(t, by, line.createdAt)]
			: [];
	});
}

/** The target of a staff log author label: a SteamID64 or a user id. */
function labelTarget(label: string) {
	if (isSteamId64(label)) {
		return { steamId: label, userId: null };
	}
	return OBJECT_ID.test(label)
		? { steamId: null, userId: label }
		: { steamId: null, userId: null };
}

/** Removals and restores from the staff log. */
function removalLogSteps(ctx: BackfillCtx, lines: LogRow[]): BackfillStep[] {
	return lines.flatMap((line) => {
		const [, verb, noun, id, label = ""] =
			REMOVAL_LINE.exec(line.message) ?? [];
		const kind = noun ? NOUN_KIND.get(noun) : undefined;
		if (!(kind && id)) {
			return [];
		}
		if (verb === "restored") {
			return [
				takeBackStep({
					at: line.createdAt,
					reason: `${REMOVAL_KINDS[kind]} restored`,
					source: "removal",
					sourceId: removalId(kind, id),
				}),
			];
		}
		const by = staffIdOf(ctx, line.actorId, line.steamId);
		return by
			? [
					grantStep({
						at: line.createdAt,
						reason: `removed ${REMOVAL_KINDS[kind]} ${id} by "${label}"`,
						source: "removal",
						sourceId: removalId(kind, id),
						target: labelTarget(label),
						userId: String(line.actorId),
					}),
				]
			: [];
	});
}

type Collection = mongoose.mongo.Collection;

/** Content still removed by staff (deleted = 2), with who removed it. */
const REMOVED_CONTENT: readonly {
	collection: () => Collection;
	/** Which rows of a shared collection are of this kind. */
	filter?: Record<string, unknown>;
	kind: RemovalKind;
	steamField: string;
}[] = [
	{
		collection: () => PostModel.collection,
		// Replies (#1416) and guestbook posts (#1552) are rows of the same collection.
		filter: { guestbookOfId: null, postId: null },
		kind: "post",
		steamField: "authorSteamId",
	},
	{
		collection: () => ReplyModel.collection,
		filter: { postId: { $ne: null } },
		kind: "comment",
		steamField: "authorSteamId",
	},
	{
		collection: () => GuestbookPostModel.collection,
		filter: { guestbookOfId: { $ne: null }, postId: null },
		kind: "wall",
		steamField: "authorSteamId",
	},
	{
		collection: () => ForumThreadModel.collection,
		kind: "forum_thread",
		steamField: "steamId",
	},
	{
		collection: () => ForumCommentModel.collection,
		kind: "forum_comment",
		steamField: "steamId",
	},
];

async function removedContentSteps(ctx: BackfillCtx): Promise<BackfillStep[]> {
	const staff = staffOids(ctx);
	const lists = await Promise.all(
		REMOVED_CONTENT.map(async ({ collection, filter, kind, steamField }) => {
			const rows = await collection()
				.find(
					{ ...filter, deleted: 2, deletedById: { $in: staff } },
					{
						projection: {
							authorId: 1,
							createdAt: 1,
							deletedAt: 1,
							deletedById: 1,
							[steamField]: 1,
						},
					}
				)
				.toArray();
			return rows.map((row) => {
				const steamId = (row[steamField] as string | undefined) ?? null;
				const authorId = row.authorId ? String(row.authorId) : null;
				const at = (row.deletedAt ?? row.createdAt) as Date;
				return grantStep({
					at,
					reason: `removed ${REMOVAL_KINDS[kind]} ${String(row._id)} by "${steamId || authorId || "system"}"`,
					source: "removal",
					sourceId: removalId(kind, String(row._id)),
					target: { steamId, userId: authorId },
					userId: String(row.deletedById),
				});
			});
		})
	);
	return lists.flat();
}

/** Tickets and reports (source `report`). */
export const collectReports: BackfillCollector = async (ctx) => {
	const [closed, lines] = await Promise.all([
		closedTicketSteps(ctx),
		staffLogLines(ctx),
	]);
	return [...closed, ...(await reportLogSteps(ctx, lines))];
};

/** Staff removals (source `removal`), restores included. */
export const collectRemovals: BackfillCollector = async (ctx) => {
	const [removed, lines] = await Promise.all([
		removedContentSteps(ctx),
		staffLogLines(ctx),
	]);
	return [...removed, ...removalLogSteps(ctx, lines)];
};

/** Decided screenshot submissions (source `gallery`). */
export const collectGallery: BackfillCollector = async (ctx) => {
	const rows = await GallerySubmissionModel.find(
		{
			decidedById: { $in: staffOids(ctx) },
			status: { $in: ["accepted", "rejected"] },
			...sinceFilter(ctx, "createdAt"),
		},
		{
			createdAt: 1,
			decidedAt: 1,
			decidedById: 1,
			status: 1,
			steamId: 1,
			userId: 1,
		}
	).lean<
		{
			_id: ObjectId;
			createdAt: Date;
			decidedAt?: Date | null;
			decidedById: ObjectId;
			status: "accepted" | "rejected";
			steamId?: string | null;
			userId: ObjectId;
		}[]
	>();
	return rows.map((row) =>
		grantStep({
			at: row.decidedAt ?? row.createdAt,
			reason: `${row.status} screenshot submission ${String(row._id)}`,
			source: "gallery",
			sourceId: String(row._id),
			target: { steamId: row.steamId ?? null, userId: row.userId },
			userId: row.decidedById,
		})
	);
};

export const SITE_COLLECTORS: readonly BackfillCollector[] = [
	collectReports,
	collectGallery,
	collectRemovals,
];
