// Work package: partner-xp
//
// The partner-server link (titantf/titan#1146): servers titan does not run
// report what their players did and titan pays its XP. Mounted at
// /api/partner/v1.
//
//   POST /xp-reports   one signed XP report (the titan-partner plugin)
//   GET  /staff        titan's staff, SourceMod admins on partners titan
//                      trusts (Renown, AOT; titantf/titan#57)
//
// No session and no cookie is read: the credential is the HMAC of the payload
// with the server's key (services/partner-xp/keys.ts), and the path is exempt
// from the origin check for cookie-less Bearer requests (lib/http.ts `csrf`).
// Staff register servers and hand out keys at /api/admin/partner-servers.
import {
	PARTNER_HEADERS,
	partnerReportBodySchema,
	partnerReportResultSchema,
	partnerStaffSchema,
} from "@hype/contracts/partner-xp";
import { Hono } from "hono";

import { badRequest, unauthorized } from "../lib/errors";
import { type AppEnv, rateLimit } from "../lib/http";
import { describe, documentAuth } from "../lib/route-meta";
import {
	acceptPartnerReport,
	partnerHeadersUsable,
} from "../services/partner-xp/report";
import { partnerStaffFor } from "../services/partner-xp/titan-staff";

export const partnerRoutes = new Hono<AppEnv>()
	.post(
		"/xp-reports",
		describe({
			description:
				"Called by the titan-partner SourceMod plugin only. Headers: `Authorization: Bearer tpk_<partner id>`, `x-titan-timestamp` (unix seconds, within 5 minutes) and `x-titan-signature`, the hex HMAC-SHA256 of `titan-partner-v1\\n<partner id>\\n<timestamp>\\n<sha256 hex of payload>` keyed with the sha256 hex of the key's secret part. The body is `{ payload }`, the report as a JSON string. A report id is paid once: a retry answers the stored result with `duplicate: true`. A paused server is answered 403 (keep the report and retry later), an unknown or revoked key or a bad signature 401.",
			errors: [
				{ code: "UNAUTHORIZED", status: 401 },
				{ code: "INVALID_REPORT", status: 400 },
				{ code: "PARTNER_PAUSED", status: 403 },
			],
			response: partnerReportResultSchema,
			summary: "Partner server XP report",
			tags: ["partner"],
		}),
		documentAuth({ role: "partner-server", schemes: ["partner"] }),
		// Before the signature check, so guesses are limited too.
		rateLimit({
			by: "ip",
			key: "partner.xp-reports",
			max: 60,
			store: "memory",
			windowMs: 60_000,
		}),
		async (c) => {
			const authorization = c.req.header("authorization");
			const timestamp = c.req.header(PARTNER_HEADERS.timestamp);
			const now = new Date();
			if (
				!partnerHeadersUsable(
					authorization,
					timestamp,
					Math.floor(now.getTime() / 1000)
				)
			) {
				throw unauthorized("Invalid partner signature");
			}
			let json: unknown;
			try {
				json = await c.req.json();
			} catch {
				json = undefined;
			}
			const body = partnerReportBodySchema.safeParse(json);
			if (!body.success) {
				throw badRequest("Body must be { payload: string }");
			}
			const result = await acceptPartnerReport(
				{
					authorization,
					payload: body.data.payload,
					signature: c.req.header(PARTNER_HEADERS.signature),
					timestamp,
				},
				now
			);
			return c.json(result);
		}
	)
	.get(
		"/staff",
		describe({
			description:
				"Called by the titan-partner SourceMod plugin only (titantf/titan#57). Signed like `POST /xp-reports`, with the empty string as the payload. Answers Titan's staff with the SourceMod flags they hold on Titan's own servers (grants for every server only, never `z`), for the plugin to make them admins. `enabled` is false and the list empty until Titan staff turn `titanStaff` on for the partner server. An unknown or revoked key or a bad signature is answered 401.",
			errors: [{ code: "UNAUTHORIZED", status: 401 }],
			response: partnerStaffSchema,
			summary: "Titan staff for a partner server",
			tags: ["partner"],
		}),
		documentAuth({ role: "partner-server", schemes: ["partner"] }),
		rateLimit({
			by: "ip",
			key: "partner.staff",
			max: 30,
			store: "memory",
			windowMs: 60_000,
		}),
		async (c) =>
			c.json(
				await partnerStaffFor({
					authorization: c.req.header("authorization"),
					signature: c.req.header(PARTNER_HEADERS.signature),
					timestamp: c.req.header(PARTNER_HEADERS.timestamp),
				})
			)
	);
