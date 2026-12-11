// Map requests from players (POST /api/servers/maps/requests): the staff
// queue. Mods and up accept, reject (with a note to the player), mark done
// and reopen.

import type {
	MapRequestStatus,
	StaffMapRequestCounts,
} from "@hype/contracts/staff-maps-commands";
import {
	MAP_REQUEST_NOTE_MAX,
	MAP_REQUEST_NOTE_MIN,
} from "@hype/contracts/staff-maps-commands";
import {
	MAP_REQUEST_STATUSES,
	MAP_REQUEST_TYPES,
	MapRequestModel,
	ProfileModel,
} from "@hype/db";
import { pageQuerySchema, pageResult } from "@hype/db/lib/pagination";
import { escapeRegex } from "@hype/db/lib/text";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../../lib/http";
import {
	currentUser,
	notFound,
	requireRole,
	validate,
} from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import { logStaffAction } from "../../../services/admin/logs";
import type { MapRequestDoc } from "../../../services/servers/dto";
import { toStaffMapRequestDto } from "../../../services/servers/dto";
import { idParam, text } from "./shared";
import { logValue } from "./staff-content";

const requestResponse = z.object({
	createdAt: z.string().nullable(),
	id: z.string(),
	link: z.string(),
	mapName: z.string(),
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
	})
	.refine(
		(v) => v.status !== "rejected" || v.note.length >= MAP_REQUEST_NOTE_MIN,
		{
			message: "Tell the player why the request is rejected",
			path: ["note"],
		}
	);

const VERB: Record<MapRequestStatus, string> = {
	accepted: "accepted",
	done: "marked done",
	open: "reopened",
	rejected: "rejected",
};

/** Resolve the requester and the reviewer of each request (one profile query). */
async function withPeople(docs: MapRequestDoc[]) {
	const userIds = docs.flatMap((d) =>
		d.reviewedBy ? [d.userId, d.reviewedBy] : [d.userId]
	);
	const profiles = await ProfileModel.find({ userId: { $in: userIds } })
		.select("userId name avatar")
		.lean();
	const byUser = new Map(profiles.map((p) => [String(p.userId), p]));
	return docs.map((d) => {
		const requester = byUser.get(String(d.userId));
		const reviewer = d.reviewedBy ? byUser.get(String(d.reviewedBy)) : null;
		return toStaffMapRequestDto(d, {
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

export const mapRequestRoutes = new Hono<AppEnv>()
	/**
	 * GET /map-requests?status=&type=&q=&sort=&page=&limit=: newest first
	 * unless `sort=oldest`. `counts` are the requests per status under the
	 * same search and type, for the filter chips.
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
			const filter =
				status && status !== "all" ? { ...search, status } : search;
			const [docs, grouped] = await Promise.all([
				MapRequestModel.find(filter)
					.sort({ _id: sort === "oldest" ? 1 : -1 })
					.skip((page - 1) * limit)
					.limit(limit)
					.lean(),
				MapRequestModel.aggregate<{ _id: string; n: number }>([
					{ $match: search },
					{ $group: { _id: "$status", n: { $sum: 1 } } },
				]),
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
			const total = counts[status ?? "all"];
			return c.json({
				...pageResult(await withPeople(docs), total, { limit, page }),
				counts,
			});
		}
	)
	/**
	 * PATCH /map-requests/:id { status, note }: decide a request. Reopening
	 * (`open`) clears the earlier decision and its note.
	 */
	.patch(
		"/map-requests/:id",
		describe({
			response: requestResponse,
			summary: "Accept, reject, finish or reopen a map request",
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		validate("json", reviewSchema),
		async (c) => {
			const user = currentUser(c);
			const { id } = c.req.valid("param");
			const { status, note } = c.req.valid("json");
			const before = await MapRequestModel.findById(id).lean();
			if (!before) {
				throw notFound("Request not found");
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
								reviewedBy: user.id,
								reviewNote: note,
								status,
							},
						},
				{ returnDocument: "after" }
			).lean();
			if (!doc) {
				throw notFound("Request not found");
			}
			await logStaffAction(
				staffActorOf(c),
				`${VERB[status]} map request ${doc.mapName} (${doc.type}, by ${doc.steamId}, ${id}) (${before.status} -> ${status})${
					status !== "open" && note ? ` note: ${logValue(note)}` : ""
				}`
			);
			const [dto] = await withPeople([doc]);
			if (!dto) {
				throw notFound("Request not found");
			}
			return c.json(dto);
		}
	);
