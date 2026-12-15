// Staff side of birthday gifts, mounted at /api/birthday-gifts/admin (the
// pattern of /api/secret-santa/admin). The gift log is the record of every
// gift; a wrapped one can be returned to its sender.
//
//   GET   /gifts              mod  every gift, newest first (?state=)
//   POST  /gifts/:id/return   mod  return a wrapped gift to its sender { reason }
import { Hono } from "hono";

import { type AppEnv, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffReturnGift } from "../../services/birthday-gifts/returns";
import { staffGiftLog } from "../../services/birthday-gifts/views";
import { actorOf } from "../admin/shared";
import {
	idParam,
	okSchema,
	staffLogQuery,
	staffLogSchema,
	staffReturnBody,
} from "./schemas";

const TAGS = ["birthday-gifts"];

export const birthdayGiftAdminRoutes = new Hono<AppEnv>()
	.use(requireRole("mod"))
	.get(
		"/gifts",
		describe({
			response: staffLogSchema,
			summary: "Birthday gift log (staff)",
			tags: TAGS,
		}),
		validate("query", staffLogQuery),
		async (c) => {
			const { state, ...page } = c.req.valid("query");
			return c.json(await staffGiftLog(page, state));
		}
	)
	.post(
		"/gifts/:id/return",
		describe({
			errors: [
				{ code: "GIFT_NOT_FOUND", status: 404 },
				{ code: "NOT_WRAPPED", status: 409 },
			],
			response: okSchema,
			summary: "Return a wrapped birthday gift to its sender (staff)",
			tags: TAGS,
		}),
		idempotent(),
		validate("param", idParam),
		validate("json", staffReturnBody),
		async (c) => {
			await staffReturnGift(
				actorOf(c),
				c.req.valid("param").id,
				c.req.valid("json").reason,
				new Date()
			);
			return c.json({ ok: true as const });
		}
	);
