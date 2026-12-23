// Staff side of the map database (/api/admin/maps/*): the pictures the
// capture rig made (review, cover, hide, upload), the map's details staff can
// override, the capture state and a ratings reset. Proposed by Design on
// 1 Dec 2026 next to `./maps`; Engineering owns the routes and may rename
// fields, as long as both sides import from here.
import { z } from "zod";

import {
	mapCreatorSchema,
	mapModeSchema,
	mapNameSchema,
	mapRatingSchema,
	mapShotSchema,
} from "./maps";
import { DEFAULT_LIMIT, MAX_LIMIT } from "./pagination";

export const MAP_TITLE_MAX = 60;
export const MAP_DESCRIPTION_MAX = 2000;
export const MAP_CREATORS_MAX = 8;
export const MAP_CREATOR_NAME_MAX = 48;
export const MAP_SHOT_CAPTION_MAX = 60;
/** Upload limit for one picture (the server converts it to WebP). */
export const MAP_SHOT_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
export const MAP_SHOT_UPLOAD_TYPES = [
	"image/png",
	"image/jpeg",
	"image/webp",
] as const;
/** Most shots one PATCH may approve or hide at once. */
export const MAP_SHOTS_PATCH_MAX = 50;

/** SteamID64 of a person: 17 digits starting 7656119. */
export const STEAM_ID64_RE = /^7656119\d{10}$/;
/** Steam Workshop file id. */
export const WORKSHOP_ID_RE = /^\d{1,20}$/;

/**
 * Where a picture stands:
 * - `pending`: made by the capture rig, waiting in R2 `titan-media-pending`.
 * - `approved`: copied to `titan-media`, shown on the site.
 * - `hidden`: kept but not shown; staff can restore it (back to approved).
 */
export const MAP_SHOT_STATUSES = ["pending", "approved", "hidden"] as const;
export const mapShotStatusSchema = z.enum(MAP_SHOT_STATUSES);
export type MapShotStatus = z.infer<typeof mapShotStatusSchema>;

export const mapAdminShotSchema = mapShotSchema.extend({
	/** BSP CRC of the map version the rig shot it from; null for uploads. */
	bspCrc: z.string().nullable(),
	status: mapShotStatusSchema,
	/** Who uploaded it (`kind: "upload"` only). */
	uploadedBy: z.object({ name: z.string(), profileId: z.string() }).nullable(),
});
export type MapAdminShot = z.infer<typeof mapAdminShotSchema>;

/**
 * The capture rig's state for one map. `bspCrc` is the version the last run
 * shot; `currentBspCrc` the version on the servers now (they differ when the
 * map changed and needs a new run).
 */
export const MAP_CAPTURE_STATUSES = [
	"never",
	"queued",
	"running",
	"done",
	"failed",
] as const;
export const mapCaptureStateSchema = z.object({
	bspCrc: z.string().nullable(),
	/** Entities the shots came from; `fallback` = spawn rooms and objective. */
	cameraSource: z.enum(["devshot", "observer", "fallback"]).nullable(),
	/** Cameras of `cameraSource` found in the map (0 with `fallback`). */
	camerasFound: z.number().int(),
	currentBspCrc: z.string().nullable(),
	/** Why the last run failed, in plain words. */
	error: z.string().nullable(),
	/** Start of the last run (ISO), null when never run. */
	lastRunAt: z.string().nullable(),
	/** `map-file`: the map ships its own overview; `rig`: cl_leveloverview. */
	overviewSource: z.enum(["map-file", "rig"]).nullable(),
	status: z.enum(MAP_CAPTURE_STATUSES),
});
export type MapCaptureState = z.infer<typeof mapCaptureStateSchema>;
export type MapCaptureStatus = MapCaptureState["status"];

/** GET /api/admin/maps/:name (mod). Every map mutation below returns it too. */
export const mapAdminDetailSchema = z.object({
	/** Title from the BSP name ("cp_badlands" gives "Badlands"). */
	autoTitle: z.string(),
	/** Mode from the BSP prefix (`modeOfMap`). */
	autoMode: mapModeSchema,
	capture: mapCaptureStateSchema,
	/** Id of the approved shot used as the cover; null = first approved. */
	coverId: z.string().nullable(),
	creators: z.array(mapCreatorSchema),
	description: z.string().nullable(),
	/** Effective mode (override or auto). */
	mode: mapModeSchema,
	modeOverride: mapModeSchema.nullable(),
	name: z.string(),
	rating: mapRatingSchema,
	/** Every shot of every status, newest first. */
	shots: z.array(mapAdminShotSchema),
	/** Effective title (override or auto). */
	title: z.string(),
	titleOverride: z.string().nullable(),
	updatedAt: z.string().nullable(),
	updatedBy: z.object({ name: z.string(), profileId: z.string() }).nullable(),
	workshopId: z.string().nullable(),
});
export type MapAdminDetail = z.infer<typeof mapAdminDetailSchema>;

