// Reload a plugin, the phrases or a config on running game servers
// (titantf/titan#1076). It stops a plugin while people play, so it is for
// admins, only on servers in the admin's own scope, and in the staff log.
// Rules: ../../../services/servers/reload.
import {
	RELOAD_CFG_MAX,
	RELOAD_COMMANDS_MAX,
	RELOAD_SERVERS_MAX,
	reloadProblem,
} from "@hype/contracts/staff-server-reload";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	badRequest,
	objectId,
	rateLimit,
	requireRole,
	validate,
} from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import { logStaffAction } from "../../../services/admin/logs";
import { assertServersWithinScope } from "../../../services/admin/server-scope";
import { staffPlaceShape } from "../../../services/servers/format";
import { reloadStatus, sendReload } from "../../../services/servers/reload";

const reloadBody = z.object({
	cfg: z.string().max(RELOAD_CFG_MAX).default(""),
	duringRun: z.boolean().default(false),
	phrases: z.boolean().default(false),
	plugin: z.string().max(200).default(""),
	serverIds: z.array(objectId).min(1).max(RELOAD_SERVERS_MAX),
});

const statusQuery = z.object({
	/** Command ids, with commas between them. */
	ids: z
		.string()
		.max(RELOAD_SERVERS_MAX * RELOAD_COMMANDS_MAX * 25)
		.regex(/^[a-f0-9]{24}(?:,[a-f0-9]{24})*$/, "Use ids with commas between"),
});

const sentResponse = z.object({
	commands: z.array(z.string()),
	servers: z.array(
		z.object({
			...staffPlaceShape,
			commandIds: z.array(z.string()),
			held: z.boolean(),
			id: z.string(),
		})
	),
});

const statusResponse = z.object({
	items: z.array(
		z.object({
			answer: z.string().nullable(),
			id: z.string(),
			taken: z.boolean(),
		})
	),
});

export const pluginReloadRoutes = new Hono<AppEnv>()
	.get(
		"/plugin-reloads",
		describe({
			response: statusResponse,
			summary: "What the servers answered to the reloads you sent",
		}),
		requireRole("admin"),
		validate("query", statusQuery),
		async (c) => {
			const ids = c.req.valid("query").ids.split(",");
			return c.json(await reloadStatus(ids, staffActorOf(c)));
		}
	)
	.post(
		"/plugin-reloads",
		describe({
			response: sentResponse,
			status: 201,
			summary:
				"Reload a plugin, the phrases or a config on running game servers",
		}),
		requireRole("admin"),
		rateLimit({ key: "servers.plugin-reloads", max: 20, windowMs: 60_000 }),
		idempotent(),
		validate("json", reloadBody),
		async (c) => {
			const staff = staffActorOf(c);
			const body = c.req.valid("json");
			const problem = reloadProblem(body);
			if (problem) {
				throw badRequest(problem);
			}
			await assertServersWithinScope(staff, body.serverIds);
			const sent = await sendReload(body, staff);
			const reached = sent.servers.filter((s) => s.commandIds.length > 0);
			if (reached.length > 0) {
				await logStaffAction(
					staff,
					`reloaded on ${reached.map((s) => s.name).join(", ")}: ${sent.commands.join("; ")}`,
					{ hostname: "RCON" }
				);
			}
			return c.json(sent, 201);
		}
	);
