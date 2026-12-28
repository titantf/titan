// Plugins on the panel of a sponsored server (titantf/titan#672): the owner
// and the co-admins upload a SourceMod plugin with its source, see what staff
// said, and take an approved one off the server. As on the rest of the panel
// (./sponsored), the caller's rights are read again on every request and
// anybody else gets 404. Staff decide at /api/servers/admin/sponsored-plugins
// (./admin/sponsored-plugins).
//   GET    /api/servers/sponsored/:id/plugins
//   POST   /api/servers/sponsored/plugin-upload
//   DELETE /api/servers/sponsored/:id/plugins/:uploadId
//   POST   /api/servers/sponsored/:id/plugins/:uploadId/remove
// Contract: @hype/contracts/sponsored-plugin-uploads.
import {
	SPONSORED_PLUGIN_FILE_KINDS,
	SPONSORED_PLUGIN_ROLLOUTS,
	SPONSORED_PLUGIN_STATES,
} from "@hype/contracts/sponsored-plugin-uploads";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import { sponsoredAccess } from "../../services/servers/sponsored/access";
import {
	SPONSORED_PLUGIN_DECIDED,
	SPONSORED_PLUGIN_NOT_IN_USE,
	SPONSORED_PLUGIN_REFUSED,
	SPONSORED_PLUGIN_TAKEN,
	SPONSORED_PLUGINS_FULL,
} from "../../services/servers/sponsored/plugin-shared";
import {
	createSponsoredPlugin,
	removeSponsoredPlugin,
	sponsoredPlugins,
	withdrawSponsoredPlugin,
} from "../../services/servers/sponsored/plugin-uploads";
import { filesOf } from "./admin/plugin-uploads-schema";
import { callerOf, manage } from "./sponsored-caller";

const HOUR_MS = 60 * 60_000;

const pluginResponse = z.object({
	createdAt: z.string(),
	decidedAt: z.string().nullable(),
	files: z.array(
		z.object({
			kind: z.enum(SPONSORED_PLUGIN_FILE_KINDS),
			name: z.string(),
			path: z.string().nullable(),
			size: z.number(),
		})
	),
	id: z.string(),
	message: z.string(),
	name: z.string(),
	reason: z.string(),
	rollout: z.enum(SPONSORED_PLUGIN_ROLLOUTS).nullable(),
	state: z.enum(SPONSORED_PLUGIN_STATES),
	uploadedBy: z.string(),
	version: z.string(),
});

const idParam = z.object({ id: objectId });
const uploadParam = z.object({ id: objectId, uploadId: objectId });
const uploadQuery = z.object({ serverId: objectId });
const uploadForm = z.object({
	files: z
		.array(z.file())
		.describe("Each .smx with its .sp source, and the files they need"),
	paths: z
		.string()
		.optional()
		.describe("JSON list with one path per file, for files in folders"),
});

export const sponsoredPluginRoutes = new Hono<AppEnv>()
	.get(
		"/:id/plugins",
		describe({
			response: z.object({ items: z.array(pluginResponse) }),
			summary: "The plugins uploaded for my sponsored server",
		}),
		requireUser,
		validate("param", idParam),
		async (c) => {
			const access = await sponsoredAccess(
				callerOf(c),
				c.req.valid("param").id
			);
			return c.json(await sponsoredPlugins(access));
		}
	)
	.post(
		"/plugin-upload",
		describe({
			description:
				"One plugin with its source, at most 8 MB together. It is checked and then waits for staff.",
			errors: [
				SPONSORED_PLUGIN_REFUSED,
				SPONSORED_PLUGIN_TAKEN,
				SPONSORED_PLUGINS_FULL,
			],
			request: uploadForm,
			response: pluginResponse,
			status: 201,
			summary: "Upload a plugin for my sponsored server",
		}),
		requireUser,
		rateLimit({ key: "servers.sponsored-plugins", max: 20, windowMs: HOUR_MS }),
		validate("query", uploadQuery),
		async (c, next) => {
			// Before the body is read: nobody else gets to send 8 MB.
			await sponsoredAccess(callerOf(c), c.req.valid("query").serverId);
			await next();
		},
		idempotent(),
		async (c) => {
			const { access, log } = await manage(c, c.req.valid("query").serverId);
			const files = await filesOf(await c.req.parseBody({ all: true }));
			return c.json(
				await createSponsoredPlugin(access, files, staffActorOf(c), log),
				201
			);
		}
	)
	.delete(
		"/:id/plugins/:uploadId",
		describe({
			errors: [SPONSORED_PLUGIN_DECIDED],
			response: z.object({ ok: z.literal(true) }),
			summary: "Withdraw an uploaded plugin before staff decided on it",
		}),
		requireUser,
		rateLimit({
			key: "servers.sponsored-plugin-delete",
			max: 60,
			windowMs: HOUR_MS,
		}),
		idempotent(),
		validate("param", uploadParam),
		async (c) => {
			const { id, uploadId } = c.req.valid("param");
			const { access, log } = await manage(c, id);
			await withdrawSponsoredPlugin(access, uploadId, log);
			return c.json({ ok: true as const });
		}
	)
	.post(
		"/:id/plugins/:uploadId/remove",
		describe({
			description:
				"The server stops loading it at the next map change. To use it again, upload it again.",
			errors: [SPONSORED_PLUGIN_NOT_IN_USE],
			response: z.object({ ok: z.literal(true) }),
			summary: "Take an approved plugin off my sponsored server",
		}),
		requireUser,
		rateLimit({
			key: "servers.sponsored-plugin-remove",
			max: 60,
			windowMs: HOUR_MS,
		}),
		idempotent(),
		validate("param", uploadParam),
		async (c) => {
			const { id, uploadId } = c.req.valid("param");
			const { access, log } = await manage(c, id);
			await removeSponsoredPlugin(access, uploadId, log);
			return c.json({ ok: true as const });
		}
	);
