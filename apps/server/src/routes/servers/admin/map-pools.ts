// Map pools: named map rotations and which game servers play them. Mods can
// look; admins and up create, edit, assign, restore and delete. An edit sends
// the revision it started from, so two people cannot overwrite each other.
import { MAP_MODES } from "@hype/contracts/maps-limits";
import {
	POOL_CATEGORIES_MAX,
	POOL_NOTE_MAX,
	POOL_OPTIONS_MAX,
} from "@hype/contracts/multimod-pool";
import {
	isPoolGroup,
	isPoolMap,
	isPoolMission,
	MISSION_TIERS,
	POOL_DESCRIPTION_MAX,
	POOL_GROUP_HINT,
	POOL_MAP_HINT,
	POOL_MAPS_MAX,
	POOL_NAME_MAX,
	POOL_OFF_MISSIONS_MAX,
	POOL_TYPES,
} from "@hype/contracts/staff-map-pools";
import { UMC_VALUE_MAX } from "@hype/contracts/umc-options";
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
import { staffPlaceShape } from "../../../services/servers/format";
import {
	createPool,
	deletePool,
	getPool,
	listPools,
	listVersions,
	POOL_CHANGED,
	POOL_IN_USE,
	POOL_NAME_TAKEN,
	POOL_SERVERS_CHANGED,
	restoreVersion,
	savePool,
	setPoolServers,
} from "../../../services/servers/map-pools";
import { poolCatalog } from "../../../services/servers/map-pools/pool-catalog";
import { poolUsage } from "../../../services/servers/map-pools/usage";
import type { LogSave } from "../../../services/servers/templates/shared";
import { idParam, text } from "./shared";
import { okResponse } from "./staff-content";

const revision = z.number().int().min(1);
const poolName = text(POOL_NAME_MAX).pipe(
	z.string().min(1, "Give the pool a name")
);
/** For Multi-Mod pools; the service checks each option by its name. */
const extras = {
	note: z.string().max(POOL_NOTE_MAX).optional(),
	off: z.boolean().optional(),
	options: z
		.array(
			z.object({
				key: z.string().trim().min(1).max(64),
				value: z.string().max(UMC_VALUE_MAX),
			})
		)
		.max(POOL_OPTIONS_MAX)
		.optional(),
};
const categories = z
	.array(
		z.object({
			name: z.string().trim().min(1).refine(isPoolGroup, POOL_GROUP_HINT),
			...extras,
		})
	)
	.max(POOL_CATEGORIES_MAX);
const type = z.enum(POOL_TYPES);
const maps = z
	.array(
		z.object({
			...extras,
			group: z.string().trim().refine(isPoolGroup, POOL_GROUP_HINT).default(""),
			map: z.string().trim().refine(isPoolMap, POOL_MAP_HINT),
			offMissions: z
				.array(z.string().trim().refine(isPoolMission, "Not a mission name"))
				.max(POOL_OFF_MISSIONS_MAX)
				.default([]),
		})
	)
	.max(POOL_MAPS_MAX);

const summaryResponse = z.object({
	description: z.string(),
	id: z.string(),
	mapCount: z.number().int(),
	name: z.string(),
	revision: z.number().int(),
	serverIds: z.array(z.string()),
	/** Left out: a rotation. */
	type: type.optional(),
	updatedAt: z.string().nullable(),
});
/** Only in a Multi-Mod pool, and then always there. */
const extrasResponse = {
	note: z.string().optional(),
	off: z.boolean().optional(),
	options: z.array(z.object({ key: z.string(), value: z.string() })).optional(),
};
const poolResponse = summaryResponse.extend({
	categories: z
		.array(z.object({ name: z.string(), ...extrasResponse }))
		.optional(),
	maps: z.array(
		z.object({
			...extrasResponse,
			group: z.string(),
			map: z.string(),
			offMissions: z.array(z.string()),
		})
	),
});
const listResponse = z.object({
	items: z.array(summaryResponse),
	servers: z.array(
		z.object({
			...staffPlaceShape,
			enabled: z.boolean(),
			id: z.string(),
			poolId: z.string().nullable(),
			readAt: z.string().nullable(),
			readRevision: z.number().int().nullable(),
			template: z
				.object({
					id: z.string(),
					name: z.string(),
					poolId: z.string().nullable(),
				})
				.nullable(),
		})
	),
});
const catalogResponse = z.object({
	library: z.array(z.string()),
	missionCounts: z.record(z.string(), z.number().int()),
	missions: z.record(
		z.string(),
		z.array(
			z.object({
				label: z.string(),
				name: z.string(),
				tier: z.enum(MISSION_TIERS),
				waves: z.number().int(),
			})
		)
	),
	modes: z.record(z.string(), z.enum(MAP_MODES)),
	noNav: z.array(z.string()),
	noPicture: z.array(z.string()),
	sizes: z.record(z.string(), z.number().int()),
});
const usageResponse = z.object({
	items: z.array(
		z.object({
			id: z.string(),
			maps: z.array(z.string()),
			name: z.string(),
			servers: z.number().int(),
		})
	),
});
const versionsResponse = z.object({
	items: z.array(
		z.object({
			change: z.string(),
			createdAt: z.string().nullable(),
			mapCount: z.number().int(),
			revision: z.number().int(),
		})
	),
});

