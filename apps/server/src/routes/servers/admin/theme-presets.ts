// The map theme presets of staff (titantf/titan#1857): mods see them; admins
// make, change, copy and delete them, and put one theme on every server. They
// reach every game server, so an admin whose grant is limited to some servers
// cannot. Every change is in the staff log.
import { MapThemeLook, MapThemePresetTitle } from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	rateLimit,
	requireRole,
	validate,
} from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import { assertEveryServerScope } from "../../../services/admin/server-scope";
import {
	changeThemePreset,
	chooseThemeEverywhere,
	createThemePreset,
	deleteThemePreset,
	listThemePresets,
	PRESET_CHANGED,
	PRESET_LOOK_UNKNOWN,
	PRESET_TITLE_TAKEN,
	PRESETS_FULL,
	THEME_UNKNOWN,
} from "../../../services/servers/theme-presets";

const themeName = z.string().regex(/^[a-z]{1,15}$/, "Not a theme");
const nameParam = z.object({ name: themeName });
const presetResponse = z.object({
	look: MapThemeLook,
	name: z.string(),
	title: z.string(),
	updatedAt: z.string(),
});

/** Mounted before ./themes, whose `/themes/:id` would take these paths. */
export const themePresetRoutes = new Hono<AppEnv>()
	.get(
		"/themes/presets",
		describe({
			response: z.object({ items: z.array(presetResponse) }),
			summary: "The map theme presets of staff",
		}),
		requireRole("mod"),
		async (c) => c.json({ items: await listThemePresets() })
	)
	.post(
		"/themes/presets",
		describe({
			errors: [PRESET_TITLE_TAKEN, PRESETS_FULL, PRESET_LOOK_UNKNOWN],
			response: presetResponse,
			summary: "Make a map theme preset for every server",
		}),
		requireRole("admin"),
		rateLimit({ key: "servers.themes.presets", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate(
			"json",
			z.object({ look: MapThemeLook, title: MapThemePresetTitle })
		),
		async (c) => {
			const actor = staffActorOf(c);
			await assertEveryServerScope(actor);
			return c.json(await createThemePreset(actor, c.req.valid("json")));
		}
	)
	.patch(
		"/themes/presets/:name",
		describe({
			errors: [PRESET_TITLE_TAKEN, PRESET_CHANGED, PRESET_LOOK_UNKNOWN],
			response: presetResponse,
			summary: "Change the name or the look of a map theme preset",
		}),
		requireRole("admin"),
		rateLimit({ key: "servers.themes.presets", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("param", nameParam),
		validate(
			"json",
			z
				.object({
					look: MapThemeLook.optional(),
					seen: z.iso.datetime().optional(),
					title: MapThemePresetTitle.optional(),
				})
				.refine((body) => body.look || body.title, "Nothing to change")
		),
		async (c) => {
			const actor = staffActorOf(c);
			await assertEveryServerScope(actor);
			const { name } = c.req.valid("param");
			return c.json(await changeThemePreset(actor, name, c.req.valid("json")));
		}
	)
	.delete(
		"/themes/presets/:name",
		describe({
			response: z.object({ ok: z.literal(true) }),
			summary: "Delete a map theme preset on every server",
		}),
		requireRole("admin"),
		rateLimit({ key: "servers.themes.presets", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("param", nameParam),
		async (c) => {
			const actor = staffActorOf(c);
			await assertEveryServerScope(actor);
			await deleteThemePreset(actor, c.req.valid("param").name);
			return c.json({ ok: true as const });
		}
	)
	.post(
		"/themes/every",
		describe({
			errors: [THEME_UNKNOWN],
			response: z.object({ servers: z.number() }),
			summary: "Choose the theme for every map of every server",
		}),
		requireRole("admin"),
		rateLimit({ key: "servers.themes.every", max: 10, windowMs: 60_000 }),
		idempotent(),
		validate("json", z.object({ theme: themeName })),
		async (c) => {
			const actor = staffActorOf(c);
			await assertEveryServerScope(actor);
			const { theme } = c.req.valid("json");
			return c.json({ servers: await chooseThemeEverywhere(actor, theme) });
		}
	);
