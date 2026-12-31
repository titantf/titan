// The panel of a sponsored server for its owner and co-admins
// (titantf/titan#672). Every route reads the caller's rights on that one
// server again (services/servers/sponsored/access): root gets into each (#5077),
// anybody else, admins and mods included, gets 404. A co-admin does not change
// the co-admins. Every change writes a log row under the name of who made it,
// which staff see at /admin/logs. The maps they upload: ./sponsored-maps; their
// plugins: ./sponsored-plugins.
//   GET  /api/servers/sponsored/mine
//   GET  /api/servers/sponsored/:id
//   GET  /api/servers/sponsored/:id/machine
//   POST /api/servers/sponsored/:id/power
//   PUT  /api/servers/sponsored/:id/template
//   PUT  /api/servers/sponsored/:id/settings
//   PUT  /api/servers/sponsored/:id/co-admins
// Contract: @hype/contracts/sponsored-server-panel.
import {
	SPONSORED_CONNECTIONS,
	SPONSORED_POWER_ACTIONS,
	SPONSORED_ROLES,
	SPONSORED_SETTINGS,
} from "@hype/contracts/sponsored-server-panel";
import { CONFIG_VALUE_MAX } from "@hype/contracts/staff-server-configs";
import { POWER_REASON_MAX } from "@hype/contracts/staff-server-hosts";
import { SPONSORED_CO_ADMINS_MAX } from "@hype/contracts/staff-sponsored-servers";
import { steamId64Schema } from "@hype/contracts/tf2-shared/ids";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	forbidden,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { cleanText } from "../../lib/sanitize";
import { CONFIG_CHANGED } from "../../services/servers/configs/shared";
import { staffPlaceShape } from "../../services/servers/format";
import {
	HOST_NOT_CONNECTED,
	HOST_READ_ONLY,
	PLAYERS_ONLINE,
} from "../../services/servers/hosts";
import {
	HOST_REFUSED,
	HOST_UNREACHABLE,
} from "../../services/servers/hosts/client";
import { sponsoredAccess } from "../../services/servers/sponsored/access";
import {
	sponsoredMachine,
	sponsoredPower,
} from "../../services/servers/sponsored/machine";
import {
	mySponsoredServers,
	pickSponsoredTemplate,
	SPONSOR_NO_TEMPLATE,
	saveSponsoredSettings,
	setSponsoredCoAdmins,
	sponsoredPanel,
} from "../../services/servers/sponsored/panel";
import { TEMPLATE_NOT_OFFERED } from "../../services/servers/templates/sponsor";
import { callerOf, manage } from "./sponsored-caller";
import { sponsoredMapRoutes } from "./sponsored-maps";
import { sponsoredPluginRoutes } from "./sponsored-plugins";

const HOUR_MS = 60 * 60_000;

const person = z.object({
	avatar: z.string(),
	name: z.string(),
	steamId: z.string(),
});
const role = z.enum(SPONSORED_ROLES);
const mineResponse = z.object({
	items: z.array(
		z.object({
			...staffPlaceShape,
			id: z.string(),
			live: z
				.object({
					map: z.string(),
					players: z.number().int(),
					slots: z.number().int(),
				})
				.nullable(),
			role,
			templateName: z.string().nullable(),
		})
	),
});
const panelResponse = z.object({
	...staffPlaceShape,
	changes: z.array(
		z.object({
			at: z.string(),
			by: z.string(),
			id: z.string(),
			text: z.string(),
		})
	),
	coAdmins: z.array(person),
	id: z.string(),
	owner: person,
	paidUntil: z.string().nullable(),
	role,
	settings: z.array(
		z.object({
			name: z.string(),
			own: z.string().nullable(),
			standard: z.string().nullable(),
		})
	),
	settingsRevision: z.number().int(),
	template: z.object({ id: z.string(), name: z.string() }).nullable(),
	templates: z.array(
		z.object({
			description: z.string(),
			id: z.string(),
			mapPool: z.string().nullable(),
			name: z.string(),
		})
	),
});
const machineResponse = z.object({
	canPower: z.boolean(),
	connection: z.enum(SPONSORED_CONNECTIONS),
	playersOnline: z.number().int().nullable(),
	state: z
		.enum([
			"crashed",
			"installing",
			"running",
			"starting",
			"stopped",
			"stopping",
		])
		.nullable(),
	stats: z
		.object({
			cpuPercent: z.number(),
			diskTotalBytes: z.number(),
			diskUsedBytes: z.number(),
			memoryBytes: z.number(),
			memoryLimitBytes: z.number(),
			uptimeSeconds: z.number(),
		})
		.nullable(),
});

const idParam = z.object({ id: objectId });

