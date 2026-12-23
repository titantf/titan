// What the RCON box and a machine's Console tab suggest while staff type
// (titantf/titan#1477). Same role and server limit as running a command.
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	objectId,
	requireRole,
	validate,
} from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import { assertServersWithinScope } from "../../../services/admin/server-scope";
import {
	rconCatalog,
	rconContext,
} from "../../../services/servers/rcon/suggestions";

const serverQuery = z.object({ serverId: objectId });

const catalogResponse = z.object({
	entries: z.array(
		z.object({
			args: z.string(),
			defaultValue: z.string().nullable(),
			description: z.string(),
			missing: z.boolean(),
			name: z.string(),
			source: z.enum(["sourcemod", "tf2", "titan"]),
			values: z.array(z.string()),
		})
	),
	maps: z.array(z.string()),
});
const contextResponse = z.object({
	players: z.array(z.object({ name: z.string(), steam3: z.string() })),
	recent: z.array(z.string()),
});

export const rconSuggestionRoutes = new Hono<AppEnv>()
	.get(
		"/rcon/catalog",
		describe({
			response: catalogResponse,
			summary: "Console commands, settings and maps for one server",
		}),
		requireRole("admin"),
		validate("query", serverQuery),
		async (c) => {
			const { serverId } = c.req.valid("query");
			await assertServersWithinScope(staffActorOf(c), [serverId]);
			return c.json(await rconCatalog(serverId));
		}
	)
	.get(
		"/rcon/context",
		describe({
			response: contextResponse,
			summary: "Players on one server and your own last console commands",
		}),
		requireRole("admin"),
		validate("query", serverQuery),
		async (c) => {
			const { serverId } = c.req.valid("query");
			await assertServersWithinScope(staffActorOf(c), [serverId]);
			return c.json(await rconContext(serverId, String(currentUser(c).id)));
		}
	);
