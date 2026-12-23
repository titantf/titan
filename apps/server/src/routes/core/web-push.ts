// Browser notifications (/api/core/web-push, #1532): the browsers of the
// signed-in account that turned them on. Contracts: @hype/contracts/push.
import {
	registerWebPushSchema,
	removeWebPushSchema,
	type WebPushConfig,
} from "@hype/contracts/push";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	getClientIp,
	HttpError,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { networkKey } from "../../lib/network-key";
import { describe } from "../../lib/route-meta";
import { vapidKeys } from "../../services/push/web-push";
import {
	registerWebPush,
	removeWebPush,
} from "../../services/push/web-subscriptions";

export const webPushRoutes = new Hono<AppEnv>()
	/** GET /api/core/web-push → WebPushConfig (`publicKey` null = not set up here). */
	.get(
		"/",
		describe({
			response: z.object({ publicKey: z.string().nullable() }),
			summary: "Key a browser needs to turn notifications on",
		}),
		requireUser,
		(c) =>
			c.json({
				publicKey: vapidKeys()?.publicKey ?? null,
			} satisfies WebPushConfig)
	)
	/**
	 * POST /api/core/web-push { endpoint, keys, phone } — save (upsert) this
	 * browser. The site repeats it on later visits.
	 */
	.post(
		"/",
		describe({
			response: z.object({ ok: z.literal(true) }),
			summary: "Turn notifications on in this browser",
		}),
		requireUser,
		rateLimit({ key: "core.web-push", max: 60, windowMs: 60 * 60_000 }),
		idempotent({ required: false }),
		validate("json", registerWebPushSchema),
		async (c) => {
			const sessionId = c.get("session")?.id;
			if (!(sessionId && vapidKeys())) {
				throw new HttpError(
					503,
					"WEB_PUSH_UNAVAILABLE",
					"Browser notifications are not available right now"
				);
			}
			await registerWebPush(
				{
					network: networkKey(getClientIp(c)),
					sessionId,
					userId: currentUser(c).id,
				},
				c.req.valid("json")
			);
			return c.json({ ok: true as const });
		}
	)
	/**
	 * POST /api/core/web-push/remove { endpoint } — turn them off in this
	 * browser (the switch, or signing out). A body, because the endpoint is a
	 * long secret URL. `removed` is false when nothing matched.
	 */
	.post(
		"/remove",
		describe({
			response: z.object({ removed: z.boolean() }),
			summary: "Turn notifications off in this browser",
		}),
		requireUser,
		rateLimit({ key: "core.web-push.remove", max: 60, windowMs: 60 * 60_000 }),
		idempotent({ required: false }),
		validate("json", removeWebPushSchema),
		async (c) =>
			c.json({
				removed: await removeWebPush(
					currentUser(c).id,
					c.req.valid("json").endpoint
				),
			})
	);
