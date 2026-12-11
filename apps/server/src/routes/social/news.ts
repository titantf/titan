// News bots, player side: a bot's profile, muting a bot, the player's news
// choices and the stored bot pictures. Staff manage the feeds under
// /api/admin/feeds (routes/admin/feeds.ts).
import {
	botMuteBodySchema,
	botMuteResponseSchema,
	botProfileSchema,
	newsPrefsPatchSchema,
	newsPrefsSchema,
} from "@hype/contracts/news";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import {
	currentUser,
	notFound,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { loadPicture } from "../../services/social/news/media";
import {
	getNewsPrefs,
	setBotMuted,
	setHideAllNews,
} from "../../services/social/news/prefs";
import { getBotProfile } from "../../services/social/news/profile";
import { viewerOf } from "./context";

const idParam = z.object({ id: objectId });
const slugParam = z.object({ slug: z.string().min(1).max(80) });

/** A stored picture never changes: its id is new for every upload. */
const PICTURE_MAX_AGE_S = 30 * 86_400;

export const newsRoutes = new Hono<AppEnv>()
	/** GET /news/prefs: the player's news choices. */
	.get(
		"/news/prefs",
		describe({ response: newsPrefsSchema, summary: "Your news choices" }),
		requireUser,
		async (c) => c.json(await getNewsPrefs(currentUser(c).id))
	)
	/** PATCH /news/prefs { hideAll }: hide or show every news post. */
	.patch(
		"/news/prefs",
		describe({ response: newsPrefsSchema, summary: "Hide or show all news" }),
		requireUser,
		rateLimit({ key: "social.news-prefs", max: 30, windowMs: 60_000 }),
		idempotent({ required: false }),
		validate("json", newsPrefsPatchSchema),
		async (c) =>
			c.json(
				await setHideAllNews(currentUser(c).id, c.req.valid("json").hideAll)
			)
	)
	/** PUT /bots/:id/mute { muted }: idempotent. */
	.put(
		"/bots/:id/mute",
		describe({
			errors: [
				{ code: "NOT_FOUND", status: 404 },
				{ code: "MUTE_LIMIT", status: 409 },
			],
			response: botMuteResponseSchema,
			summary: "Mute or unmute a news bot",
		}),
		requireUser,
		rateLimit({ key: "social.news-mute", max: 30, windowMs: 60_000 }),
		idempotent({ required: false }),
		validate("param", idParam),
		validate("json", botMuteBodySchema),
		async (c) =>
			c.json(
				await setBotMuted(
					currentUser(c).id,
					c.req.valid("param").id,
					c.req.valid("json").muted
				)
			)
	)
	/** GET /bots/:slug: a bot's profile and latest posts. */
	.get(
		"/bots/:slug",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: botProfileSchema,
			summary: "A news bot's profile",
		}),
		validate("param", slugParam),
		async (c) =>
			c.json(await getBotProfile(c.req.valid("param").slug, viewerOf(c)))
	)
	/** GET /news/media/:id: a bot picture stored on the site (PNG, JPEG or WebP). */
	.get(
		"/news/media/:id",
		describe({
			contentType: "image/png",
			description: "The bytes of a stored bot picture: PNG, JPEG or WebP.",
			summary: "A news bot's picture",
		}),
		validate("param", idParam),
		async (c) => {
			const picture = await loadPicture(c.req.valid("param").id);
			if (!picture) {
				throw notFound("Picture not found");
			}
			return c.body(new Uint8Array(picture.data), 200, {
				"Cache-Control": `public, max-age=${PICTURE_MAX_AGE_S}, immutable`,
				"Content-Security-Policy": "default-src 'none'; sandbox",
				"Content-Type": picture.contentType,
				ETag: `"${picture.sha256}"`,
				"X-Content-Type-Options": "nosniff",
			});
		}
	);
