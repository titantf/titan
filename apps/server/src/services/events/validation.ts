// zod input schemas shared by the events routes and services.
import { isoDateTimeSchema } from "@hype/contracts/dates";
import {
	eventCampaignForEditSchema,
	eventCampaignInputSchema,
} from "@hype/contracts/event-campaign";
import {
	type DiscordEventValues,
	EVENT_CO_HOSTS_MAX,
	EVENT_CONTRACTS_MAX,
	type PastEventContractsResult,
} from "@hype/contracts/events";
import { playerContractSummarySchema } from "@hype/contracts/player-contracts";
import { timeZoneSchema } from "@hype/contracts/push";
import { EVENT_REPEAT_INTERVALS, EVENT_RSVP_RESPONSES } from "@hype/db";
import { z } from "zod";

const objectIdRe = /^[a-f0-9]{24}$/i;
/** host:port or host — IPv4 / hostname, optional port. */
export const SERVER_ADDRESS_RE =
	/^(?:(?:\d{1,3}\.){3}\d{1,3}|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+)(?::\d{1,5})?$/i;
/** Legacy font-awesome / css class names, e.g. "fas fa-star", "bg-purple". */
const CSS_CLASSES_RE = /^[a-z0-9 _-]{0,64}$/i;
const TAG_RE = /^[\p{L}\p{N} _.#&+-]{1,24}$/u;

const httpUrl = (protocols: string[]) =>
	z
		.string()
		.trim()
		.max(500)
		.refine((value) => {
			if (value === "") {
				return true;
			}
			try {
				return protocols.includes(new URL(value).protocol);
			} catch {
				return false;
			}
		}, "Must be a valid URL");

export const boostInputSchema = z.object({
	icon: z.string().trim().regex(CSS_CLASSES_RE).default("fas fa-star"),
	iconBg: z.string().trim().regex(CSS_CLASSES_RE).default(""),
	text: z.string().trim().min(1).max(64),
});
export type BoostInput = z.infer<typeof boostInputSchema>;

export const eventInputSchema = z
	.object({
		/** Image URL (https only). Empty → default background. */
		banner: httpUrl(["https:"]).default(""),
		boosts: z.array(boostInputSchema).max(8).default([]),
		/**
		 * The event's own contracts (#1495). Left out: an edit keeps them. null:
		 * the event has none.
		 */
		campaign: eventCampaignInputSchema.nullable().optional(),
		canRegister: z.boolean().default(false),
		challengeSetId: z.string().regex(objectIdRe).nullable().default(null),
		/** User ids of the co-hosts. Left out: an edit keeps the stored ones. */
		coHostIds: z
			.array(z.string().regex(objectIdRe))
			.max(EVENT_CO_HOSTS_MAX)
			.optional(),
		/** Workshop contracts of the event. Left out: an edit keeps the linked ones. */
		contractIds: z
			.array(z.string().regex(objectIdRe))
			.max(EVENT_CONTRACTS_MAX)
			.optional(),
		description: z.string().max(20_000).default(""),
		endAt: isoDateTimeSchema,
		/**
		 * New events only (#396): the gem price the form showed. A price that
		 * changed since is refused instead of charged.
		 */
		gems: z.number().int().min(0).optional(),
		/**
		 * For the maker's guild alone (#6338): officers and the Guildmaster only,
		 * shown at once and without a fee. Fields such an event does not have
		 * (co-hosts, contracts, bonuses, repeats) are ignored, and an edit never
		 * changes who the event is for.
		 */
		guildOnly: z.boolean().default(false),
		/**
		 * User id of the host (staff only; others host their own events). null:
		 * the creator hosts a new event, an edit keeps the current host.
		 */
		hostId: z.string().regex(objectIdRe).nullable().default(null),
		link: httpUrl(["https:", "http:"]).default(""),
		repeatEnd: isoDateTimeSchema.nullable().default(null),
		repeatInterval: z.enum(EVENT_REPEAT_INTERVALS).default("none"),
		serverIp: z
			.string()
			.trim()
			.max(100)
			.refine((v) => v === "" || SERVER_ADDRESS_RE.test(v), "Invalid address")
			.default(""),
		startAt: isoDateTimeSchema,
		/** Hosted by nobody (legacy "System" switch; admin only). */
		system: z.boolean().default(false),
		tags: z
			.array(z.string().trim().regex(TAG_RE, "Invalid tag"))
			.max(10)
			.default([]),
		/** The zone the start was picked in: a series repeats on its clock. */
		timeZone: timeZoneSchema.optional(),
		title: z.string().trim().min(1).max(120),
	})
	.refine((v) => v.endAt.getTime() >= v.startAt.getTime(), {
		message: "End must be after start (use the same time for all-day events)",
		path: ["endAt"],
	})
	.refine(
		(v) =>
			v.repeatInterval === "none" ||
			(v.repeatEnd !== null && v.repeatEnd.getTime() >= v.startAt.getTime()),
		{ message: "Repeat end must be after the start", path: ["repeatEnd"] }
	);
export type EventInput = z.infer<typeof eventInputSchema>;

/** The `version` of the event staff read; left out by an older page. */
export const approveSchema = z.object({
	version: z.string().max(40).optional(),
});

export const reasonSchema = z.object({
	all: z.boolean().default(false),
	reason: z.string().trim().max(1000).default(""),
	/** Staff reject an event that waits for review: refused when it no longer does. */
	waiting: z.boolean().optional(),
});

export const rsvpSchema = z.object({
	response: z.enum(EVENT_RSVP_RESPONSES).nullable(),
});

export const rangeQuerySchema = z
	.object({
		/** `guild`: the events for the viewer's guild alone. */
		filter: z.enum(["all", "going", "guild"]).default("all"),
		from: isoDateTimeSchema,
		to: isoDateTimeSchema,
	})
	.refine(
		(v) =>
			v.to.getTime() >= v.from.getTime() &&
			v.to.getTime() - v.from.getTime() <= 100 * 86_400_000,
		{ message: "Range must be positive and at most 100 days" }
	);

/* Answers, for the API description only. */

export const pastEventContractsSchema: z.ZodType<PastEventContractsResult> =
	z.object({
		items: z.array(
			z.object({
				campaign: eventCampaignForEditSchema.nullable().optional(),
				contracts: z.array(playerContractSummarySchema),
				id: z.string(),
				startAt: z.string(),
				title: z.string(),
			})
		),
	});

export const discordEventValuesSchema: z.ZodType<DiscordEventValues> = z.object(
	{
		banner: z.string(),
		description: z.string(),
		endAt: z.string().nullable(),
		link: z.string(),
		serverIp: z.string(),
		startAt: z.string(),
		title: z.string(),
	}
);

export const calendarInputSchema = z.object({
	banner: httpUrl(["https:"]).default(""),
	content: z.string().trim().min(1).max(50_000),
	patchId: z.string().regex(objectIdRe).nullable().default(null),
	pinned: z.boolean().default(false),
	title: z.string().trim().min(1).max(150),
	visible: z.boolean().default(true),
});
export type CalendarInput = z.infer<typeof calendarInputSchema>;
