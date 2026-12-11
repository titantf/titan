// Request schemas and helpers shared by the /api/servers/admin/* modules.
import { isoDateTimeSchema } from "@hype/contracts/dates";
import { pingUrlSchema } from "@hype/contracts/servers";
import { GAME_SERVER_REGIONS, SERVER_NEWS_MAX_LENGTH } from "@hype/db";
import { z } from "zod";

import { objectId } from "../../../lib/http";
import { cleanText } from "../../../lib/sanitize";
import { connectAliasSchema } from "../../../services/servers/format";

export const idParam = z.object({ id: objectId });
export const text = (max: number) =>
	z
		.string()
		.max(max)
		.transform((s) => cleanText(s, max));

/** Split a textarea into trimmed non-empty lines (bulk tools). */
const NEWLINE_RE = /\r?\n/u;
export const LINE_BREAK_RE = /[\r\n]/u;

export const lines = (input: string) =>
	input
		.split(NEWLINE_RE)
		.map((l) => l.trim())
		.filter(Boolean);

export const newsSchema = z
	.object({
		body: text(SERVER_NEWS_MAX_LENGTH).default(""),
		endsAt: isoDateTimeSchema,
		link: z
			.union([z.url({ protocol: /^https?$/u }).max(500), z.literal("")])
			.default(""),
		startsAt: isoDateTimeSchema,
		title: text(256).pipe(z.string().min(1, "Title is required")),
	})
	.refine((v) => v.endsAt > v.startsAt, {
		message: "End must be after start",
		path: ["endsAt"],
	});

export const serverSchema = z.object({
	address: z
		.string()
		.trim()
		.min(3)
		.max(255)
		.regex(/^[\w.-]+:\d{1,5}$/u, "Use host:port"),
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
	region: z.enum(GAME_SERVER_REGIONS),
	tags: z
		.array(z.string().trim().toLowerCase().min(1).max(32))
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
	fastDlBaseUrl: z
		.union([z.url({ protocol: /^https?$/u }), z.literal("")])
		.optional(),
	mapRequestWebhookUrl: z.string().trim().max(300).optional(),
	monthlyGoal: z.number().min(0).max(1_000_000).optional(),
	monthlyGoalCurrency: z.string().trim().min(1).max(8).optional(),
	patchWebhookUrl: z.string().trim().max(300).optional(),
	seedRoleId: z.string().trim().regex(/^\d*$/u).max(32).optional(),
	seedWebhookUrl: z.string().trim().max(300).optional(),
	siteUrl: z.url({ protocol: /^https?$/u }).optional(),
});

export const mask = (url: string) => (url ? `${url.slice(0, 45)}…` : "");
