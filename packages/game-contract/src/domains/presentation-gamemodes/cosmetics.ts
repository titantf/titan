// Cosmetics (§12): skins per class, body colour and respawn effect. The
// `cosmetics` snapshot section and the per-key last-write-wins `cosmetics.set`.
import { z } from "zod";

import { keyedShape } from "../../common";
import { TF_CLASSES } from "../../law/vocabulary";
import { defineEvent, defineSection } from "../../registry";

const Rgb = z.number().int().min(0).max(255);

export const CosmeticsSectionSchema = z.object({
	bodyColor: z.object({ b: Rgb, g: Rgb, r: Rgb }),
	respawnEffect: z.string().max(64),
	skins: z.object(keyedShape(TF_CLASSES, z.string().max(128))),
});
export type CosmeticsSection = z.infer<typeof CosmeticsSectionSchema>;

export const cosmeticsSection = defineSection({
	description:
		"Skins per class (model path, `Random` or empty), body colour and respawn effect (`GameCosmetics`).",
	domain: "presentation-gamemodes",
	name: "cosmetics",
	schema: CosmeticsSectionSchema,
	visibility: "public",
});

export const CosmeticsSetPayload = z.discriminatedUnion("kind", [
	z.object({
		class: z.enum(TF_CLASSES),
		kind: z.literal("skin"),
		/** Model path, `Random` (Titan+) or "" (default model). */
		value: z.string().max(128),
	}),
	z.object({ b: Rgb, g: Rgb, kind: z.literal("bodyColor"), r: Rgb }),
	z.object({
		kind: z.literal("respawnEffect"),
		/** Particle name, `Random` (Titan+) or "" (off). */
		value: z.string().max(64),
	}),
]);
export type CosmeticsSetPayload = z.infer<typeof CosmeticsSetPayload>;

/** `applied: false` when a newer write of the same key already exists (LWW). */
export const LwwResult = z.object({
	applied: z.boolean(),
	key: z.string(),
});
export type LwwResult = z.infer<typeof LwwResult>;

export const cosmeticsSet = defineEvent({
	class: "settings",
	description:
		"Set one cosmetic: a skin for a class, the body colour or the respawn effect. Values are allow-listed; Titan+ values need an active Titan+. Per-key last-write-wins against `GameCosmetics.updatedAt`.",
	domain: "presentation-gamemodes",
	emitters: ["titan-cosmetics"],
	limits: { perPlayerPerMinute: 30 },
	payload: CosmeticsSetPayload,
	result: LwwResult,
	type: "cosmetics.set",
});
