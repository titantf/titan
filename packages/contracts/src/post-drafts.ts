/**
 * Drafts of posts, forum threads and comments (#240): request and response shapes of
 * `/api/social/drafts`. A draft is saved to the writer's account under an id
 * the browser makes, so saving again (also while the page closes) updates the
 * same draft. Only the writer can read, change or delete it. The path and
 * limits are in ./social-limits, for client code without zod.
 */
import { z } from "zod";

import { LINK_CARD_URL_MAX } from "./link-cards";
import { REPLY_AUDIENCES } from "./social";
import {
	DRAFT_KINDS,
	DRAFT_TEXT_MAX,
	hasDraftContent,
	POST_AUDIENCES,
	POST_DRAFT_PICTURES_MAX,
} from "./social-limits";

const webAddress = z.url({ protocol: /^https?$/ }).max(2048);

/** The writer closed the preview of this link. */
const cardOff = z.string().max(LINK_CARD_URL_MAX).nullable();

/**
 * The box a draft was written in and comes back to by itself: "home",
 * "guestbook:<steamId>", "comments:<postId>", "forum:<threadId>"…
 */
const boxName = z
	.string()
	.max(160)
	.regex(/^[a-z]+(?::[^\s:<>]+){0,2}$/, "Invalid box");

const threadPartSchema = z.object({
	locked: z.boolean(),
	pinned: z.boolean(),
	poll: z
		.object({
			length: z.number().int().min(0),
			options: z.array(z.string().max(200)).max(20),
			question: z.string().max(300),
		})
		.nullable(),
	tagIds: z.array(z.string().max(64)).max(10),
	title: z.string().max(200),
});

export const postDraftSchema = z.object({
	/** Others may react to it (#6345); on by default for a thread only. */
	allowReactions: z.boolean(),
	/** Replies wait for the writer's approval. */
	approveReplies: z.boolean(),
	/** Who the post is for, so a guild post never comes back as a public one. */
	audience: z.enum(POST_AUDIENCES),
	/** The box it comes back to by itself (null: it waits in the list). */
	box: z.string().nullable(),
	cardOff: z.string().nullable(),
	/** Whose guestbook it is for (null: an ordinary post). `steamId` is "" when that player is gone. */
	guestbook: z.object({ name: z.string(), steamId: z.string() }).nullable(),
	id: z.string(),
	kind: z.enum(DRAFT_KINDS),
	/** Addresses of the attached pictures, in order. */
	pictures: z.array(z.string()),
	replyAudience: z.enum(REPLY_AUDIENCES),
	/** The comment a reply answers. */
	replyTo: z.string().nullable(),
	text: z.string(),
	/** What a forum thread has besides its text. */
	thread: threadPartSchema.nullable(),
	updatedAt: z.string(),
});
export type PostDraft = z.infer<typeof postDraftSchema>;

/** The writer's drafts, last saved first. */
export const postDraftListSchema = z.object({
	items: z.array(postDraftSchema),
});
export type PostDraftList = z.infer<typeof postDraftListSchema>;

/** The whole draft as it stands; needs text, a picture or a title. */
export const postDraftBodySchema = z
	.object({
		allowReactions: z.boolean().optional(),
		approveReplies: z.boolean().default(false),
		audience: z.enum(POST_AUDIENCES).default("public"),
		box: boxName.nullable().default(null),
		cardOff,
		guestbookSteamId: z
			.string()
			.regex(/^\d{17}$/, "Invalid SteamID64")
			.nullable(),
		kind: z.enum(DRAFT_KINDS).default("post"),
		pictures: z.array(webAddress).max(POST_DRAFT_PICTURES_MAX),
		replyAudience: z.enum(REPLY_AUDIENCES).default("anyone"),
		replyTo: z.string().max(64).nullable().default(null),
		text: z.string().max(DRAFT_TEXT_MAX),
		thread: threadPartSchema.nullable().default(null),
	})
	.refine(hasDraftContent, {
		message: "A draft needs text or a picture.",
		path: ["text"],
	});
export type PostDraftBody = z.infer<typeof postDraftBodySchema>;
/** What a client sends: everything but the content may be left out. */
export type PostDraftInput = z.input<typeof postDraftBodySchema>;

export const postDraftRemovedSchema = z.object({ removed: z.literal(true) });
export type PostDraftRemoved = z.infer<typeof postDraftRemovedSchema>;
