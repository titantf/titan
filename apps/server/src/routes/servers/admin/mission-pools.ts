// Mission pools: which Mann vs. Machine missions the game servers play, for
// all servers, for a server template or for one server. Mods can look; admins
// and up create, edit, place, restore and delete. An edit sends the revision
// it started from, so two people cannot overwrite each other.
import { MISSION_TIERS } from "@hype/contracts/staff-map-pools";
import {
	MISSION_ORIGINS,
	MISSION_POOL_DESCRIPTION_MAX,
	MISSION_POOL_ENTRIES_MAX,
	MISSION_POOL_NAME_MAX,
	MISSION_SOURCES,
	MISSION_WARNING_KINDS,
	MISSION_WEIGHT_MAX,
} from "@hype/contracts/staff-mission-pools";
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
	createMissionPool,
	deleteMissionPool,
	getMissionPool,
	listMissionPools,
	listMissionPoolVersions,
	restoreMissionPool,
	saveMissionPool,
} from "../../../services/servers/mission-pools";
import { checkMissionPool } from "../../../services/servers/mission-pools/check";
import { serverMissionList } from "../../../services/servers/mission-pools/final";
import { listedMissions } from "../../../services/servers/mission-pools/lookup";
import {
	MISSION_POOL_CHANGED,
	MISSION_POOL_IN_USE,
	MISSION_POOL_NAME_TAKEN,
	MISSION_POOL_PLACES_CHANGED,
} from "../../../services/servers/mission-pools/shared";
import {
	missionTargets,
	setMissionPoolTargets,
} from "../../../services/servers/mission-pools/targets";
import type {
	LogSave,
	MayChange,
} from "../../../services/servers/templates/shared";
import { idParam, text } from "./shared";
import { okResponse } from "./staff-content";

const revision = z.number().int().min(1);
const poolName = text(MISSION_POOL_NAME_MAX).pipe(
	z.string().min(1, "Give the pool a name")
);
// Names and the map of each mission are checked against the global list.
const entries = z
	.array(
		z.object({
			map: z.string().trim().min(1).max(63),
			mission: z.string().trim().min(1).max(63),
			on: z.boolean(),
			weight: z.number().int().min(1).max(MISSION_WEIGHT_MAX).default(1),
		})
	)
	.max(MISSION_POOL_ENTRIES_MAX);

const missionShape = {
	label: z.string(),
	makerId: z.string().nullable(),
	map: z.string(),
	name: z.string(),
	needsRafmod: z.boolean(),
	sha256: z.string().nullable(),
	source: z.enum(MISSION_SOURCES),
	tier: z.enum(MISSION_TIERS),
	waves: z.number().int(),
};
const listedMission = z.object({
	...missionShape,
	maker: z.string().nullable(),
});
const warnings = z.array(
	z.object({
		kind: z.enum(MISSION_WARNING_KINDS),
		map: z.string(),
		text: z.string(),
	})
);
const summaryResponse = z.object({
	description: z.string(),
	entryCount: z.number().int(),
	forAll: z.boolean(),
	id: z.string(),
	name: z.string(),
	onCount: z.number().int(),
	revision: z.number().int(),
	serverIds: z.array(z.string()),
	templateIds: z.array(z.string()),
	updatedAt: z.string().nullable(),
});
const poolResponse = summaryResponse.extend({
	entries: z.array(
		z.object({
			map: z.string(),
			mission: z.string(),
			on: z.boolean(),
			weight: z.number().int(),
		})
	),
});
const targetsResponse = z.object({
	items: z.array(
		z.object({
			name: z.string(),
			poolId: z.string().nullable(),
			poolName: z.string().nullable(),
			serverIds: z.array(z.string()),
			target: z.discriminatedUnion("scope", [
				z.object({ scope: z.literal("global") }),
				z.object({ scope: z.literal("server"), serverId: z.string() }),
				z.object({ scope: z.literal("template"), templateId: z.string() }),
			]),
		})
	),
});
const finalResponse = z.object({
	load: z
		.object({
			at: z.string(),
			current: z.boolean(),
			installedOff: z.number().int(),
			map: z.string(),
			missing: z.array(z.string()),
			missingCount: z.number().int(),
			offered: z.number().int(),
			playable: z.number().int(),
			rafmod: z.boolean(),
		})
		.nullable(),
	maps: z.array(z.string()).nullable(),
	missions: z.array(
		z.object({
			...missionShape,
			on: z.boolean(),
			origin: z.enum(MISSION_ORIGINS),
			weight: z.number().int(),
		})
	),
	nothingOn: z.array(z.string()),
	serverId: z.string(),
	warnings,
});
const versionsResponse = z.object({
	items: z.array(
		z.object({
			change: z.string(),
			createdAt: z.string().nullable(),
			entryCount: z.number().int(),
			revision: z.number().int(),
		})
	),
});

/** Where a pool plays. */
const placesShape = {
	forAll: z.boolean(),
	serverIds: z.array(objectId).max(200),
	templateIds: z.array(objectId).max(100),
};

