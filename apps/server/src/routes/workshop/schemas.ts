// zod request schemas and actor helpers shared by the workshop routers.
import { MISSION_TIERS } from "@hype/contracts/staff-map-pools";
import {
	REVIEW_RESULTS,
	TF2_CLASSES,
	VOTE_CATEGORIES,
	WEAPON_SLOTS,
	WORKSHOP_RARITIES,
	WORKSHOP_TYPES,
} from "@hype/db";
import { z } from "zod";

import { type AppContext, currentUser, objectId } from "../../lib/http";
import { cleanText } from "../../lib/sanitize";
import type { Actor } from "../../services/workshop/common";
import { MISSION_LENGTH_KEYS } from "../../services/workshop/mission-rules";
import {
	SORTS,
	type WorkshopSort,
} from "../../services/workshop/submission-rules";
import { wholeText } from "../forum/shared";
import { designerBody } from "./designer-schemas";

/* --------------------------------- actors --------------------------------- */

export const actorOf = (c: AppContext): Actor => {
	const user = currentUser(c);
	return {
		id: user.id,
		name: c.get("profile")?.name || user.name,
		role: user.role ?? "user",
		steamId: (user.steamId as string | undefined) ?? null,
	};
};

export const optionalActor = (c: AppContext): Actor | null =>
	c.get("user") ? actorOf(c) : null;

/* --------------------------------- shared --------------------------------- */

export const text = (max: number) =>
	z
		.string()
		.max(max * 2)
		.transform((s) => cleanText(s, max));

const HEX_COLOR = /^#?[0-9a-f]{6}$/i;
const LEADING_HASH = /^#/;
const HTTP_PROTOCOL = /^https?$/;

/** '' or an http(s) URL (blocks javascript:/data: links — legacy stored XSS). */
const httpUrl = z.union([
	z.literal(""),
	z.url({ protocol: HTTP_PROTOCOL }).max(2048),
]);

const hexColor = z
	.string()
	.regex(HEX_COLOR, "Invalid colour")
	.transform((s) => s.replace(LEADING_HASH, "").toLowerCase());

/** Comma-separated query list → string[] (legacy used type[]=…&type[]=…). */
const csv = <T extends z.ZodType<string, string>>(item: T) =>
	z
		.string()
		.max(2000)
		.optional()
		.transform((s) =>
			s
				? s
						.split(",")
						.map((x) => x.trim())
						.filter(Boolean)
				: []
		)
		.pipe(z.array(item).max(50));

export const viewQuery = z.object({ view: z.enum(["0", "1"]).optional() });
export const idParam = z.object({ id: objectId });
export const reasonBody = z.object({ reason: text(1000).default("") });

/* ---------------------------------- votes --------------------------------- */

export const voteBody = z
	.object({
		allowMultiple: z.boolean().default(false),
		allowVotingTickets: z.boolean().default(false),
		banner: httpUrl.default(""),
		/** Left out on an edit: the vote keeps its category. */
		category: z.enum(VOTE_CATEGORIES).optional(),
		description: wholeText(20_000).default(""),
		endsAt: z.iso.datetime({ offset: true }).nullable().default(null),
		maxReward: z.number().int().min(0).max(10_000_000).optional(),
		minReward: z.number().int().min(0).max(10_000_000).optional(),
		official: z.boolean().optional(),
		options: z.array(wholeText(200)).max(100).default([]),
		/** One option is the correct answer (#394); left out on an edit: as it was. */
		quiz: z
			.object({
				/** Its place in `options`, from 0. */
				correctOption: z.number().int().min(0).max(99).optional(),
				/** Cents for each voter who picked it (root only). */
				reward: z.number().int().min(0).max(10_000_000).optional(),
			})
			.nullable()
			.optional(),
		tags: z.array(z.string().max(64)).max(20).default([]),
		title: wholeText(200).pipe(z.string().min(1, "Question is required")),
	})
	.transform(({ endsAt, ...rest }) => ({
		...rest,
		endsAt: endsAt ? new Date(endsAt) : null,
	}));

