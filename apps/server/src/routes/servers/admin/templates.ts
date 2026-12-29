// Server templates (titantf/titan#690): a map pool, plugins, settings and
// game modes, given to game servers. Mods can look; admins and up create,
// edit, assign, restore and delete. An edit sends the revision it started
// from, so two people cannot overwrite each other, and reaches the servers at
// their next map change. The rules: services/servers/templates.
import {
	CONFIG_PLUGINS_MAX,
	CONFIG_SETTINGS_MAX,
} from "@hype/contracts/staff-server-configs";
import {
	TEMPLATE_DESCRIPTION_MAX,
	TEMPLATE_NAME_MAX,
	TEMPLATE_PACKS_MAX,
} from "@hype/contracts/staff-server-templates";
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
	createTemplate,
	deleteTemplate,
	getTemplate,
	listTemplates,
	listTemplateVersions,
	restoreTemplateVersion,
	saveTemplate,
	setSponsorPick,
	setTemplateServers,
} from "../../../services/servers/templates";
import {
	type LogSave,
	type MayChange,
	TEMPLATE_CHANGED,
	TEMPLATE_IN_USE,
	TEMPLATE_NAME_TAKEN,
	TEMPLATE_PACKS_CLASH,
	TEMPLATE_SERVERS_CHANGED,
} from "../../../services/servers/templates/shared";
import { idParam, text } from "./shared";
import { okResponse } from "./staff-content";

/** The rules of names and values: `templateProblem`, one answer in words. */
const word = z.string().trim().max(400);
const plugins = z
	.array(z.object({ name: word, on: z.boolean() }))
	.max(CONFIG_PLUGINS_MAX);
const settings = z
	.array(z.object({ name: word, value: word }))
	.max(CONFIG_SETTINGS_MAX);
const packIds = z.array(objectId).max(TEMPLATE_PACKS_MAX);
const templateName = text(TEMPLATE_NAME_MAX).pipe(
	z.string().min(1, "Give the template a name")
);
const description = text(TEMPLATE_DESCRIPTION_MAX);

const summaryShape = {
	description: z.string(),
	id: z.string(),
	name: z.string(),
	packIds: z.array(z.string()),
	pluginCount: z.number().int(),
	poolId: z.string().nullable(),
	revision: z.number().int(),
	serverIds: z.array(z.string()),
	settingCount: z.number().int(),
	sponsorPick: z.boolean(),
	updatedAt: z.string().nullable(),
};
const templateResponse = z.object({
	...summaryShape,
	plugins: z.array(z.object({ name: z.string(), on: z.boolean() })),
	settings: z.array(z.object({ name: z.string(), value: z.string() })),
});
const listResponse = z.object({
	items: z.array(z.object(summaryShape)),
	packs: z.array(
		z.object({
			id: z.string(),
			matches: z.array(z.string()),
			name: z.string(),
		})
	),
	pools: z.array(z.object({ id: z.string(), name: z.string() })),
	servers: z.array(
		z.object({
			...staffPlaceShape,
			enabled: z.boolean(),
			id: z.string(),
			reportedAt: z.string().nullable(),
			reportedTemplateId: z.string().nullable(),
			reportedTemplateRevision: z.number().int().nullable(),
			templateId: z.string().nullable(),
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

/** The staff log row of a save, written in its transaction. */
const logAs =
	(c: Context<AppEnv>): LogSave =>
	(action, session, on) =>
		logStaffAction(staffActorOf(c), action, { on, session });

/** Staff limited to some servers change only templates of those servers. */
const scopeOf =
	(c: Context<AppEnv>): MayChange =>
	(serverIds) =>
		assertServersWithinScope(staffActorOf(c), serverIds);

export const templateRoutes = new Hono<AppEnv>()
	.get(
		"/templates",
		describe({
			response: listResponse,
			summary:
				"Server templates, with the map pools, game modes and servers to pick",
		}),
		requireRole("mod"),
		async (c) => c.json(await listTemplates())
	)
	.post(
		"/templates",
		describe({
			errors: [TEMPLATE_NAME_TAKEN, TEMPLATE_PACKS_CLASH],
			response: templateResponse,
			status: 201,
			summary: "Create a server template",
		}),
		requireRole("admin"),
		idempotent(),
		validate(
			"json",
			z.object({
				description: description.default(""),
				name: templateName,
				packIds: packIds.default([]),
				plugins: plugins.default([]),
				poolId: objectId.nullable().default(null),
				settings: settings.default([]),
			})
		),
		async (c) =>
			c.json(await createTemplate(c.req.valid("json"), logAs(c)), 201)
	)
	.get(
		"/templates/:id",
		describe({
			response: templateResponse,
			summary: "One server template",
		}),
		requireRole("mod"),
		validate("param", idParam),
		async (c) => c.json(await getTemplate(c.req.valid("param").id))
	)
	.patch(
		"/templates/:id",
		describe({
			errors: [TEMPLATE_NAME_TAKEN, TEMPLATE_CHANGED, TEMPLATE_PACKS_CLASH],
			response: templateResponse,
			summary: "Save a server template; servers get it at the next map",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				description: description.optional(),
				name: templateName.optional(),
				packIds: packIds.optional(),
				plugins: plugins.optional(),
				poolId: objectId.nullable().optional(),
				/** The revision this edit started from. */
				revision: z.number().int().min(1),
				settings: settings.optional(),
			})
		),
		async (c) => {
			const { revision, ...next } = c.req.valid("json");
			return c.json(
				await saveTemplate(
					c.req.valid("param").id,
					revision,
					next,
					logAs(c),
					scopeOf(c)
				)
			);
		}
	)
	.delete(
		"/templates/:id",
		describe({
			errors: [TEMPLATE_IN_USE],
			response: okResponse,
			summary: "Delete a server template no server is on",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			await deleteTemplate(c.req.valid("param").id, logAs(c));
			return c.json({ ok: true as const });
		}
	)
	.put(
		"/templates/:id/servers",
		describe({
			errors: [TEMPLATE_SERVERS_CHANGED],
			response: templateResponse,
			summary: "Set the servers on a template; moves them off another one",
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
				await setTemplateServers(
					c.req.valid("param").id,
					c.req.valid("json"),
					logAs(c),
					scopeOf(c)
				)
			)
	)
	.put(
		"/templates/:id/sponsors",
		describe({
			response: templateResponse,
			summary: "Let sponsors pick a server template for their server, or not",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", z.object({ sponsorPick: z.boolean() })),
		async (c) =>
			c.json(
				await setSponsorPick(
					c.req.valid("param").id,
					c.req.valid("json").sponsorPick,
					logAs(c),
					scopeOf(c)
				)
			)
	)
	.get(
		"/templates/:id/versions",
		describe({
			response: versionsResponse,
			summary: "Saved versions of a server template, newest first",
		}),
		requireRole("mod"),
		validate("param", idParam),
		async (c) =>
			c.json({ items: await listTemplateVersions(c.req.valid("param").id) })
	)
	.post(
		"/templates/:id/restore",
		describe({
			errors: [TEMPLATE_CHANGED, TEMPLATE_NAME_TAKEN, TEMPLATE_PACKS_CLASH],
			response: templateResponse,
			summary: "Go back to an older version of a server template",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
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
				await restoreTemplateVersion(
					c.req.valid("param").id,
					revision,
					version,
					logAs(c),
					scopeOf(c)
				)
			);
		}
	);
