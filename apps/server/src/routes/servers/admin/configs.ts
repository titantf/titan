// Game modes and server configs: plugins and settings for all servers, per game
// mode, per server and per map (titantf/titan#1746). Mods can look; admins and
// up create, edit, restore and delete, staff limited to some servers only what
// reaches no other. Which templates use a game mode: ./templates. An edit sends
// the revision it started from, so two people cannot overwrite each other, and
// reaches the servers at their next map change. The game modes of the Multi-Mod
// files are imported here too (titantf/titan#690).
import { isPoolMap, POOL_MAP_HINT } from "@hype/contracts/staff-map-pools";
import {
	CONFIG_DESCRIPTION_MAX,
	CONFIG_LEVELS,
	CONFIG_MAPS_MAX,
	CONFIG_MATCHES_MAX,
	CONFIG_NAME_MAX,
	CONFIG_PLUGINS_MAX,
	CONFIG_SETTINGS_MAX,
	parseConfigKey,
} from "@hype/contracts/staff-server-configs";
import { type Context, Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	objectId,
	requireRole,
	validate,
} from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import { logStaffAction } from "../../../services/admin/logs";
import { assertServersWithinScope } from "../../../services/admin/server-scope";
import {
	configResult,
	createPack,
	deletePack,
	listVersions,
	restoreVersion,
	saveConfig,
} from "../../../services/servers/configs";
import {
	importMultiMod,
	listMultiMod,
} from "../../../services/servers/configs/multi-mod";
import {
	CONFIG_CHANGED,
	getConfig,
	type LogSave,
	listConfigs,
	PACK_IN_USE,
	PACK_NAME_TAKEN,
	PACKS_CLASH,
} from "../../../services/servers/configs/shared";
import { staffPlaceShape } from "../../../services/servers/format";
import type { MayChange } from "../../../services/servers/templates/shared";
import { text } from "./shared";
import { okResponse } from "./staff-content";

/** The rules of names and values are `configProblem`: one answer, in words. */
const word = z.string().trim().max(400);
const plugins = z
	.array(z.object({ name: word, on: z.boolean() }))
	.max(CONFIG_PLUGINS_MAX);
const settings = z
	.array(z.object({ name: word, value: word }))
	.max(CONFIG_SETTINGS_MAX);
const maps = z
	.array(z.object({ map: word, plugins, settings }))
	.max(CONFIG_MAPS_MAX);
const matches = z.array(word).max(CONFIG_MATCHES_MAX);
const packName = text(CONFIG_NAME_MAX).pipe(
	z.string().min(1, "Give the game mode a name")
);
const description = text(CONFIG_DESCRIPTION_MAX);

const keyParam = z.object({
	key: z
		.string()
		.refine((key) => parseConfigKey(key) !== null, "Not a config key"),
});

const pluginsResponse = z.array(
	z.object({ name: z.string(), on: z.boolean() })
);
const settingsResponse = z.array(
	z.object({ name: z.string(), value: z.string() })
);
const summaryResponse = z.object({
	description: z.string(),
	key: z.string(),
	kind: z.enum(["all", "pack", "server"]),
	mapCount: z.number().int(),
	matches: z.array(z.string()),
	name: z.string(),
	pluginCount: z.number().int(),
	revision: z.number().int(),
	settingCount: z.number().int(),
	updatedAt: z.string().nullable(),
});
const configResponse = summaryResponse.extend({
	maps: z.array(
		z.object({
			map: z.string(),
			plugins: pluginsResponse,
			settings: settingsResponse,
		})
	),
	plugins: pluginsResponse,
	settings: settingsResponse,
});
const listResponse = z.object({
	items: z.array(summaryResponse),
	servers: z.array(
		z.object({
			...staffPlaceShape,
			enabled: z.boolean(),
			id: z.string(),
		})
	),
});
const versionsResponse = z.object({
	items: z.array(
		z.object({
			change: z.string(),
			createdAt: z.string().nullable(),
			revision: z.number().int(),
		})
	),
});
const multiModResponse = z.object({
	items: z.array(
		z.object({
			/** The game mode that has its name or one of its maps. */
			existing: z.object({ key: z.string(), name: z.string() }).nullable(),
			/** Lines of the files that a game mode cannot hold. */
			leftOut: z.array(z.string()),
			mapCount: z.number().int(),
			matches: z.array(z.string()),
			name: z.string(),
			pluginCount: z.number().int(),
			settingCount: z.number().int(),
		})
	),
});
const resolvedValues = z.array(
	z.object({
		from: z.enum(CONFIG_LEVELS),
		name: z.string(),
		replaced: z.array(
			z.object({ from: z.enum(CONFIG_LEVELS), value: z.string() })
		),
		value: z.string(),
	})
);
const resultResponse = z.object({
	pack: z.object({ key: z.string(), name: z.string() }).nullable(),
	plugins: resolvedValues,
	settings: resolvedValues,
	template: z.object({ id: z.string(), name: z.string() }).nullable(),
});

