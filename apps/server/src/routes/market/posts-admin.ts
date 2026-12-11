// Trade posts: staff tools. Mounted by ./posts.ts at /api/market/posts/admin.
//
//   POST /:id/close   mod: close a post with a reason (audit log + notification)
import { staffReasonSchema } from "@hype/contracts/admin";
import type { TradePost } from "@hype/contracts/trade-posts";
import { tradePostSchema } from "@hype/contracts/trade-posts";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { currentUser, objectId, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import { staffClosePost } from "../../services/market/trade-post-sweep";
import { toPostView } from "../../services/market/trade-post-views";

export const tradePostAdminRoutes = new Hono<AppEnv>()
	.use(requireRole("mod"))
	.post(
		"/:id/close",
		describe({
			response: tradePostSchema,
			summary:
				"Staff: close a trade post with a reason (logged, poster notified)",
		}),
		idempotent(),
		validate("param", z.object({ id: objectId })),
		validate("json", staffReasonSchema),
		async (c) => {
			const post = await staffClosePost(
				staffActorOf(c),
				c.req.valid("param").id,
				c.req.valid("json").reason
			);
			const body: TradePost = await toPostView(post, currentUser(c).id);
			return c.json(body);
		}
	);
