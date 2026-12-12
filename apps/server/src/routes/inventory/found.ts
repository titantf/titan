// The found-items inbox on the website (TF2's "You have found a new item!"):
// the unseen list and "seen here". The game claims through the
// `items.found.claim` event instead (routes/game, services/game/items).
import type {
	FoundItem,
	FoundList,
	FoundSeenRequest,
	FoundSeenResponse,
} from "@hype/contracts/found";
import {
	FOUND_LIST_LIMIT,
	FOUND_METHODS,
	FOUND_SEEN_MAX_IDS,
} from "@hype/contracts/found";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { rateLimit, requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { listFound, markFoundSeen } from "../../services/inventory/found";
import { me } from "./shared";

const foundItemSchema: z.ZodType<FoundItem> = z.object({
	color: z.string().nullable().optional(),
	from: z.string().nullable().optional(),
	id: z.string(),
	image: z.string().nullable(),
	itemId: z.string(),
	method: z.enum(FOUND_METHODS),
	name: z.string(),
	quality: z.string().nullable(),
});

const foundListSchema: z.ZodType<FoundList> = z.object({
	items: z.array(foundItemSchema).max(FOUND_LIST_LIMIT),
});

/** An entry id, or the virtual id of a derived award not recorded yet. */
const foundIdSchema = z
	.string()
	.regex(
		/^(?:[A-Fa-f\d]{24}|derived:(?:item|flair):[\w:-]{1,64})$/u,
		"Invalid id"
	);

const foundSeenSchema: z.ZodType<FoundSeenRequest> = z.object({
	ids: z.array(foundIdSchema).min(1).max(FOUND_SEEN_MAX_IDS),
});

const foundSeenResponseSchema: z.ZodType<FoundSeenResponse> = z.object({
	ids: z.array(z.string()),
	seen: z.number().int().min(0),
});

export const foundRoutes = new Hono<AppEnv>()
	.get(
		"/found",
		describe({
			response: foundListSchema,
			summary: "Items that reached you and were not shown yet (oldest first)",
		}),
		requireUser,
		async (c) => {
			const body: FoundList = { items: await listFound(me(c)) };
			return c.json(body);
		}
	)
	.post(
		"/found/seen",
		describe({
			response: foundSeenResponseSchema,
			summary: "Mark found items seen on the website (the game skips them)",
		}),
		requireUser,
		rateLimit({ key: "inventory.found.seen", max: 30, windowMs: 60_000 }),
		idempotent({ required: false }),
		validate("json", foundSeenSchema),
		async (c) => {
			const body: FoundSeenResponse = await markFoundSeen(
				me(c),
				c.req.valid("json").ids
			);
			return c.json(body);
		}
	);
