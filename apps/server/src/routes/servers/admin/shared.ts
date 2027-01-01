// Request schemas and helpers shared by the /api/servers/admin/* modules.
import { autoSeedRulesSchema } from "@hype/contracts/auto-seed";
import {
	pingUrlSchema,
	playerAlertAboveSchema,
	referralClaimDaysSchema,
	weeklyDropsGoalSchema,
} from "@hype/contracts/servers";
import { welcomeBoostRulesSchema } from "@hype/contracts/welcome-boost";
import { GAME_SERVER_REGIONS } from "@hype/db";
import { z } from "zod";

import { objectId } from "../../../lib/http";
import { cleanText } from "../../../lib/sanitize";
import {
	connectAliasSchema,
	portExists,
} from "../../../services/servers/format";

export const idParam = z.object({ id: objectId });
export const text = (max: number) =>
	z
		.string()
		.max(max)
		.transform((s) => cleanText(s, max));

/** Split a textarea into trimmed non-empty lines (bulk tools). */
const NEWLINE_RE = /\r?\n/;
export const LINE_BREAK_RE = /[\r\n]/;

export const lines = (input: string) =>
	input
		.split(NEWLINE_RE)
		.map((l) => l.trim())
		.filter(Boolean);

/** A tag is also a mode that a role or a ban can name (serverScopeSchema). */
const TAG_RE = /^[a-z0-9_-]+$/;

export const serverSchema = z.object({
	address: z
		.string()
		.trim()
		.min(3)
		.max(255)
		.regex(/^[\w.-]+:\d{1,5}$/, "Use host:port")
		.refine(portExists, "Use a port from 1 to 65535"),
	/** steam://connect target (`host[:port]`); empty → the address is used. */
	alias: connectAliasSchema.default(""),
	countryId: z.string().trim().max(8).default(""),
	enabled: z.boolean().default(true),
	featured: z.boolean().default(false),
	flagId: z.string().trim().max(16).default(""),
	host: z.string().trim().max(64).default(""),
	locked: z.boolean().default(false),
	nodeId: z.string().trim().max(32).default(""),
	/** https ping point on the same machine; empty = no ping in the browser. */
	pingUrl: pingUrlSchema.default(""),
	/** Staff alert above this many players (#409); null = the config's number. */
	playerAlertAbove: playerAlertAboveSchema.nullable().default(null),
	region: z.enum(GAME_SERVER_REGIONS),
	tags: z
		.array(
			z
				.string()
				.trim()
				.toLowerCase()
				.min(1)
				.max(32)
				.refine(
					(tag) => TAG_RE.test(tag),
					"Use only letters, numbers, - and _ in a tag"
				)
		)
		.max(16)
		.default([]),
});

type PatchShape<T extends z.ZodRawShape> = {
	[K in keyof T]: z.ZodOptional<
		T[K] extends z.ZodDefault<infer Inner> ? Inner : T[K]
	>;
};

/**
 * PATCH body of a create schema: every field optional and no defaults. Zod 4
 * still fills a default inside `.partial()`, which would reset every field
 * the request left out (an edit of `enabled` alone wiped alias, tags, ...).
 */
export function patchSchema<T extends z.ZodRawShape>(
	schema: z.ZodObject<T>
): z.ZodObject<PatchShape<T>> {
	const shape: Record<string, z.ZodType> = {};
	for (const [key, field] of Object.entries(schema.shape)) {
		const inner = field instanceof z.ZodDefault ? field.unwrap() : field;
		shape[key] = (inner as z.ZodType).optional();
	}
	return z.object(shape) as unknown as z.ZodObject<PatchShape<T>>;
}

export const serverPatchSchema = patchSchema(serverSchema);

export const commandSchema = z.object({
	alias: text(256).default(""),
	category: text(64).pipe(z.string().min(1)).default("Miscellaneous"),
	command: text(128).pipe(z.string().min(1)),
	description: text(2000).default(""),
});

export const configSchema = z.object({
	/** Auto seed numbers (#1691), always sent whole. */
	autoSeed: autoSeedRulesSchema.optional(),
	fastDlBaseUrl: z
		.union([z.url({ protocol: /^https?$/ }), z.literal("")])
		.optional(),
	mapRequestWebhookUrl: z.string().trim().max(300).optional(),
	/** Staff alert above this many players (#409); 0 = off. */
	playerAlertAbove: playerAlertAboveSchema.optional(),
	/** Days a new player can say who invited them (#2090). */
	referralClaimDays: referralClaimDaysSchema.optional(),
	seedRoleId: z.string().trim().regex(/^\d*$/).max(32).optional(),
	seedWebhookUrl: z.string().trim().max(300).optional(),
	siteUrl: z.url({ protocol: /^https?$/ }).optional(),
	/** The numbers the page started from; without them nothing is checked. */
	was: z
		.object({
			autoSeed: autoSeedRulesSchema.optional(),
			welcomeBoost: welcomeBoostRulesSchema.optional(),
		})
		.optional(),
	/** Sure item drops a week for a player who plays (#157); 0 = off. */
	weeklyDrops: weeklyDropsGoalSchema.optional(),
	/** Welcome boost numbers (#1716), always sent whole. */
	welcomeBoost: welcomeBoostRulesSchema.optional(),
});

export const mask = (url: string) => (url ? `${url.slice(0, 45)}…` : "");