/** The staff log row of a save, written in its transaction. */
const logAs =
	(c: Context<AppEnv>): LogSave =>
	(action, session) =>
		logStaffAction(staffActorOf(c), action, { session });

/** Staff limited to some servers save only what reaches no other server. */
const scopeOf =
	(c: Context<AppEnv>): MayChange =>
	(serverIds) =>
		assertServersWithinScope(staffActorOf(c), serverIds);

export const configRoutes = new Hono<AppEnv>()
	.get(
		"/configs",
		describe({
			response: listResponse,
			summary: "Game modes, and the config of all servers and of each server",
		}),
		requireRole("mod"),
		async (c) => c.json(await listConfigs())
	)
	.get(
		"/configs/result",
		describe({
			response: resultResponse,
			summary: "What a server would run on a map, and where each value is from",
		}),
		requireRole("mod"),
		validate(
			"query",
			z.object({
				map: z.string().trim().refine(isPoolMap, POOL_MAP_HINT),
				server: objectId,
			})
		),
		async (c) => {
			const { map, server } = c.req.valid("query");
			return c.json(await configResult(server, map));
		}
	)
	.get(
		"/configs/multi-mod",
		describe({
			response: multiModResponse,
			summary: "Game modes of the Multi-Mod files, and which are here already",
		}),
		requireRole("mod"),
		async (c) => c.json(await listMultiMod())
	)
	.post(
		"/configs/multi-mod",
		describe({
			response: multiModResponse.extend({ created: z.array(z.string()) }),
			summary: "Create the game modes of the Multi-Mod files that are missing",
		}),
		requireRole("admin"),
		idempotent(),
		async (c) => c.json(await importMultiMod(logAs(c)))
	)
	.post(
		"/configs/packs",
		describe({
			errors: [PACK_NAME_TAKEN],
			response: configResponse,
			status: 201,
			summary: "Create a game mode",
		}),
		requireRole("admin"),
		idempotent(),
		validate(
			"json",
			z.object({
				description: description.default(""),
				maps: maps.default([]),
				matches: matches.default([]),
				name: packName,
				plugins: plugins.default([]),
				settings: settings.default([]),
			})
		),
		async (c) => c.json(await createPack(c.req.valid("json"), logAs(c)), 201)
	)
	.get(
		"/configs/:key",
		describe({
			response: configResponse,
			summary: "One config: `all`, `pack-<id>` or `server-<id>`",
		}),
		requireRole("mod"),
		validate("param", keyParam),
		async (c) => c.json(await getConfig(c.req.valid("param").key))
	)
	.patch(
		"/configs/:key",
		describe({
			errors: [PACK_NAME_TAKEN, CONFIG_CHANGED, PACKS_CLASH],
			response: configResponse,
			summary: "Save the plugins, settings or maps of a config",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", keyParam),
		validate(
			"json",
			z.object({
				description: description.optional(),
				maps: maps.optional(),
				matches: matches.optional(),
				name: packName.optional(),
				plugins: plugins.optional(),
				/** The revision this edit started from; 0 for the first save. */
				revision: z.number().int().min(0),
				settings: settings.optional(),
			})
		),
		async (c) => {
			const { revision, ...next } = c.req.valid("json");
			return c.json(
				await saveConfig(
					c.req.valid("param").key,
					revision,
					next,
					logAs(c),
					scopeOf(c)
				)
			);
		}
	)
	.delete(
		"/configs/:key",
		describe({
			errors: [PACK_IN_USE],
			response: okResponse,
			summary: "Delete a game mode no template uses",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", keyParam),
		async (c) => {
			await deletePack(c.req.valid("param").key, logAs(c));
			return c.json({ ok: true as const });
		}
	)
	.get(
		"/configs/:key/versions",
		describe({
			response: versionsResponse,
			summary: "Saved versions of a config, newest first",
		}),
		requireRole("mod"),
		validate("param", keyParam),
		async (c) => c.json({ items: await listVersions(c.req.valid("param").key) })
	)
	.post(
		"/configs/:key/restore",
		describe({
			errors: [CONFIG_CHANGED, PACK_NAME_TAKEN, PACKS_CLASH],
			response: configResponse,
			summary: "Go back to an older version of a config",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", keyParam),
		validate(
			"json",
			z.object({
				revision: z.number().int().min(1),
				version: z.number().int().min(1),
			})
		),
		async (c) => {
			const { revision, version } = c.req.valid("json");
			return c.json(
				await restoreVersion(
					c.req.valid("param").key,
					revision,
					version,
					logAs(c),
					scopeOf(c)
				)
			);
		}
	);