/** The staff log row of a save, written in its transaction. */
const logAs =
	(c: Context<AppEnv>): LogSave =>
	(action, session, on) =>
		logStaffAction(staffActorOf(c), action, { on, session });

export const mapPoolRoutes = new Hono<AppEnv>()
	.get(
		"/map-pools",
		describe({
			response: listResponse,
			summary: "Map pools, and the pool each game server plays",
		}),
		requireRole("mod"),
		async (c) => c.json(await listPools())
	)
	.get(
		"/map-pools/catalog",
		describe({
			response: catalogResponse,
			summary:
				"Maps of the library with their size and mode, missions of each MvM map, and what maps lack",
		}),
		requireRole("mod"),
		async (c) => c.json(await poolCatalog())
	)
	.get(
		"/map-pools/usage",
		describe({
			response: usageResponse,
			summary: "The maps of every pool, and how many servers play it",
		}),
		requireRole("mod"),
		async (c) => c.json(await poolUsage())
	)
	.post(
		"/map-pools",
		describe({
			errors: [POOL_NAME_TAKEN],
			response: poolResponse,
			status: 201,
			summary: "Create a map pool",
		}),
		requireRole("admin"),
		idempotent(),
		validate(
			"json",
			z.object({
				categories: categories.optional(),
				description: text(POOL_DESCRIPTION_MAX).default(""),
				maps: maps.default([]),
				name: poolName,
				type: type.optional(),
			})
		),
		async (c) => c.json(await createPool(c.req.valid("json"), logAs(c)), 201)
	)
	.get(
		"/map-pools/:id",
		describe({
			response: poolResponse,
			summary: "One map pool with its maps in play order",
		}),
		requireRole("mod"),
		validate("param", idParam),
		async (c) => c.json(await getPool(c.req.valid("param").id))
	)
	.patch(
		"/map-pools/:id",
		describe({
			errors: [POOL_NAME_TAKEN, POOL_CHANGED],
			response: poolResponse,
			summary:
				"Save the name, the maps, the missions or the categories of a pool",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				categories: categories.optional(),
				description: text(POOL_DESCRIPTION_MAX).optional(),
				maps: maps.optional(),
				name: poolName.optional(),
				/** The revision this edit started from. */
				revision,
				type: type.optional(),
			})
		),
		async (c) => {
			const { revision: from, ...next } = c.req.valid("json");
			return c.json(
				await savePool(c.req.valid("param").id, from, next, logAs(c))
			);
		}
	)
	.delete(
		"/map-pools/:id",
		describe({
			errors: [POOL_IN_USE],
			response: okResponse,
			summary: "Delete a map pool no server plays",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			await deletePool(c.req.valid("param").id, logAs(c));
			return c.json({ ok: true as const });
		}
	)
	.put(
		"/map-pools/:id/servers",
		describe({
			errors: [POOL_SERVERS_CHANGED],
			response: poolResponse,
			summary: "Set the game servers that play this pool",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				serverIds: z.array(objectId).max(200),
				// The servers this change started from.
				was: z.array(objectId).max(200).optional(),
			})
		),
		async (c) =>
			c.json(
				await setPoolServers(
					c.req.valid("param").id,
					c.req.valid("json"),
					logAs(c),
					// Staff limited to some servers assign only those.
					(changed) => assertServersWithinScope(staffActorOf(c), changed)
				)
			)
	)
	.get(
		"/map-pools/:id/versions",
		describe({
			response: versionsResponse,
			summary: "Saved versions of a map pool, newest first",
		}),
		requireRole("mod"),
		validate("param", idParam),
		async (c) => c.json({ items: await listVersions(c.req.valid("param").id) })
	)
	.post(
		"/map-pools/:id/restore",
		describe({
			errors: [POOL_CHANGED, POOL_NAME_TAKEN],
			response: poolResponse,
			summary: "Go back to an older version of a map pool",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", z.object({ revision, version: revision })),
		async (c) => {
			const { revision: from, version } = c.req.valid("json");
			return c.json(
				await restoreVersion(c.req.valid("param").id, from, version, logAs(c))
			);
		}
	);
