// Staff add maps to the game servers (titantf/titan#1489): from files on their
// PC or from the Steam Workshop, with the pools, servers and templates that
// get it. Mods can look; admins add, retry and remove. A file comes in parts of
// 8 MB.
// The work is a job (services/servers/map-adds/run); the page shows its steps.
import {
	MAP_ADD_MISSIONS_MAX,
	MAP_ADD_PLACES_MAX,
	MAP_ADD_SERVER_STATES,
	MAP_ADD_SOURCES,
	MAP_ADD_STATES,
	MAP_ADD_STEPS,
	MAP_FILE_KINDS,
} from "@hype/contracts/staff-map-adds";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	objectId,
	requireRole,
	validate,
} from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import {
	addMapPart,
	createMapAdd,
	listMapAdds,
	MAP_ADD_DONE,
	MAP_ADD_RUNNING,
	MAP_ADD_STARTED,
	MAP_NAME_TAKEN,
	MAP_PARTS_MISSING,
	NOTHING_TO_RETRY,
	removeMapAdd,
	retryMapAdd,
	STEAM_UNAVAILABLE,
	startMapAdd,
	UPLOADS_CLOSED,
	workshopMapOf,
} from "../../../services/servers/map-adds/staff";
import { idParam } from "./shared";
import { okResponse } from "./staff-content";

/** A map and its navigation mesh, next to the missions. */
const FILES_MAX = MAP_ADD_MISSIONS_MAX + 2;
const FILE_NAME_MAX = 200;
const LINK_MAX = 500;

const ids = z.array(objectId).max(MAP_ADD_PLACES_MAX).default([]);
const places = { poolIds: ids, serverIds: ids, templateIds: ids };
const newMapAdd = z.discriminatedUnion("source", [
	z.object({
		...places,
		files: z
			.array(
				z.object({
					name: z.string().trim().min(1).max(FILE_NAME_MAX),
					size: z.number().int().min(0),
				})
			)
			.min(1, "Drop the files of a map")
			.max(FILES_MAX),
		source: z.literal("upload"),
	}),
	z.object({
		...places,
		map: z.string().trim().min(1, "Type the map's name").max(FILE_NAME_MAX),
		source: z.literal("workshop"),
		workshopId: z.string().trim().min(1).max(LINK_MAX),
	}),
]);
const itemQuery = z.object({
	item: z.string().trim().min(1).max(LINK_MAX),
});
const partQuery = z.object({
	addId: objectId,
	file: z.string().min(1).max(FILE_NAME_MAX),
	part: z.coerce.number().int().min(0),
});

const mapAddResponse = z.object({
	addedBy: z.string(),
	canRetry: z.boolean(),
	createdAt: z.string().nullable(),
	files: z.array(
		z.object({
			kind: z.enum(MAP_FILE_KINDS),
			name: z.string(),
			size: z.number(),
		})
	),
	id: z.string(),
	map: z.string(),
	open: z.boolean(),
	poolIds: z.array(z.string()),
	serverIds: z.array(z.string()),
	servers: z.array(
		z.object({
			message: z.string(),
			serverId: z.string(),
			state: z.enum(MAP_ADD_SERVER_STATES),
		})
	),
	source: z.enum(MAP_ADD_SOURCES),
	steps: z.array(
		z.object({
			at: z.string().nullable(),
			id: z.enum(MAP_ADD_STEPS),
			message: z.string(),
			state: z.enum(MAP_ADD_STATES),
		})
	),
	templateIds: z.array(z.string()),
	title: z.string(),
	upload: z
		.object({
			mine: z.boolean(),
			parts: z.array(
				z.object({ file: z.string(), got: z.array(z.number().int()) })
			),
		})
		.nullable(),
	workshopId: z.string().nullable(),
});
const listResponse = z.object({
	items: z.array(mapAddResponse),
	storageReady: z.boolean(),
	total: z.number().int(),
	uploadsReady: z.boolean(),
});
const workshopResponse = z.object({
	id: z.string(),
	map: z.string(),
	pictureUrl: z.string(),
	size: z.number(),
	title: z.string(),
});
const partResponse = z.object({ got: z.array(z.number().int()) });

export const mapAddRoutes = new Hono<AppEnv>()
	.get(
		"/map-adds",
		describe({
			response: listResponse,
			summary: "Maps staff added, with the state of every step and server",
		}),
		requireRole("mod"),
		async (c) => c.json(await listMapAdds(staffActorOf(c)))
	)
	.get(
		"/map-adds/workshop",
		describe({
			errors: [STEAM_UNAVAILABLE],
			response: workshopResponse,
			summary: "Look up a Steam Workshop map by its link or id",
		}),
		requireRole("admin"),
		validate("query", itemQuery),
		async (c) => c.json(await workshopMapOf(c.req.valid("query").item))
	)
	.post(
		"/map-adds",
		describe({
			errors: [
				MAP_NAME_TAKEN,
				MAP_ADD_RUNNING,
				STEAM_UNAVAILABLE,
				UPLOADS_CLOSED,
			],
			response: mapAddResponse,
			summary: "Add a map from files or from the Steam Workshop",
		}),
		requireRole("admin"),
		idempotent(),
		validate("json", newMapAdd),
		async (c) =>
			c.json(await createMapAdd(c.req.valid("json"), staffActorOf(c)))
	)
	.post(
		"/map-uploads/part",
		describe({
			description:
				"The body is the part itself: 8 MiB, only the last one is smaller. Sent again, a part replaces itself.",
			errors: [MAP_ADD_STARTED, UPLOADS_CLOSED],
			response: partResponse,
			summary: "Send one part of a map file",
		}),
		requireRole("admin"),
		validate("query", partQuery),
		async (c) =>
			c.json(
				await addMapPart(
					c.req.valid("query"),
					new Uint8Array(await c.req.arrayBuffer()),
					staffActorOf(c)
				)
			)
	)
	.post(
		"/map-adds/:id/start",
		describe({
			errors: [MAP_PARTS_MISSING, MAP_NAME_TAKEN, MAP_ADD_RUNNING],
			response: mapAddResponse,
			summary: "Start an add once its files are uploaded",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(await startMapAdd(c.req.valid("param").id, staffActorOf(c)))
	)
	.post(
		"/map-adds/:id/retry",
		describe({
			errors: [NOTHING_TO_RETRY],
			response: mapAddResponse,
			summary: "Try the failed or waiting steps of an add again",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(await retryMapAdd(c.req.valid("param").id, staffActorOf(c)))
	)
	.delete(
		"/map-adds/:id",
		describe({
			description:
				"What is done already stays: files on FastDL, the map list and the pools.",
			errors: [MAP_ADD_DONE],
			response: okResponse,
			summary: "Stop an add that is not finished and take it off the list",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			await removeMapAdd(c.req.valid("param").id, staffActorOf(c));
			return c.json({ ok: true as const });
		}
	);
