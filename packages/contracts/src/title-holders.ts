/**
 * Who holds each title right now (`GET /api/titles/holders`): one row per
 * title held at this moment, with its holders and since when. The earned
 * titles come first (season and leaderboard results, the legend and event
 * titles: rarest first, then newest), then the weekly region owners and the
 * titles of the day in catalogue order. Titles nobody holds right now are
 * not listed. The home page card shows the first few rows; /titles lists the
 * earned ones under the region owners and the titles of the day.
 */
import { z } from "zod";

import { titlePlayerSchema } from "./titles";
import { TITLE_ICONS, TITLE_TONES } from "./titles-catalog";

/** Where a title comes from, in the order the rows are listed. */
export const TITLE_HOLDER_KINDS = [
	"season",
	"leaderboard",
	"event",
	"region",
	"daily",
] as const;
export type TitleHolderKind = (typeof TITLE_HOLDER_KINDS)[number];

/** Rows on the home page card. */
export const TITLE_HOLDERS_CARD_ROWS = 6;
/** The most rows the API returns (every title held now fits). */
export const TITLE_HOLDERS_MAX_ROWS = 100;
/** The most holders named per title; the rest are counted. */
export const TITLE_HOLDERS_PER_TITLE = 24;

export const titleHoldersQuerySchema = z.object({
	/** Holders named per title. */
	holders: z.coerce
		.number()
		.int()
		.min(1)
		.max(TITLE_HOLDERS_PER_TITLE)
		.default(TITLE_HOLDERS_PER_TITLE),
	limit: z.coerce
		.number()
		.int()
		.min(1)
		.max(TITLE_HOLDERS_MAX_ROWS)
		.default(TITLE_HOLDERS_MAX_ROWS),
});

/** A public holder and when they got the title (ISO). */
const titleHolderEntrySchema = z.object({
	player: titlePlayerSchema,
	since: z.string(),
});
export type TitleHolderEntry = z.infer<typeof titleHolderEntrySchema>;

export const titleHoldersRowSchema = z.object({
	/** "RRGGBB" of an earned title (its item colour); null for catalogue titles. */
	color: z.string().nullable(),
	/** Players holding it now, private profiles included. */
	count: z.number().int().min(1),
	/** Public holders, newest first; private profiles are only counted. */
	holders: z.array(titleHolderEntrySchema),
	/** Catalogue titles only. */
	icon: z.enum(TITLE_ICONS).nullable(),
	/** The catalogue id ("gift-giver", "region-owner:sea") or the title key ("season.2026-s1.top1"). */
	id: z.string(),
	/** The store item of an earned title (its page); null for catalogue titles. */
	itemId: z.string().nullable(),
	kind: z.enum(TITLE_HOLDER_KINDS),
	/** The title as players read it. */
	name: z.string(),
	/** When its newest holder got it (ISO). */
	since: z.string(),
	/** Catalogue titles only. */
	tone: z.enum(TITLE_TONES).nullable(),
	/** When it moves on (ISO): titles of the day and region owners only. */
	until: z.string().nullable(),
});
export type TitleHoldersRow = z.infer<typeof titleHoldersRowSchema>;

export const titleHoldersSchema = z.object({
	rows: z.array(titleHoldersRowSchema),
	/** Titles held right now. */
	total: z.number().int().min(0),
});
export type TitleHolders = z.infer<typeof titleHoldersSchema>;
