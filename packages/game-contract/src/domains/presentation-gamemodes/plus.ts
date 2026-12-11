// Titan+ customisation (§13): chat tag and colour, custom trail, target HUD
// colour and lost trails. The `plus` snapshot section, `plus.set` and
// `plus.lostTrails.copy`.
import { z } from "zod";

import { cleanString, keyedShape, SteamId64 } from "../../common";
import { defineEvent, defineSection } from "../../registry";
import { LOST_TRAIL_POINTS } from "./lost-trail-options";

/** Custom trail types (0 Disabled, 1 Solid, 2 Thick Outline, 3 Thin Outline). */
export const PLUS_TRAIL_TYPES = [0, 1, 2, 3] as const;

/** Plus tag length (legacy `sTag[64]`). */
export const PLUS_TAG_MAX = 63;

/** Hex colour as the legacy commands accepted it (no '#', 1–6 digits, "" resets). */
const HEX_RE = /^[0-9A-Fa-f]{0,6}$/u;
const HASH_RE = /^#/u;
export const HexColor = z
	.string()
	.max(7)
	.transform((s) => s.replace(HASH_RE, ""))
	.pipe(z.string().regex(HEX_RE, "Invalid hex colour"))
	.transform((s) => s.toUpperCase());

/** Custom trail type (one of `PLUS_TRAIL_TYPES`). */
const TrailType = z.number().int().min(0).max(3);

const LostTrails = z.object(keyedShape(LOST_TRAIL_POINTS, z.string().max(64)));

export const PlusSectionSchema = z.object({
	customTitle: z.string().max(PLUS_TAG_MAX),
	customTitleColor: z.string().max(6),
	lostTrails: LostTrails,
	targetHudColor: z.string().max(6),
	trailColor: z.string().max(6),
	trailType: TrailType,
});
export type PlusSection = z.infer<typeof PlusSectionSchema>;

export const plusSection = defineSection({
	description:
		"Titan+ customisation: chat tag and colour, custom trail type/colour, lost trails per attachment point, target HUD colour. Read by titan-chat (`plus.customTitle`) and titan-hud.",
	domain: "presentation-gamemodes",
	name: "plus",
	schema: PlusSectionSchema,
	visibility: "public",
});

export const PlusSetPayload = z.discriminatedUnion("field", [
	z.object({ field: z.literal("tag"), value: cleanString(PLUS_TAG_MAX) }),
	z.object({ field: z.literal("tagColor"), value: HexColor }),
	z.object({
		field: z.literal("trailType"),
		value: TrailType,
	}),
	z.object({ field: z.literal("trailColor"), value: HexColor }),
	z.object({ field: z.literal("hudColor"), value: HexColor }),
	z.object({
		field: z.literal("lostTrail"),
		/** `all` = the five particle points ("Apply To All"). */
		point: z.enum([...LOST_TRAIL_POINTS, "all"]),
		/** Particle name / special index, `Random` or "" (off). */
		value: z.string().max(64),
	}),
]);
export type PlusSetPayload = z.infer<typeof PlusSetPayload>;

export const plusSet = defineEvent({
	class: "settings",
	description:
		"Set one Titan+ customisation (tag, tag colour, custom trail type/colour, target HUD colour, a lost trail). Requires an active Titan+ (`PLUS_REQUIRED`); text is cleaned, colours are hex, particles allow-listed. Per-key last-write-wins against `Profile.plusUpdatedAt`.",
	domain: "presentation-gamemodes",
	emitters: ["titan-plus"],
	limits: { perPlayerPerMinute: 30 },
	payload: PlusSetPayload,
	result: z.object({
		applied: z.array(z.string()),
		ignored: z.array(z.string()),
	}),
	type: "plus.set",
});

export const plusLostTrailsCopy = defineEvent({
	class: "settings",
	description:
		"Copy the five particle lost trails of another player present on the same server (legacy menu `Copy`). Requires Titan+.",
	domain: "presentation-gamemodes",
	emitters: ["titan-plus"],
	limits: { perPlayerPerMinute: 6 },
	payload: z.object({ fromSteamId: SteamId64 }),
	referencedPlayers: (p) => [p.fromSteamId],
	result: z.object({
		applied: z.array(z.string()),
		lostTrails: LostTrails,
	}),
	type: "plus.lostTrails.copy",
});
