// Map requests from players (POST /api/servers/maps/requests): the staff
// queue. Mods and up accept, reject (with a note to the player), mark done
// and reopen; the player reads the decision in the request's conversation
// (services/servers/map-request-thread.ts).

import {
	MAP_REQUEST_NOTE_MAX,
	MAP_REQUEST_NOTE_MIN,
	type MapRequestStatus,
	type StaffMapRequestCounts,
} from "@hype/contracts/staff-maps-commands";
import {
	MAP_REQUEST_STATUSES,
	MAP_REQUEST_TYPES,
	MapRequestModel,
	ProfileModel,
} from "@hype/db";
import { pageQuerySchema, pageResult } from "@hype/db/lib/pagination";
import { escapeRegex } from "@hype/db/lib/text";
import { withTransaction } from "@hype/db/lib/tx";
import { type Context, Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	HttpError,
	notFound,
	requireRole,
	validate,
} from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import { logStaffAction } from "../../../services/admin/logs";
import {
	type MapRequestDoc,
	toStaffMapRequestDto,
} from "../../../services/servers/dto";
import {
	mapRequestThreads,
	postMapDecision,
	threadNeedsReply,
	waitingMapRequests,
} from "../../../services/servers/map-request-thread";
import { actorOf } from "../../support/shared";
import { idParam, text } from "./shared";
import { logValue } from "./staff-content";

const requestResponse = z.object({
	createdAt: z.string().nullable(),
	id: z.string(),
	link: z.string(),
	mapName: z.string(),
	needsReply: z.boolean(),
	number: z.number().int().nullable(),
	reason: z.string(),
	requester: z
		.object({ avatar: z.string(), id: z.string(), name: z.string() })
		.nullable(),
	reviewedAt: z.string().nullable(),
	reviewer: z.object({ name: z.string() }).nullable(),
	reviewNote: z.string(),
	status: z.enum(MAP_REQUEST_STATUSES),
	steamId: z.string(),
	type: z.string(),
});

const count = z.number().int().min(0);

const listResponse = z.object({
	counts: z.object({
		accepted: count,
		all: count,
		done: count,
		open: count,
		rejected: count,
	}),
	items: z.array(requestResponse),
	limit: count,
	page: count,
	pages: count,
	total: count,
});

const listQuery = pageQuerySchema.extend({
	/** Part of the map name, any case. */
	q: z.string().trim().max(128).optional(),
	/** By the time the request was sent (the `_id` index serves both). */
	sort: z.enum(["newest", "oldest"]).default("newest"),
	status: z.enum([...MAP_REQUEST_STATUSES, "all"]).optional(),
	type: z.enum([...MAP_REQUEST_TYPES, "all"]).optional(),
});

const reviewSchema = z
	.object({
		/** Shown to the player on their own requests. Required to reject. */
		note: text(MAP_REQUEST_NOTE_MAX).default(""),
		status: z.enum(MAP_REQUEST_STATUSES),
		/** The status this decision started from. */
		was: z.enum(MAP_REQUEST_STATUSES).optional(),
	})
	.refine(
		(v) => v.status !== "rejected" || v.note.length >= MAP_REQUEST_NOTE_MIN,
		{
			message: "Tell the player why the request is rejected",
			path: ["note"],
		}
	);

const MAP_REQUEST_DECIDED = {
	code: "MAP_REQUEST_DECIDED",
	description: "The request no longer has the status in `was`",
	status: 409,
};

const VERB: Record<MapRequestStatus, string> = {
	accepted: "accepted",
	done: "marked done",
	open: "reopened",
	rejected: "rejected",
};

/** Resolve the requester, the reviewer and the conversation of each request. */
async function withPeople(docs: MapRequestDoc[]) {
	const userIds = docs.flatMap((d) =>
		d.reviewedBy ? [d.userId, d.reviewedBy] : [d.userId]
	);
	const [profiles, threads] = await Promise.all([
		ProfileModel.find({ userId: { $in: userIds } })
			.select("userId name avatar")
			.lean(),
		mapRequestThreads(docs),
	]);
	const byUser = new Map(profiles.map((p) => [String(p.userId), p]));
	return docs.map((d) => {
		const requester = byUser.get(String(d.userId));
		const reviewer = d.reviewedBy ? byUser.get(String(d.reviewedBy)) : null;
		const thread = threads.get(String(d.ticketId));
		return toStaffMapRequestDto(d, {
			needsReply: threadNeedsReply(d, thread),
			number: thread?.number ?? null,
			requester: requester
				? {
						avatar: requester.avatar ?? "",
						id: String(d.userId),
						name: requester.name,
					}
				: null,
			reviewer: d.reviewedBy ? { name: reviewer?.name ?? "Staff" } : null,
		});
	});
}

