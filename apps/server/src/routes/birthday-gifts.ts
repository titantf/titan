// Birthday gifts between friends. Mounted at /api/birthday-gifts by ./index.ts.
//
//   GET   /friends     user   friends whose birthday gift window is open
//   GET   /giftable    user   your copies, each with why it cannot be given
//   POST  /            user   wrap and send a gift (inventory items only)
//   GET   /received    user   presents you received (wrapped ones stay a surprise)
//   GET   /sent        user   gifts you sent, with their state
//   POST  /:id/open    user   unwrap a present: the contents are yours
//   /admin/*           staff  ./birthday-gifts/admin.ts
import type {
	BirthdayFriendList,
	BirthdayGiftResult,
} from "@hype/contracts/birthday-gifts";
import {
	BIRTHDAY_GIFT_OPENS_PER_MINUTE,
	BIRTHDAY_GIFT_SENDS_PER_HOUR,
	BIRTHDAY_GIFTABLE_MAX,
} from "@hype/contracts/birthday-gifts";
import { cursorQuerySchema, parsePage } from "@hype/db/lib/pagination";
import { Hono } from "hono";

import {
	type AppContext,
	type AppEnv,
	currentProfile,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import type { GiftActor } from "../services/birthday-gifts/common";
import { birthdayFriends } from "../services/birthday-gifts/friends";
import { openGift } from "../services/birthday-gifts/open";
import { sendGift } from "../services/birthday-gifts/send";
import { listGiftable, listGifts } from "../services/birthday-gifts/views";
import { birthdayGiftAdminRoutes } from "./birthday-gifts/admin";
import {
	friendListSchema,
	giftableQuery,
	giftableSchema,
	giftListSchema,
	giftResultSchema,
	idParam,
	sendBody,
} from "./birthday-gifts/schemas";

const TAGS = ["birthday-gifts"];

/** The signed-in player (401 / 404 when missing). */
function actorOf(c: AppContext): GiftActor {
	const user = currentUser(c);
	const profile = currentProfile(c);
	return {
		name: profile.name || user.name,
		steamId: profile.steamId,
		userId: user.id,
	};
}

const sendLimit = rateLimit({
	key: "birthday-gifts.send",
	max: BIRTHDAY_GIFT_SENDS_PER_HOUR,
	windowMs: 3_600_000,
});

const openLimit = rateLimit({
	key: "birthday-gifts.open",
	max: BIRTHDAY_GIFT_OPENS_PER_MINUTE,
	windowMs: 60_000,
});

const SEND_ERRORS = [
	{ code: "PLAYER_NOT_FOUND", status: 404 },
	{ code: "SELF", status: 400 },
	{ code: "NOT_FRIENDS", status: 403 },
	{ code: "FRIEND_TOO_NEW", status: 403 },
	{ code: "PRIVATE_PROFILE", status: 403 },
	{ code: "NO_BIRTHDAY", status: 409 },
	{ code: "NOT_BIRTHDAY", status: 409 },
	{ code: "BANNED", status: 403 },
	{ code: "PARTNER_BANNED", status: 409 },
	{ code: "ALREADY_SENT", status: 409 },
	{ code: "GIFT_SIZE", status: 400 },
	{ code: "ITEM_UNAVAILABLE", status: 409 },
	{ code: "ITEM_LOCKED", status: 409 },
	{ code: "ITEM_NOT_GIFTABLE", status: 400 },
];

export const birthdayGiftRoutes = new Hono<AppEnv>()
	.get(
		"/friends",
		describe({
			response: friendListSchema,
			summary: "Your friends whose birthday gift window is open",
			tags: TAGS,
		}),
		requireUser,
		async (c) => {
			const body: BirthdayFriendList = {
				items: await birthdayFriends(currentUser(c).id, new Date()),
			};
			return c.json(body);
		}
	)
	.get(
		"/giftable",
		describe({
			response: giftableSchema,
			summary: "Your inventory copies, with why each cannot be given",
			tags: TAGS,
		}),
		requireUser,
		validate("query", giftableQuery),
		async (c) =>
			c.json(
				await listGiftable(
					currentUser(c).id,
					parsePage(c.req.valid("query"), { maxLimit: BIRTHDAY_GIFTABLE_MAX })
				)
			)
	)
	.post(
		"/",
		describe({
			errors: SEND_ERRORS,
			response: giftResultSchema,
			status: 201,
			summary:
				"Send a friend a birthday gift: the items leave your inventory at once",
			tags: TAGS,
		}),
		requireUser,
		sendLimit,
		idempotent(),
		validate("json", sendBody),
		async (c) => {
			const body: BirthdayGiftResult = {
				gift: await sendGift(actorOf(c), c.req.valid("json"), new Date()),
			};
			return c.json(body, 201);
		}
	)
	.get(
		"/received",
		describe({
			response: giftListSchema,
			summary: "Presents you received, newest first",
			tags: TAGS,
		}),
		requireUser,
		validate("query", cursorQuerySchema),
		async (c) =>
			c.json(
				await listGifts(currentUser(c).id, "received", c.req.valid("query"))
			)
	)
	.get(
		"/sent",
		describe({
			response: giftListSchema,
			summary: "Birthday gifts you sent, newest first",
			tags: TAGS,
		}),
		requireUser,
		validate("query", cursorQuerySchema),
		async (c) =>
			c.json(await listGifts(currentUser(c).id, "sent", c.req.valid("query")))
	)
	.post(
		"/:id/open",
		describe({
			errors: [
				{ code: "GIFT_NOT_FOUND", status: 404 },
				{ code: "GIFT_RETURNED", status: 409 },
				{ code: "BANNED", status: 403 },
				{ code: "PARTNER_BANNED", status: 409 },
			],
			response: giftResultSchema,
			summary: "Unwrap a present: its contents move to your account",
			tags: TAGS,
		}),
		requireUser,
		openLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const body: BirthdayGiftResult = {
				gift: await openGift(actorOf(c), c.req.valid("param").id, new Date()),
			};
			return c.json(body);
		}
	)
	.route("/admin", birthdayGiftAdminRoutes);
