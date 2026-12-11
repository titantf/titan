// Custom emotes.
//
//   GET    /emotes                           catalogue + my quota (legacy emotes.php)
//   GET    /emotes/resolve?names=a,b         :name: → image map (for other packages)
//   POST   /emotes {name, description, image}
//   DELETE /emotes/:id                       (legacy delete_emote.php)
//   POST   /emotes/:id/favourite             (legacy favourite_emote.php)
//   DELETE /emotes/:id/favourite             (legacy unfavourite_emote.php)
import { hasRole } from "@hype/auth";
import {
	createEmoteBodySchema,
	EMOTE_DESCRIPTION_MAX,
	EMOTE_NAME_RE,
} from "@hype/contracts/chat";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { rateLimit, requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { cleanText } from "../../lib/sanitize";
import {
	createEmote,
	deleteEmote,
	emoteQuota,
	favouriteEmote,
	listEmotes,
	resolveEmoteNames,
	unfavouriteEmote,
} from "../../services/chat/emotes";
import { actorOf, assertNotBanned, idParam, ok, viewerOf } from "./context";

const tags = ["chat"];

const favouriteLimit = rateLimit({
	key: "chat.emote.favourite",
	max: 60,
	windowMs: 60_000,
});

const resolveQuery = z.object({
	names: z
		.string()
		.max(2000)
		.transform((s) =>
			s
				.split(",")
				.map((n) => n.trim())
				.filter((n) => EMOTE_NAME_RE.test(n))
				.slice(0, 100)
		),
});

export const emoteRoutes = new Hono<AppEnv>()
	.get(
		"/emotes",
		describe({ summary: "Emote catalogue and the viewer's quota", tags }),
		async (c) => {
			const viewer = viewerOf(c);
			const [items, quota] = await Promise.all([
				listEmotes(viewer),
				viewer ? emoteQuota(viewer) : Promise.resolve(null),
			]);
			return c.json({ items, quota });
		}
	)
	.get(
		"/emotes/resolve",
		describe({ summary: "Resolve :name: tokens to image URLs", tags }),
		validate("query", resolveQuery),
		async (c) =>
			c.json({ emotes: await resolveEmoteNames(c.req.valid("query").names) })
	)
	.post(
		"/emotes",
		describe({ status: 201, summary: "Create an emote", tags }),
		requireUser,
		rateLimit({ key: "chat.emote.create", max: 10, windowMs: 3_600_000 }),
		idempotent(),
		validate("json", createEmoteBodySchema),
		async (c) => {
			assertNotBanned(c);
			const body = c.req.valid("json");
			const created = await createEmote(actorOf(c), {
				description: cleanText(body.description, EMOTE_DESCRIPTION_MAX),
				image: body.image,
				name: body.name,
			});
			return c.json(created, 201);
		}
	)
	.delete(
		"/emotes/:id",
		describe({ summary: "Delete an emote (creator within 1 h, or mod)", tags }),
		requireUser,
		idempotent({ required: false }),
		validate("param", idParam),
		async (c) => {
			const actor = actorOf(c);
			await deleteEmote(actor, c.req.valid("param").id, {
				moderator: hasRole(actor.role, "mod"),
			});
			return c.json(ok);
		}
	)
	.post(
		"/emotes/:id/favourite",
		describe({ status: 201, summary: "Favourite an emote", tags }),
		requireUser,
		favouriteLimit,
		idempotent({ required: false }),
		validate("param", idParam),
		async (c) =>
			c.json(await favouriteEmote(actorOf(c), c.req.valid("param").id), 201)
	)
	.delete(
		"/emotes/:id/favourite",
		describe({ summary: "Unfavourite an emote", tags }),
		requireUser,
		favouriteLimit,
		idempotent({ required: false }),
		validate("param", idParam),
		async (c) => {
			await unfavouriteEmote(actorOf(c), c.req.valid("param").id);
			return c.json(ok);
		}
	);