/**
 * The decision, its staff log row and the message to the player: all stored or
 * none, so a mod who gets an error can try again. `tell` is what is left to do
 * once they are stored.
 */
const storeDecision = (
	c: Context<AppEnv>,
	id: string,
	{ note, status, was }: z.infer<typeof reviewSchema>
) =>
	withTransaction(async (session) => {
		const before = await MapRequestModel.findById(id).session(session).lean();
		if (!before) {
			throw notFound("Request not found");
		}
		if (was && before.status !== was) {
			// The answer to this same decision got lost, and the page sent it again.
			if (
				before.status === status &&
				String(before.reviewedBy ?? "") === currentUser(c).id &&
				(before.reviewNote ?? "") === note
			) {
				return { doc: before, tell: null };
			}
			throw new HttpError(
				409,
				MAP_REQUEST_DECIDED.code,
				"Somebody else already decided on this request. Look again before you change it."
			);
		}
		const doc = await MapRequestModel.findByIdAndUpdate(
			id,
			status === "open"
				? {
						$set: { reviewNote: "", status },
						$unset: { reviewedAt: 1, reviewedBy: 1 },
					}
				: {
						$set: {
							reviewedAt: new Date(),
							reviewedBy: currentUser(c).id,
							reviewNote: note,
							status,
						},
					},
			{ returnDocument: "after", session }
		).lean();
		if (!doc) {
			throw notFound("Request not found");
		}
		await logStaffAction(
			staffActorOf(c),
			`${VERB[status]} map request ${doc.mapName} (${doc.type}, by ${doc.steamId}, ${id}) (${before.status} -> ${status})${
				status !== "open" && note ? ` note: ${logValue(note)}` : ""
			}`,
			{ session }
		);
		const tell = await postMapDecision(
			{ actor: actorOf(c), after: doc, before, ticketId: doc.ticketId },
			session
		);
		return { doc, tell };
	});

export const mapRequestRoutes = new Hono<AppEnv>()
	/**
	 * GET /map-requests?status=&type=&q=&sort=&page=&limit=: newest first
	 * unless `sort=oldest`. `counts` are the requests per status under the
	 * same search and type, for the filter chips. Open also has the decided
	 * requests whose player wrote again (`needsReply`).
	 */
	.get(
		"/map-requests",
		describe({
			response: listResponse,
			summary: "Map requests from players, with counts per status",
		}),
		requireRole("mod"),
		validate("query", listQuery),
		async (c) => {
			const { limit, page, q, sort, status, type } = c.req.valid("query");
			// Everything but the status: the counts are per status under it.
			const search = {
				...(q ? { mapName: { $options: "i", $regex: escapeRegex(q) } } : {}),
				...(type && type !== "all" ? { type } : {}),
			};
			const waiting: Record<string, unknown> = {
				...search,
				...(await waitingMapRequests()),
			};
			let filter: Record<string, unknown> = search;
			if (status === "open") {
				filter = waiting;
			} else if (status && status !== "all") {
				filter = { ...search, status };
			}
			const [docs, grouped, open] = await Promise.all([
				MapRequestModel.find(filter)
					.sort({ _id: sort === "oldest" ? 1 : -1 })
					.skip((page - 1) * limit)
					.limit(limit)
					.lean(),
				MapRequestModel.aggregate<{ _id: string; n: number }>([
					{ $match: search },
					{ $group: { _id: "$status", n: { $sum: 1 } } },
				]),
				MapRequestModel.countDocuments(waiting),
			]);
			const counts: StaffMapRequestCounts = {
				accepted: 0,
				all: 0,
				done: 0,
				open: 0,
				rejected: 0,
			};
			for (const row of grouped) {
				if (row._id in counts && row._id !== "all") {
					counts[row._id as MapRequestStatus] = row.n;
					counts.all += row.n;
				}
			}
			counts.open = open;
			const total = counts[status ?? "all"];
			return c.json({
				...pageResult(await withPeople(docs), total, { limit, page }),
				counts,
			});
		}
	)
	/**
	 * PATCH /map-requests/:id { status, note, was }: decide a request.
	 * Reopening (`open`) clears the earlier decision and its note. Another
	 * status than `was` by now: 409, somebody else decided.
	 */
	.patch(
		"/map-requests/:id",
		describe({
			errors: [MAP_REQUEST_DECIDED],
			response: requestResponse,
			summary: "Accept, reject, finish or reopen a map request",
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		validate("json", reviewSchema),
		async (c) => {
			const { doc, tell } = await storeDecision(
				c,
				c.req.valid("param").id,
				c.req.valid("json")
			);
			await tell?.();
			const [dto] = await withPeople([doc]);
			if (!dto) {
				throw notFound("Request not found");
			}
			return c.json(dto);
		}
	);