/** The staff log row of a save, written in its transaction. */
const logAs =
	(c: Context<AppEnv>): LogSave =>
	(action, session) =>
		logStaffAction(staffActorOf(c), action, { session });

/** Staff limited to some servers change only what those play. */
const withinScope =
	(c: Context<AppEnv>): MayChange =>
	(serverIds) =>
		assertServersWithinScope(staffActorOf(c), serverIds);

export const missionPoolRoutes = new Hono<AppEnv>()
	.get(
		"/missions",
		describe({
			response: z.object({ items: z.array(listedMission) }),
			summary: "Every Mann vs. Machine mission the game servers can play",
		}),
		requireRole("mod"),
		async (c) => c.json({ items: await listedMissions() })
	)
	.get(
		"/mission-pools",
		describe({
			response: z.object({ items: z.array(summaryResponse) }),
			summary: "Mission pools and where they play",
		}),
		requireRole("mod"),
		async (c) => c.json({ items: await listMissionPools() })
	)
	.get(
		"/mission-pools/targets",
		describe({
			response: targetsResponse,
			summary: "Every place a mission pool can play, with the pool it has",
		}),
		requireRole("mod"),
		async (c) => c.json({ items: await missionTargets() })
	)
	.get(
		"/mission-pools/final",
		describe({
			response: finalResponse,
			summary: "The missions one server plays, and the pool each comes from",
		}),
		requireRole("mod"),
		validate("query", z.object({ serverId: objectId })),
		async (c) => c.json(await serverMissionList(c.req.valid("query").serverId))
	)
	.post(
		"/mission-pools",
		describe({
			errors: [MISSION_POOL_NAME_TAKEN],
			response: poolResponse,
			status: 201,
			summary: "Create a mission pool",
		}),
		requireRole("admin"),
		idempotent(),
		validate(
			"json",
			z.object({
				description: text(MISSION_POOL_DESCRIPTION_MAX).default(""),
				entries: entries.default([]),
				name: poolName,
			})
		),
		async (c) =>
			c.json(await createMissionPool(c.req.valid("json"), logAs(c)), 201)
	)
	.post(
		"/mission-pools/check",
		describe({
			response: z.object({ warnings }),
			summary: "What a mission pool would do wrong, before it is saved",
		}),
		requireRole("admin"),
		idempotent(),
		validate(
			"json",
			z.object({ ...placesShape, entries, poolId: objectId.optional() })
		),
		// Changes nothing, so it writes no staff log row (lib/staff-audit.ts).
		async (c) => c.json(await checkMissionPool(c.req.valid("json")))
	)
	.get(
		"/mission-pools/:id",
		describe({
			response: poolResponse,
			summary: "One mission pool with its missions",
		}),
		requireRole("mod"),
		validate("param", idParam),
		async (c) => c.json(await getMissionPool(c.req.valid("param").id))
	)
	.patch(
		"/mission-pools/:id",
		describe({
			errors: [MISSION_POOL_NAME_TAKEN, MISSION_POOL_CHANGED],
			response: poolResponse,
			summary: "Save the name or the missions of a mission pool",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				description: text(MISSION_POOL_DESCRIPTION_MAX).optional(),
				entries: entries.optional(),
				name: poolName.optional(),
				/** The revision this edit started from. */
				revision,
			})
		),
		async (c) => {
			const { id } = c.req.valid("param");
			const { revision: from, ...next } = c.req.valid("json");
			return c.json(
				await saveMissionPool(id, from, next, logAs(c), withinScope(c))
			);
		}
	)
	.delete(
		"/mission-pools/:id",
		describe({
			errors: [MISSION_POOL_IN_USE],
			response: okResponse,
			summary: "Delete a mission pool that plays nowhere",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			await deleteMissionPool(c.req.valid("param").id, logAs(c));
			return c.json({ ok: true as const });
		}
	)
	.put(
		"/mission-pools/:id/targets",
		describe({
			errors: [MISSION_POOL_PLACES_CHANGED],
			response: poolResponse,
			summary: "Set where a mission pool plays",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				...placesShape,
				/** The places this change started from. */
				was: z.object(placesShape).optional(),
			})
		),
		async (c) => {
			const { id } = c.req.valid("param");
			await setMissionPoolTargets(
				id,
				c.req.valid("json"),
				logAs(c),
				withinScope(c)
			);
			return c.json(await getMissionPool(id));
		}
	)
	.get(
		"/mission-pools/:id/versions",
		describe({
			response: versionsResponse,
			summary: "Saved versions of a mission pool, newest first",
		}),
		requireRole("mod"),
		validate("param", idParam),
		async (c) =>
			c.json({ items: await listMissionPoolVersions(c.req.valid("param").id) })
	)
	.post(
		"/mission-pools/:id/restore",
		describe({
			errors: [MISSION_POOL_CHANGED, MISSION_POOL_NAME_TAKEN],
			response: poolResponse,
			summary: "Go back to an older version of a mission pool",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", z.object({ revision, version: revision })),
		async (c) => {
			const { id } = c.req.valid("param");
			const { revision: from, version } = c.req.valid("json");
			return c.json(
				await restoreMissionPool(id, from, version, logAs(c), withinScope(c))
			);
		}
	);
