// Work package: progression, what the player tracks on the in-game side
// panel (#748): one ordered list of contracts, quests, challenges and the
// Team Contract, the same list the game menus change. Signed in only; every
// answer is the list after the change.
//
//   GET   /                 the tracked list with names and progress
//   PATCH /                 { autoTrack }: track a newly taken contract
//   PUT   /order            { items }: the same items in a new order
//   PUT   /:kind/:id        { tracked }: track or untrack one item
import {
	PlayerTrackingSchema,
	TrackedItemKindSchema,
	trackBodySchema,
	trackOrderBodySchema,
	trackPrefsBodySchema,
} from "@hype/contracts/player-tracking";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	orderItems,
	setAutoTrackOf,
	trackItem,
	trackingOf,
} from "../../services/progression/tracking";

const TAGS = ["progression"];
const itemParam = z.object({
	id: z.string().regex(/^([a-f0-9]{24}|team)$/i, "Invalid id"),
	kind: TrackedItemKindSchema,
});
const limit = rateLimit({
	key: "progression.tracking",
	max: 60,
	windowMs: 60_000,
});

export const trackingRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			description:
				"What the signed-in player tracks on the in-game side panel, in their order: open contracts, daily contracts, campaign goals and the Team Contract (`team`), each with its name, progress, goal, rewards and page. Finished or dropped items drop off on their own. `max` is the most that can be tracked (the side panel holds 4).",
			response: PlayerTrackingSchema,
			summary: "Your tracked contracts",
			tags: TAGS,
		}),
		requireUser,
		async (c) => c.json(await trackingOf(currentUser(c).id))
	)
	.patch(
		"/",
		describe({
			description:
				"Turn on or off tracking a newly taken contract (on by default; only when there is room).",
			response: PlayerTrackingSchema,
			summary: "Track new contracts",
			tags: TAGS,
		}),
		requireUser,
		limit,
		validate("json", trackPrefsBodySchema),
		async (c) => {
			const user = currentUser(c);
			await setAutoTrackOf(user.id, c.req.valid("json").autoTrack);
			return c.json(await trackingOf(user.id));
		}
	)
	.put(
		"/order",
		describe({
			description:
				"Reorder the tracked list (the side panel order). Items not tracked are ignored; tracked ones left out keep their place at the end.",
			response: PlayerTrackingSchema,
			summary: "Reorder your tracked list",
			tags: TAGS,
		}),
		requireUser,
		limit,
		validate("json", trackOrderBodySchema),
		async (c) => {
			const user = currentUser(c);
			await orderItems(user.id, c.req.valid("json").items);
			return c.json(await trackingOf(user.id));
		}
	)
	.put(
		"/:kind/:id",
		describe({
			description:
				"Track or untrack one open contract (run id), daily contract (player quest id), campaign goal (user challenge id) or the Team Contract (`team/team`). Untracked items still count progress, they are only hidden from the side panel. The game shows the change at once.",
			errors: [
				{
					code: "NOT_FOUND",
					description: "Not one of your open contracts",
					status: 404,
				},
				{
					code: "TRACK_LIMIT",
					description: "You already track 4: untrack one first",
					status: 409,
				},
			],
			response: PlayerTrackingSchema,
			summary: "Track or untrack an item",
			tags: TAGS,
		}),
		requireUser,
		limit,
		idempotent({ required: false }),
		validate("param", itemParam),
		validate("json", trackBodySchema),
		async (c) => {
			const user = currentUser(c);
			const { id, kind } = c.req.valid("param");
			await trackItem(user.id, { id, kind }, c.req.valid("json").tracked);
			return c.json(await trackingOf(user.id));
		}
	);