export const sponsoredRoutes = new Hono<AppEnv>()
	.route("/", sponsoredMapRoutes)
	.route("/", sponsoredPluginRoutes)
	.get(
		"/mine",
		describe({
			response: mineResponse,
			summary: "The sponsored servers I own or run with their owner",
		}),
		requireUser,
		async (c) => c.json(await mySponsoredServers(callerOf(c)))
	)
	.get(
		"/:id",
		describe({
			response: panelResponse,
			summary: "The panel of my sponsored server",
		}),
		requireUser,
		validate("param", idParam),
		async (c) => {
			const { id } = c.req.valid("param");
			return c.json(
				await sponsoredPanel(await sponsoredAccess(callerOf(c), id))
			);
		}
	)
	.get(
		"/:id/machine",
		describe({
			response: machineResponse,
			summary: "Whether my sponsored server runs, and how busy it is",
		}),
		requireUser,
		rateLimit({ key: "servers.sponsored-machine", max: 60, windowMs: 60_000 }),
		validate("param", idParam),
		async (c) => {
			const { id } = c.req.valid("param");
			await sponsoredAccess(callerOf(c), id);
			return c.json(await sponsoredMachine(id));
		}
	)
	.post(
		"/:id/power",
		describe({
			errors: [
				HOST_NOT_CONNECTED,
				HOST_READ_ONLY,
				HOST_UNREACHABLE,
				HOST_REFUSED,
				PLAYERS_ONLINE,
			],
			response: z.object({ ok: z.literal(true), pending: z.boolean() }),
			summary:
				"Start, restart or stop my sponsored server. Refused while players are on unless forced with a reason.",
		}),
		requireUser,
		rateLimit({
			key: "servers.sponsored-power",
			max: 10,
			windowMs: 10 * 60_000,
		}),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				action: z.enum(SPONSORED_POWER_ACTIONS),
				force: z.boolean().default(false),
				reason: z
					.string()
					.max(POWER_REASON_MAX)
					.transform((s) => cleanText(s, POWER_REASON_MAX))
					.default(""),
			})
		),
		async (c) => {
			const { id } = c.req.valid("param");
			const { log } = await manage(c, id);
			return c.json(await sponsoredPower(id, c.req.valid("json"), log));
		}
	)
	.put(
		"/:id/template",
		describe({
			errors: [TEMPLATE_NOT_OFFERED],
			response: panelResponse,
			summary: "Put my sponsored server on another template",
		}),
		requireUser,
		rateLimit({
			key: "servers.sponsored-template",
			max: 20,
			windowMs: HOUR_MS,
		}),
		idempotent(),
		validate("param", idParam),
		validate("json", z.object({ templateId: objectId })),
		async (c) => {
			const { access, log } = await manage(c, c.req.valid("param").id);
			await pickSponsoredTemplate(access, c.req.valid("json").templateId, log);
			return c.json(await sponsoredPanel(access));
		}
	)
	.put(
		"/:id/settings",
		describe({
			errors: [CONFIG_CHANGED, SPONSOR_NO_TEMPLATE],
			response: panelResponse,
			summary: "Change game settings of my sponsored server",
		}),
		requireUser,
		rateLimit({
			key: "servers.sponsored-settings",
			max: 60,
			windowMs: HOUR_MS,
		}),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				/** `settingsRevision` of the panel these changes started from. */
				revision: z.number().int().min(0),
				values: z
					.array(
						z.object({
							name: z.string().max(64),
							/** Null: back to the standard value. */
							value: z.string().trim().max(CONFIG_VALUE_MAX).nullable(),
						})
					)
					.min(1)
					.max(SPONSORED_SETTINGS.length),
			})
		),
		async (c) => {
			const { access, log } = await manage(c, c.req.valid("param").id);
			const { revision, values } = c.req.valid("json");
			await saveSponsoredSettings(access, revision, values, log);
			return c.json(await sponsoredPanel(access));
		}
	)
	.put(
		"/:id/co-admins",
		describe({
			response: panelResponse,
			summary: "Set who runs my sponsored server with me (owner only)",
		}),
		requireUser,
		rateLimit({
			key: "servers.sponsored-co-admins",
			max: 30,
			windowMs: HOUR_MS,
		}),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				steamIds: z.array(steamId64Schema).max(SPONSORED_CO_ADMINS_MAX),
			})
		),
		async (c) => {
			const { id } = c.req.valid("param");
			const { access, log } = await manage(c, id);
			if (access.role === "co-admin") {
				throw forbidden("Only the owner can change the co-admins");
			}
			await setSponsoredCoAdmins(access, c.req.valid("json").steamIds, log);
			return c.json(
				await sponsoredPanel(await sponsoredAccess(callerOf(c), id))
			);
		}
	);