/** One row of GET /api/admin/maps. */
export const mapAdminRowSchema = z.object({
	approvedShots: z.number().int(),
	capture: mapCaptureStateSchema.pick({ lastRunAt: true, status: true }),
	cover: mapShotSchema.nullable(),
	mode: mapModeSchema,
	name: z.string(),
	pendingShots: z.number().int(),
	rating: mapRatingSchema.pick({ average: true, count: true }),
	title: z.string(),
});
export type MapAdminRow = z.infer<typeof mapAdminRowSchema>;

/**
 * GET /api/admin/maps?filter=&q=&cursor=&limit= (mod).
 * `review`: has pending shots; `nocover`: no approved shot; `failed`: the
 * last capture failed. Rows with pending shots first, then A to Z.
 */
export const MAP_ADMIN_FILTERS = [
	"all",
	"review",
	"nocover",
	"failed",
] as const;
export const mapAdminFilterSchema = z.enum(MAP_ADMIN_FILTERS);
export type MapAdminFilter = z.infer<typeof mapAdminFilterSchema>;
export const mapAdminListSchema = z.object({
	counts: z.record(mapAdminFilterSchema, z.number().int()),
	items: z.array(mapAdminRowSchema),
	nextCursor: z.string().nullable(),
	total: z.number().int(),
});
export type MapAdminList = z.infer<typeof mapAdminListSchema>;

/**
 * PATCH /api/admin/maps/:name (mod). Only the fields sent change; null clears
 * an override (title and mode go back to the BSP name). The server fills each
 * creator's `profileUrl` from the Steam id.
 */
export const mapAdminPatchBodySchema = z
	.object({
		creators: z
			.array(
				z.object({
					name: z.string().trim().min(1).max(MAP_CREATOR_NAME_MAX),
					steamId: z.string().regex(STEAM_ID64_RE).nullable(),
				})
			)
			.max(MAP_CREATORS_MAX),
		description: z.string().trim().max(MAP_DESCRIPTION_MAX).nullable(),
		mode: mapModeSchema.nullable(),
		title: z.string().trim().min(1).max(MAP_TITLE_MAX).nullable(),
		workshopId: z.string().regex(WORKSHOP_ID_RE).nullable(),
	})
	.partial()
	.strict();
export type MapAdminPatchBody = z.infer<typeof mapAdminPatchBodySchema>;

/**
 * PATCH /api/admin/maps/:name/shots (mod): approve or hide shots. Approving
 * copies a pending shot to `titan-media`; restoring a hidden one approves it.
 * Hiding the cover clears `coverId`.
 */
export const mapShotsPatchBodySchema = z.object({
	ids: z.array(z.string()).min(1).max(MAP_SHOTS_PATCH_MAX),
	status: z.enum(["approved", "hidden"]),
});
export type MapShotsPatchBody = z.infer<typeof mapShotsPatchBodySchema>;

/** PUT /api/admin/maps/:name/cover (mod): an approved, non-overview shot. */
export const mapCoverBodySchema = z.object({ shotId: z.string() });
export type MapCoverBody = z.infer<typeof mapCoverBodySchema>;

/**
 * POST /api/admin/maps/:name/shots (mod), multipart: `file` (one of
 * MAP_SHOT_UPLOAD_TYPES, up to MAP_SHOT_UPLOAD_MAX_BYTES) and an optional
 * `caption`. Staff uploads are approved at once. Errors: 413 too big, 415
 * wrong type, 422 picture smaller than 1280 x 720.
 */
export const mapShotUploadFieldsSchema = z.object({
	/** Stored as the shot's `camera` (its caption on the map page). */
	caption: z.string().trim().max(MAP_SHOT_CAPTION_MAX).optional(),
});

/** GET /api/servers/admin/maps/feedback?map=&cursor=&limit= (mod, #421). */
export const mapFeedbackQuerySchema = z.object({
	cursor: z.string().max(512).optional(),
	limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
	map: mapNameSchema,
});

/** One `!feedback` message of a player about the map. */
export const mapFeedbackRowSchema = z.object({
	at: z.string(),
	id: z.string(),
	player: z.object({
		avatarUrl: z.string().nullable(),
		/** "" when the player has no name on the site. */
		name: z.string(),
		steamId: z.string(),
	}),
	/** Name of the server it was sent from. */
	server: z.string(),
	text: z.string(),
});
export type MapFeedbackRow = z.infer<typeof mapFeedbackRowSchema>;

export const mapFeedbackPageSchema = z.object({
	items: z.array(mapFeedbackRowSchema),
	nextCursor: z.string().nullable(),
});
export type MapFeedbackPage = z.infer<typeof mapFeedbackPageSchema>;

// POST /api/admin/maps/:name/capture (mod), no body: queue a capture run on
// the render machine; 409 while one is queued or running.
// DELETE /api/admin/maps/:name/ratings (root): delete every rating of the map.
// Both return MapAdminDetail.
