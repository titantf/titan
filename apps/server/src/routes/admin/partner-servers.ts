// Partner servers (titantf/titan#1146) for staff. Mounted at /api/admin by
// ../admin.ts.
//
//   GET  /partner-servers              admin  every partner server, newest first
//   POST /partner-servers              admin  register one (answers its key, shown once)
//   PATCH /partner-servers/:id         admin  tier, note, pause or resume, titanStaff
//                                             (titan's staff are admins there, #57)
//   POST /partner-servers/:id/rotate   admin  a new key (the old one stops at once)
//   POST /partner-servers/:id/revoke   admin  for good
//
// The key answers are never stored for idempotent replay (`maxStoredBytes: 0`):
// a retry with the same Idempotency-Key gets 409 instead of the key again.
import {
	partnerServerCreateSchema,
	partnerServerKeySchema,
	partnerServerSchema,
	partnerServerUpdateSchema,
} from "@hype/contracts/partner-xp";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, rateLimit, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	createPartnerServer,
	listPartnerServers,
	revokePartnerServer,
	rotatePartnerKey,
	updatePartnerServer,
} from "../../services/partner-xp/staff";
import { actorOf, idParam } from "./shared";

const readLimit = rateLimit({
	key: "admin.partner-servers.read",
	max: 120,
	store: "memory",
	windowMs: 60_000,
});

const writeLimit = rateLimit({
	key: "admin.partner-servers.write",
	max: 30,
	store: "memory",
	windowMs: 60_000,
});

const notFoundError = [{ code: "NOT_FOUND", status: 404 }] as const;

export const partnerServersAdminRoutes = new Hono<AppEnv>()
	.get(
		"/partner-servers",
		describe({
			response: z.array(partnerServerSchema),
			summary: "Every partner server, newest first",
		}),
		requireRole("admin"),
		readLimit,
		async (c) => c.json(await listPartnerServers())
	)
	.post(
		"/partner-servers",
		describe({
			description:
				"Registers a server Titan does not run. The answer holds its key once; only a hash is stored.",
			response: partnerServerKeySchema,
			status: 201,
			summary: "Register a partner server",
		}),
		requireRole("admin"),
		writeLimit,
		idempotent({ maxStoredBytes: 0 }),
		validate("json", partnerServerCreateSchema),
		async (c) =>
			c.json(await createPartnerServer(actorOf(c), c.req.valid("json")), 201)
	)
	.patch(
		"/partner-servers/:id",
		describe({
			description:
				"`titanStaff: true` makes Titan's staff SourceMod admins on the partner server (titan-partner pulls them from `GET /api/partner/v1/staff`); turn it on only for partners Titan trusts, such as Renown and its Attack on Teufort servers.",
			errors: [...notFoundError],
			response: partnerServerSchema,
			summary:
				"Change a partner server's tier or note, pause or resume it, or make Titan's staff admins there",
		}),
		requireRole("admin"),
		writeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", partnerServerUpdateSchema),
		async (c) =>
			c.json(
				await updatePartnerServer(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	)
	.post(
		"/partner-servers/:id/rotate",
		describe({
			errors: [...notFoundError],
			response: partnerServerKeySchema,
			summary: "Give a partner server a new key (the old one stops at once)",
		}),
		requireRole("admin"),
		writeLimit,
		idempotent({ maxStoredBytes: 0 }),
		validate("param", idParam),
		async (c) =>
			c.json(await rotatePartnerKey(actorOf(c), c.req.valid("param").id))
	)
	.post(
		"/partner-servers/:id/revoke",
		describe({
			errors: [...notFoundError],
			response: partnerServerSchema,
			summary: "Revoke a partner server for good",
		}),
		requireRole("admin"),
		writeLimit,
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(await revokePartnerServer(actorOf(c), c.req.valid("param").id))
	);
