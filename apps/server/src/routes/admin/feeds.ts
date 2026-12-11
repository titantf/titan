// News feeds (admin+): the outside RSS and Atom feeds news bots post to the
// Activity feed. Mounted at /api/admin by ../admin.ts.
//
//   GET    /feeds                 list + recent audit lines
//   POST   /feeds/test { url }    one guarded fetch, nothing saved (rate limited)
//   POST   /feeds                 add (the address must pass a fetch first)
//   PATCH  /feeds/:id             a full draft, or { paused }
//   DELETE /feeds/:id             { removePosts }
//   POST   /feeds/picture         multipart `file`: PNG, JPEG or WebP
//
// Every change writes one staff log line (services/social/news/feed-log.ts).
import {
	adminFeedSchema,
	feedDeleteBodySchema,
	feedDraftSchema,
	feedPatchSchema,
	feedPictureUploadSchema,
	feedsSnapshotSchema,
	feedTestBodySchema,
	feedTestResultSchema,
	NEWS_TESTS_PER_MINUTE,
} from "@hype/contracts/news";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import {
	badRequest,
	objectId,
	rateLimit,
	requireRole,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import {
	createFeed,
	deleteFeed,
	listFeeds,
	setFeedPaused,
	updateFeed,
} from "../../services/social/news/admin-feeds";
import { testFeed } from "../../services/social/news/admin-test";
import { storePicture } from "../../services/social/news/media";

const idParam = z.object({ id: objectId });
const FETCH_ERRORS = [
	{ code: "BAD_ADDRESS", status: 422 },
	{ code: "PRIVATE_ADDRESS", status: 422 },
	{ code: "UNREACHABLE", status: 422 },
	{ code: "TIMEOUT", status: 422 },
	{ code: "HTTP_ERROR", status: 422 },
	{ code: "NOT_A_FEED", status: 422 },
	{ code: "TOO_LARGE", status: 422 },
	{ code: "DUPLICATE_FEED", status: 409 },
	{ code: "DUPLICATE_NAME", status: 409 },
];

export const feedsRoutes = new Hono<AppEnv>()
	.get(
		"/feeds",
		describe({
			response: feedsSnapshotSchema,
			summary: "News feeds and their recent changes",
		}),
		requireRole("admin"),
		async (c) => c.json(await listFeeds())
	)
	.post(
		"/feeds/test",
		describe({
			description:
				"Fetches the address once under the fetch guard. Nothing is posted or saved; the line is logged.",
			response: feedTestResultSchema,
			summary: "Test a news feed address",
		}),
		requireRole("admin"),
		rateLimit({
			key: "admin.feeds-test",
			max: NEWS_TESTS_PER_MINUTE,
			windowMs: 60_000,
		}),
		idempotent(),
		validate("json", feedTestBodySchema),
		async (c) =>
			c.json(await testFeed(staffActorOf(c), c.req.valid("json").url))
	)
	.post(
		"/feeds/picture",
		describe({
			request: z.object({
				file: z.string().describe("PNG, JPEG or WebP, up to 200 KB"),
			}),
			response: feedPictureUploadSchema,
			status: 201,
			summary: "Store a news bot picture",
		}),
		requireRole("admin"),
		rateLimit({ key: "admin.feeds-picture", max: 20, windowMs: 60_000 }),
		idempotent(),
		async (c) => {
			const body = await c.req.parseBody();
			const { file } = body;
			if (!(file instanceof File)) {
				throw badRequest('Send the picture as the form field "file".');
			}
			const url = await storePicture(new Uint8Array(await file.arrayBuffer()));
			return c.json({ url }, 201);
		}
	)
	.post(
		"/feeds",
		describe({
			errors: FETCH_ERRORS,
			response: adminFeedSchema,
			status: 201,
			summary: "Add a news feed",
		}),
		requireRole("admin"),
		rateLimit({ key: "admin.feeds-write", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("json", feedDraftSchema),
		async (c) =>
			c.json(await createFeed(staffActorOf(c), c.req.valid("json")), 201)
	)
	.patch(
		"/feeds/:id",
		describe({
			errors: [...FETCH_ERRORS, { code: "NOT_FOUND", status: 404 }],
			response: adminFeedSchema,
			summary: "Change, pause or resume a news feed",
		}),
		requireRole("admin"),
		rateLimit({ key: "admin.feeds-write", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", feedPatchSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const patch = c.req.valid("json");
			const actor = staffActorOf(c);
			return c.json(
				"dailyCap" in patch
					? await updateFeed(actor, id, patch)
					: await setFeedPaused(actor, id, patch.paused)
			);
		}
	)
	.delete(
		"/feeds/:id",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: z.object({
				deleted: z.literal(true),
				removedPosts: z.number().int(),
			}),
			summary: "Delete a news feed (its bot stays, ended)",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", feedDeleteBodySchema),
		async (c) =>
			c.json(
				await deleteFeed(
					staffActorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").removePosts
				)
			)
	);
