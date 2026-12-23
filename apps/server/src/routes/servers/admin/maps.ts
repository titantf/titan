// Map library (legacy addmaps.php, `newmaps`): the staff side of the public
// GET /api/servers/maps list. Admins and up add, rename, set a thumbnail and
// delete; a map name is in the library once, whatever its case.

import {
	mapNextUpdateBodySchema,
	mapNextUpdateSchema,
} from "@hype/contracts/maps";
import {
	type MapFeedbackPage,
	mapFeedbackPageSchema,
	mapFeedbackQuerySchema,
} from "@hype/contracts/maps-admin";
import {
	MAP_NAME_RE,
	parseMapNames,
} from "@hype/contracts/staff-maps-commands";
import { NewMapModel } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	badRequest,
	HttpError,
	notFound,
	requireRole,
	validate,
} from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import { logStaffAction } from "../../../services/admin/logs";
import { listFeedback } from "../../../services/maps/feedback";
import { setNextMapUpdate } from "../../../services/maps/next-update";
import { toStaffMapDto } from "../../../services/servers/dto";
import { idParam } from "./shared";
import {
	bulkAddResponse,
	IGNORE_CASE,
	logChanges,
	logNames,
	okResponse,
} from "./staff-content";

const MAP_NAME_HINT = "Map names may only contain letters, digits, _ . -";

const mapResponse = z.object({
	addedAt: z.string().nullable(),
	id: z.string(),
	map: z.string(),
	thumbnailUrl: z.string(),
});

const MAP_NAME_TAKEN = {
	code: "MAP_NAME_TAKEN",
	description: "Another map of the library has this name (case is ignored)",
	status: 409,
};

const mapPatchSchema = z
	.object({
		map: z.string().trim().regex(MAP_NAME_RE, MAP_NAME_HINT).optional(),
		thumbnailUrl: z
			.union([z.url({ protocol: /^https$/ }).max(500), z.literal("")])
			.optional(),
	})
	.refine((v) => v.map !== undefined || v.thumbnailUrl !== undefined, {
		message: "Give a map name or a thumbnail URL",
	});

export const mapRoutes = new Hono<AppEnv>()
	/** GET /maps/feedback?map=: what players sent with !feedback (#421). */
	.get(
		"/maps/feedback",
		describe({
			errors: [{ code: "INVALID_CURSOR", status: 400 }],
			response: mapFeedbackPageSchema,
			summary: "What players wrote about a map with !feedback, newest first",
		}),
		requireRole("mod"),
		validate("query", mapFeedbackQuerySchema),
		async (c) => {
			const body: MapFeedbackPage = await listFeedback(c.req.valid("query"));
			return c.json(body);
		}
	)
	/**
	 * PUT /maps/next-update { at, note } (#427): when the next map rotation
	 * update lands; the Maps page counts down to it. `at: null` clears it.
	 */
	.put(
		"/maps/next-update",
		describe({
			response: mapNextUpdateSchema,
			summary: "Set or clear the next map update the Maps page counts down to",
		}),
		requireRole("admin"),
		idempotent(),
		validate("json", mapNextUpdateBodySchema),
		async (c) => {
			const body = c.req.valid("json");
			const next = await setNextMapUpdate(body);
			await logStaffAction(
				staffActorOf(c),
				next.at
					? `set the next map update to ${next.at}${next.note ? ` (${next.note})` : ""}`
					: "cleared the next map update"
			);
			return c.json(next);
		}
	)
	/**
	 * POST /maps/bulk { text }: one map name per line (legacy addmaps.php).
	 * Names already in the library, or repeated in the paste, are skipped.
	 */
	.post(
		"/maps/bulk",
		describe({
			response: bulkAddResponse,
			status: 201,
			summary: "Add maps to the library from a paste; duplicates are skipped",
		}),
		requireRole("admin"),
		idempotent(),
		validate("json", z.object({ text: z.string().min(1).max(50_000) })),
		async (c) => {
			const { invalid, names, repeated } = parseMapNames(
				c.req.valid("json").text
			);
			if (invalid.length > 0) {
				throw badRequest(MAP_NAME_HINT);
			}
			if (names.length === 0) {
				throw badRequest("Give at least one map name");
			}
			const existing = await NewMapModel.find({ map: { $in: names } })
				.collation(IGNORE_CASE)
				.select("map")
				.lean();
			const have = new Set(existing.map((m) => m.map.toLowerCase()));
			const fresh = names.filter((name) => !have.has(name.toLowerCase()));
			if (fresh.length > 0) {
				const addedAt = new Date();
				await NewMapModel.insertMany(fresh.map((map) => ({ addedAt, map })));
			}
			const skipped = names.length - fresh.length + repeated;
			await logStaffAction(
				staffActorOf(c),
				fresh.length > 0
					? `added ${fresh.length} map(s) to the library (${logNames(fresh)})${skipped > 0 ? `; skipped ${skipped} already there` : ""}`
					: `pasted ${names.length + repeated} map name(s); all were already in the library, none added`
			);
			return c.json({ inserted: fresh.length, skipped }, 201);
		}
	)
	.patch(
		"/maps/:id",
		describe({
			errors: [MAP_NAME_TAKEN],
			response: mapResponse,
			summary: "Rename a map of the library or set its thumbnail",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", mapPatchSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const body = c.req.valid("json");
			const before = await NewMapModel.findById(id).lean();
			if (!before) {
				throw notFound("Map not found");
			}
			if (
				body.map !== undefined &&
				body.map !== before.map &&
				(await NewMapModel.exists({
					_id: { $ne: id },
					map: body.map,
				}).collation(IGNORE_CASE))
			) {
				throw new HttpError(
					409,
					MAP_NAME_TAKEN.code,
					`${body.map} is already in the library`
				);
			}
			const doc = await NewMapModel.findByIdAndUpdate(
				id,
				{
					$set: {
						...(body.map === undefined ? {} : { map: body.map }),
						...(body.thumbnailUrl === undefined
							? {}
							: { thumbnailUrl: body.thumbnailUrl }),
					},
				},
				{ returnDocument: "after" }
			).lean();
			if (!doc) {
				throw notFound("Map not found");
			}
			const was = toStaffMapDto(before);
			const now = toStaffMapDto(doc);
			const changes = logChanges(
				{ map: "name", thumbnailUrl: "thumbnail" },
				was,
				now
			);
			if (changes) {
				await logStaffAction(
					staffActorOf(c),
					`edited map ${was.map} (${id}): ${changes}`
				);
			}
			return c.json(now);
		}
	)
	.delete(
		"/maps/:id",
		describe({
			response: okResponse,
			summary: "Delete a map from the library",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const { id } = c.req.valid("param");
			const doc = await NewMapModel.findByIdAndDelete(id).lean();
			if (!doc) {
				throw notFound("Map not found");
			}
			await logStaffAction(
				staffActorOf(c),
				`deleted map ${doc.map} from the library (${id})`
			);
			return c.json({ ok: true as const });
		}
	);
