// zod input schemas shared by the events routes and services.
import { isoDateTimeSchema } from "@hype/contracts/dates";
import { EVENT_REPEAT_INTERVALS, EVENT_RSVP_RESPONSES } from "@hype/db";
import { z } from "zod";

const objectIdRe = /^[a-f0-9]{24}$/iu;
/** host:port or host — IPv4 / hostname, optional port. */
const SERVER_ADDRESS_RE =
	/^(?:(?:\d{1,3}\.){3}\d{1,3}|[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+)(?::\d{1,5})?$/u;
/** Legacy font-awesome / css class names, e.g. "fas fa-star", "bg-purple". */
const CSS_CLASSES_RE = /^[A-Za-z0-9 _-]{0,64}$/u;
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
		canRegister: z.boolean().default(false),
		challengeSetId: z.string().regex(objectIdRe).nullable().default(null),
		description: z.string().max(20_000).default(""),
		endAt: isoDateTimeSchema,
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

export const reasonSchema = z.object({
	all: z.boolean().default(false),
	reason: z.string().trim().max(1000).default(""),
});

export const rsvpSchema = z.object({
	response: z.enum(EVENT_RSVP_RESPONSES).nullable(),
});

export const commentSchema = z.object({
	message: z.string().trim().min(1).max(4000),
});

export const rangeQuerySchema = z
	.object({
		filter: z.enum(["all", "going"]).default("all"),
		from: isoDateTimeSchema,
		to: isoDateTimeSchema,
	})
	.refine(
		(v) =>
			v.to.getTime() >= v.from.getTime() &&
			v.to.getTime() - v.from.getTime() <= 100 * 86_400_000,
		{ message: "Range must be positive and at most 100 days" }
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
