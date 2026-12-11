// /api/page-background: the signed-in player's page background, kept on the
// account so it shows on every device. Paths, limits and error codes are
// @hype/contracts/page-background.
//
//   GET     the caller's picture (WebP), 204 without one       signed in
//   PUT     multipart "picture": check, re-encode, replace     signed in, not banned
//   DELETE  clear it                                           signed in, not banned
//
// Every route acts on the session's own account and takes no id, name or
// path: one account can never read, replace or clear another's. The upload
// has its own body limit (UPLOAD_BODY_LIMITS in app.ts); the picture is read
// by its bytes and always stored as a fresh WebP (services/page-background).

import type {
	PageBackgroundRemoved,
	PageBackgroundSaved,
} from "@hype/contracts/page-background";
import {
	PAGE_BACKGROUND_ERROR_CODES as CODES,
	PAGE_BACKGROUND_LIMITS as LIMITS,
	PAGE_BACKGROUND_FIELD,
	PAGE_BACKGROUND_TYPE,
} from "@hype/contracts/page-background";
import {
	pageBackgroundRemovedSchema,
	pageBackgroundSavedSchema,
	pageBackgroundUploadFormSchema,
} from "@hype/contracts/page-background-schemas";
import { noQuerySchema } from "@hype/contracts/tf2-shared/query";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../lib/http";
import { currentUser, rateLimit, requireUser, validate } from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { preparePicture } from "../services/page-background/picture";
import {
	readPageBackground,
	removePageBackground,
	writePageBackground,
} from "../services/page-background/store";
import { assertNotBanned } from "./chat/context";
import { ifNoneMatchHits } from "./game/etag";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const tags = ["page-background"];

/** The per-account limits, by name, for the route tests. */
export const PAGE_BACKGROUND_RATE_LIMITS = {
	read: {
		key: "page-background.read",
		max: LIMITS.readsPerMinute,
		store: "memory",
		windowMs: MINUTE_MS,
	},
	remove: {
		key: "page-background.remove",
		max: LIMITS.deletesPerHour,
		store: "mongo",
		windowMs: HOUR_MS,
	},
	upload: {
		key: "page-background.upload",
		max: LIMITS.uploadsPerHour,
		store: "mongo",
		windowMs: HOUR_MS,
	},
} as const;

export const pageBackgroundRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			contentType: PAGE_BACKGROUND_TYPE,
			description:
				"204 with no body when the account has none. Revalidate with If-None-Match (304).",
			errors: [{ code: "VALIDATION_ERROR", status: 400 }],
			summary: "The signed-in player's page background",
			tags,
		}),
		requireUser,
		rateLimit(PAGE_BACKGROUND_RATE_LIMITS.read),
		validate("query", noQuerySchema),
		async (c) => {
			const picture = await readPageBackground(currentUser(c).id);
			// Per account, and changed from any device: the browser keeps it
			// but asks again every time.
			c.header("Cache-Control", "private, no-cache");
			c.header("Vary", "Cookie");
			if (!picture) {
				return c.body(null, 204);
			}
			c.header("Content-Type", PAGE_BACKGROUND_TYPE);
			c.header("X-Content-Type-Options", "nosniff");
			c.header("Content-Disposition", 'inline; filename="background.webp"');
			c.header("ETag", picture.etag);
			if (ifNoneMatchHits(c.req.header("if-none-match"), picture.etag)) {
				return c.body(null, 304);
			}
			return c.body(picture.bytes, 200);
		}
	)
	.put(
		"/",
		describe({
			description: `Multipart with one file field "${PAGE_BACKGROUND_FIELD}": PNG, JPEG or still WebP, read by its bytes, at most ${LIMITS.uploadBytes / 1024} KiB and ${LIMITS.inputEdge} pixels a side. Stored as WebP at most ${LIMITS.outputEdge} pixels a side, without metadata; replaces the account's picture.`,
			errors: [
				{ code: "VALIDATION_ERROR", status: 400 },
				{ code: CODES.tooLarge, status: 413 },
				{ code: CODES.notAPicture, status: 415 },
				{ code: CODES.animated, status: 422 },
				{ code: CODES.dimensions, status: 422 },
				{ code: CODES.unreadable, status: 422 },
			],
			request: z.object({
				[PAGE_BACKGROUND_FIELD]: z
					.string()
					.describe("The picture file (multipart/form-data)"),
			}),
			response: pageBackgroundSavedSchema,
			summary: "Set the signed-in player's page background",
			tags,
		}),
		requireUser,
		rateLimit(PAGE_BACKGROUND_RATE_LIMITS.upload),
		idempotent(),
		validate("form", pageBackgroundUploadFormSchema),
		async (c) => {
			assertNotBanned(c);
			const file = c.req.valid("form")[PAGE_BACKGROUND_FIELD];
			const prepared = await preparePicture(
				new Uint8Array(await file.arrayBuffer())
			);
			await writePageBackground(currentUser(c).id, prepared.webp);
			const saved: PageBackgroundSaved = {
				bytes: prepared.bytes,
				height: prepared.height,
				width: prepared.width,
			};
			return c.json(saved);
		}
	)
	.delete(
		"/",
		describe({
			errors: [{ code: "VALIDATION_ERROR", status: 400 }],
			response: pageBackgroundRemovedSchema,
			summary: "Clear the signed-in player's page background",
			tags,
		}),
		requireUser,
		rateLimit(PAGE_BACKGROUND_RATE_LIMITS.remove),
		idempotent(),
		validate("query", noQuerySchema),
		async (c) => {
			assertNotBanned(c);
			const removed: PageBackgroundRemoved = {
				removed: await removePageBackground(currentUser(c).id),
			};
			return c.json(removed);
		}
	);
