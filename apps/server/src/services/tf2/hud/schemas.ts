// The body of GET /api/hud/defaults as a zod schema, for the API reference.
// The shape itself belongs to the engine (HudDefaults in @hype/tf-hud); the
// `satisfies` below fails the type check when the two drift apart.

import type { Tf2HudDefaultsBody } from "@hype/contracts/tf2-hud";
import { SCREEN_IDS } from "@hype/tf-hud";
import type { HudDefaults } from "@hype/tf-hud/server";
import { z } from "zod";

const text = z.string().optional();

/** A scheme font as a 480 line tall screen draws it. */
const faceSchema = z.object({
	family: z.string(),
	tall: z.number(),
	weight: z.number(),
});

/** One panel's keys as TF2 writes them, its font and colour resolved. */
const panelShape = {
	colour: text,
	face: faceSchema.optional(),
	fgcolor: text,
	font: text,
	tall: text,
	textAlignment: text,
	visible: text,
	wide: text,
	xpos: text,
	ypos: text,
};

const settingSchema = z.object({
	colour: text,
	face: faceSchema.optional(),
	value: z.string(),
});

const elementSchema = z.object({
	...panelShape,
	parts: z.record(z.string(), z.object(panelShape)),
	settings: z.record(z.string(), settingSchema),
});

export const hudDefaultsBodySchema = z.object({
	defaults: z.record(z.enum(SCREEN_IDS), z.record(z.string(), elementSchema)),
	patchVersion: z.string(),
	schemaVersion: z.number().int(),
}) satisfies z.ZodType<Tf2HudDefaultsBody<HudDefaults>>;
