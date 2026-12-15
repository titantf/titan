// Work package: gallery submissions. Mounted at /api/gallery/submissions
// (before the walls' /api/gallery/:set). Paths, limits and codes are
// @hype/contracts/gallery-submissions; the work is in
// services/gallery/submissions*.
//
//   GET    /mine                  the caller's submissions        signed in
//   POST   /                      send a screenshot (multipart)   signed in, not banned
//   GET    /:id/image             the picture                     uploader or staff
//   GET    /admin                 the staff queue                 mod
//   POST   /admin/:id/accept      onto the weare wall             mod
//   POST   /admin/:id/reject      turn down with a reason         mod
//   GET    /admin/bans            who may not submit              mod
//   PUT    /admin/bans/:userId    stop a player submitting        mod
//   DELETE /admin/bans/:userId    let them submit again           mod
import { hasRole } from "@hype/auth";
import {
	GALLERY_SUBMISSION_ERROR_CODES as CODES,
	GALLERY_SUBMISSION_FIELDS as FIELDS,
	GALLERY_SUBMISSION_LIMITS as LIMITS,
} from "@hype/contracts/gallery-submissions";
import {
	galleryAcceptBodySchema,
	galleryAdminPageSchema,
	galleryAdminQuerySchema,
	galleryBanBodySchema,
	galleryBanParamSchema,
	galleryBanResultSchema,
	galleryBansSchema,
	galleryDecisionSchema,
	galleryMySubmissionsSchema,
	galleryRejectBodySchema,
	gallerySubmissionIdParamSchema,
	gallerySubmissionSchema,
	gallerySubmitFormSchema,
} from "@hype/contracts/gallery-submissions-schemas";
import { noQuerySchema } from "@hype/contracts/tf2-shared/query";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	rateLimit,
	requireRole,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { staffActorOf } from "../lib/staff-audit";
import {
	mySubmissions,
	submissionImage,
	submitScreenshot,
} from "../services/gallery/submissions";
import {
	adminRow,
	banSubmitter,
	listSubmissionsForStaff,
	listSubmitBans,
	unbanSubmitter,
} from "../services/gallery/submissions-admin";
import {
	acceptSubmission,
	rejectSubmission,
} from "../services/gallery/submissions-decide";
import { assertNotBanned } from "./chat/context";

const tags = ["gallery"];
const MINUTE_MS = 60_000;

/** Per-account limits, by name, for the route tests. */
export const GALLERY_SUBMISSION_RATE_LIMITS = {
	/** Bursts; the daily cap (LIMITS.perDay) is counted in the service. */
	submit: {
		key: "gallery.submit",
		max: 10,
		store: "mongo",
		windowMs: 10 * MINUTE_MS,
	},
	image: {
		key: "gallery.submission-image",
		max: 120,
		store: "memory",
		windowMs: MINUTE_MS,
	},
	staff: {
		key: "gallery.submissions-staff",
		max: 120,
		store: "memory",
		windowMs: MINUTE_MS,
	},
} as const;

const staffLimit = rateLimit(GALLERY_SUBMISSION_RATE_LIMITS.staff);
const decided = [
	{ code: "VALIDATION_ERROR", status: 400 },
	{ code: CODES.notFound, status: 404 },
	{ code: CODES.alreadyDecided, status: 409 },
	{ code: CODES.closed, status: 503 },
] as const;

const playerRoutes = new Hono<AppEnv>()
	.get(
		"/mine",
		describe({
			response: galleryMySubmissionsSchema,
			summary:
				"The signed-in player's screenshot submissions (newest first), today's count, the limits and any ban",
			tags,
		}),
		requireUser,
		validate("query", noQuerySchema),
		async (c) => {
			c.header("Cache-Control", "private, no-store");
			return c.json(await mySubmissions(currentUser(c).id));
		}
	)
	.post(
		"/",
		describe({
			description: `Multipart: "${FIELDS.file}" (JPG, PNG or still WebP, read by its bytes, at most ${LIMITS.uploadBytes / 1024 / 1024} MB, ${LIMITS.minWidth}×${LIMITS.minHeight} to ${LIMITS.maxEdge} pixels a side), "${FIELDS.caption}" and "${FIELDS.map}" (optional), "${FIELDS.own}"=true. Kept privately as WebP without metadata until staff decide. ${LIMITS.perDay} a day (UTC).`,
			errors: [
				{ code: "VALIDATION_ERROR", status: 400 },
				{ code: CODES.banned, status: 403 },
				{ code: CODES.duplicate, status: 409 },
				{ code: CODES.tooLarge, status: 413 },
				{ code: CODES.notAPicture, status: 415 },
				{ code: CODES.animated, status: 422 },
				{ code: CODES.dimensions, status: 422 },
				{ code: CODES.tooSmall, status: 422 },
				{ code: CODES.unreadable, status: 422 },
				{ code: CODES.dailyLimit, status: 429 },
				{ code: CODES.closed, status: 503 },
			],
			request: z.object({
				[FIELDS.caption]: z.string().optional(),
				[FIELDS.file]: z
					.string()
					.describe("The screenshot file (multipart/form-data)"),
				[FIELDS.map]: z.string().optional(),
				[FIELDS.own]: z.literal("true"),
			}),
			response: gallerySubmissionSchema,
			status: 201,
			summary: "Send a TF2 screenshot in for the We Are Titan wall",
			tags,
		}),
		requireUser,
		rateLimit(GALLERY_SUBMISSION_RATE_LIMITS.submit),
		idempotent(),
		validate("form", gallerySubmitFormSchema),
		async (c) => {
			assertNotBanned(c);
			const form = c.req.valid("form");
			const file = form[FIELDS.file];
			const user = currentUser(c);
			const submission = await submitScreenshot(
				{ id: user.id, steamId: (user.steamId as string | null) ?? null },
				{
					bytes: new Uint8Array(await file.arrayBuffer()),
					caption: form[FIELDS.caption],
					fileName: file.name,
					map: form[FIELDS.map],
				}
			);
			return c.json(submission, 201);
		}
	)
	.get(
		"/:id/image",
		describe({
			contentType: "image/webp",
			description:
				"Only the uploader and staff. Pending: the kept file. Accepted: a redirect to the wall's picture.",
			errors: [{ code: CODES.notFound, status: 404 }],
			summary: "The picture of a screenshot submission",
			tags,
		}),
		requireUser,
		rateLimit(GALLERY_SUBMISSION_RATE_LIMITS.image),
		validate("param", gallerySubmissionIdParamSchema),
		async (c) => {
			const user = currentUser(c);
			const image = await submissionImage(c.req.valid("param").id, {
				id: user.id,
				staff: hasRole(user.role, "mod"),
			});
			c.header("Cache-Control", "private, max-age=300");
			c.header("Vary", "Cookie");
			if (!image) {
				return c.json(
					{ error: { code: CODES.notFound, message: "No such picture." } },
					404
				);
			}
			if (image.kind === "redirect") {
				return c.redirect(image.url, 302);
			}
			c.header("Content-Type", "image/webp");
			c.header("X-Content-Type-Options", "nosniff");
			c.header("Content-Disposition", 'inline; filename="screenshot.webp"');
			return c.body(image.bytes, 200);
		}
	);

const staffRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			response: galleryAdminPageSchema,
			summary:
				"Staff queue of screenshot submissions by status (pending oldest first), with each uploader's history",
			tags,
		}),
		requireRole("mod"),
		staffLimit,
		validate("query", galleryAdminQuerySchema),
		async (c) => {
			c.header("Cache-Control", "private, no-store");
			return c.json(await listSubmissionsForStaff(c.req.valid("query")));
		}
	)
	.post(
		"/:id/accept",
		describe({
			description:
				"Writes the wall's widths and original to the public bucket and adds the picture to the weare wall. caption/map: null clears, absent keeps the player's.",
			errors: [...decided, { code: CODES.fileGone, status: 410 }],
			request: galleryAcceptBodySchema,
			response: galleryDecisionSchema,
			summary: "Accept a screenshot submission onto the We Are Titan wall",
			tags,
		}),
		requireRole("mod"),
		staffLimit,
		idempotent(),
		validate("param", gallerySubmissionIdParamSchema),
		validate("json", galleryAcceptBodySchema),
		async (c) => {
			const body = c.req.valid("json");
			const row = await acceptSubmission(
				staffActorOf(c),
				c.req.valid("param").id,
				body
			);
			return c.json({ submission: await adminRow(row) });
		}
	)
	.post(
		"/:id/reject",
		describe({
			description:
				'A preset reason ("other" needs the note). The player is told why; the pending file is deleted.',
			errors: [...decided],
			request: galleryRejectBodySchema,
			response: galleryDecisionSchema,
			summary: "Reject a screenshot submission",
			tags,
		}),
		requireRole("mod"),
		staffLimit,
		idempotent(),
		validate("param", gallerySubmissionIdParamSchema),
		validate("json", galleryRejectBodySchema),
		async (c) => {
			const row = await rejectSubmission(
				staffActorOf(c),
				c.req.valid("param").id,
				c.req.valid("json")
			);
			return c.json({ submission: await adminRow(row) });
		}
	)
	.get(
		"/bans",
		describe({
			response: galleryBansSchema,
			summary: "Players stopped from sending in screenshots",
			tags,
		}),
		requireRole("mod"),
		staffLimit,
		validate("query", noQuerySchema),
		async (c) => {
			c.header("Cache-Control", "private, no-store");
			return c.json(await listSubmitBans());
		}
	)
	.put(
		"/bans/:userId",
		describe({
			errors: [
				{ code: "VALIDATION_ERROR", status: 400 },
				{ code: "PLAYER_NOT_FOUND", status: 404 },
			],
			request: galleryBanBodySchema,
			response: galleryBanResultSchema,
			summary: "Stop a player from sending in screenshots",
			tags,
		}),
		requireRole("mod"),
		staffLimit,
		idempotent(),
		validate("param", galleryBanParamSchema),
		validate("json", galleryBanBodySchema),
		async (c) => {
			await banSubmitter(
				staffActorOf(c),
				c.req.valid("param").userId,
				c.req.valid("json").reason
			);
			return c.json({ banned: true });
		}
	)
	.delete(
		"/bans/:userId",
		describe({
			errors: [{ code: "VALIDATION_ERROR", status: 400 }],
			response: galleryBanResultSchema,
			summary: "Let a player send in screenshots again",
			tags,
		}),
		requireRole("mod"),
		staffLimit,
		idempotent(),
		validate("param", galleryBanParamSchema),
		async (c) => {
			await unbanSubmitter(staffActorOf(c), c.req.valid("param").userId);
			return c.json({ banned: false });
		}
	);

export const gallerySubmissionRoutes = new Hono<AppEnv>()
	.route("/admin", staffRoutes)
	.route("/", playerRoutes);