/** Voting Board: words to look for, and one category (#399). */
export const voteBoardQuery = z.object({
	category: z.enum(VOTE_CATEGORIES).optional(),
	search: z.string().max(100).optional(),
});

export const deleteVoteBody = z.object({
	all: z.boolean().default(false),
	reason: text(1000).default(""),
});

export const ballotBody = z.object({
	optionIds: z.array(objectId).min(1).max(100),
	ticket: z.boolean().default(false),
});

/* ------------------------------- submissions ------------------------------ */

export const submissionBody = z.object({
	/** One attempt to submit one thing: saved once (services: submission-create). */
	attemptId: z.uuid().optional(),
	chatdyeColor: hexColor.optional(),
	creator: z.boolean().default(false),
	description: text(20_000).default(""),
	/** Made in the Item Designer: ./designer-schemas. */
	designer: designerBody.optional(),
	file: httpUrl.default(""),
	itemDescription: text(1000).default(""),
	itemImage: httpUrl.default(""),
	itemName: text(200).default(""),
	itemPrice: z.number().int().min(0).max(99_999_999_999).default(0),
	itemRarity: z.union([z.literal(""), z.enum(WORKSHOP_RARITIES)]).default(""),
	itemType: text(64).default(""),
	mapTypes: z.array(text(64)).max(30).default([]),
	missionTypes: z.array(text(64)).max(30).default([]),
	namedyeBlu: hexColor.optional(),
	namedyeRed: hexColor.optional(),
	nametagColor: hexColor.optional(),
	screenshots: z
		.array(
			z.object({
				description: text(300).default(""),
				title: text(100).default(""),
				url: z.url({ protocol: HTTP_PROTOCOL }).max(2048),
			})
		)
		.max(20)
		.default([]),
	source: httpUrl.default(""),
	tags: z.array(z.string().max(64)).max(20).default([]),
	thumbnail: httpUrl.default(""),
	title: text(200).pipe(z.string().min(1, "Title is required")),
	type: z.enum(WORKSHOP_TYPES),
	weaponClass: z.array(z.enum(TF2_CLASSES)).max(10).default([]),
	weaponDescription: text(1000).default(""),
	weaponImage: httpUrl.default(""),
	weaponName: text(200).default(""),
	weaponRarity: z.union([z.literal(""), z.enum(WORKSHOP_RARITIES)]).default(""),
	weaponSlot: z.union([z.literal(""), z.enum(WEAPON_SLOTS)]).default(""),
	weaponStats: z
		.array(
			z.object({
				description: text(200).pipe(z.string().min(1)),
				type: text(64).default(""),
			})
		)
		.max(30)
		.default([]),
});

export const submissionEditBody = submissionBody
	.omit({ attemptId: true })
	.extend({
		changelog: z.object({
			description: text(2000).default(""),
			title: text(120).pipe(z.string().min(1, "Changelog title required")),
		}),
		/** The last changelog entry the form was opened with, null for none. */
		lastChangeId: objectId.nullable().optional(),
	});

export const submissionListQuery = z.object({
	items: csv(z.string().max(64)),
	maps: csv(z.string().max(64)),
	/** Missions only, like `rafmod`, `tiers` and `waves` (#1531). */
	missionMaps: csv(z.string().max(64)),
	page: z.coerce.number().int().min(1).max(10_000).default(1),
	rafmod: z.enum(["yes", "no"]).optional(),
	scope: csv(z.enum(["mine", "others", "favourites"])),
	search: z.string().max(100).optional(),
	sort: z
		.enum(Object.keys(SORTS) as [WorkshopSort, ...WorkshopSort[]])
		.default("new"),
	statuses: csv(z.enum(REVIEW_RESULTS)),
	tiers: csv(z.enum(MISSION_TIERS)),
	types: csv(z.enum(WORKSHOP_TYPES)),
	waves: csv(z.enum(MISSION_LENGTH_KEYS)),
});
