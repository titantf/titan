/**
 * Reactions as the API reads and answers them, on posts and comments (#6345)
 * and on forum threads and replies.
 */
import { z } from "zod";

import { isEmojiReaction, isOneEmoji } from "./emoji";
import type { ReactionGroup } from "./forum";

/** A site emote's id, or one standard emoji. */
export const reactionIdSchema = z
	.string()
	.refine((id) => !isEmojiReaction(id) || isOneEmoji(id), {
		message: "Unknown emote.",
	});

/** PUT …/reactions: safe to repeat. */
export const reactionBodySchema = z.object({
	emoteId: reactionIdSchema,
	reacted: z.boolean(),
});
export type ReactionBody = z.infer<typeof reactionBodySchema>;

/** Everyone who reacted with one emote or emoji; an emoji has no `image`. */
export const reactionGroupSchema = z.object({
	count: z.number(),
	emote: z.object({
		id: z.string(),
		image: z.string(),
		mine: z.boolean(),
		name: z.string(),
	}),
	mine: z.boolean(),
	reactors: z.array(z.string()),
});

/** A post or comment that can take reactions (#6345). */
export interface Reactable {
	/** Its author lets players react to it, or to the post it is under. */
	allowReactions: boolean;
	/** The most used first; none while they are off. */
	reactions: ReactionGroup[];
}

/** The answer on a post or comment: all reactions there now. */
export const socialReactionResponseSchema = z.object({
	reacted: z.boolean(),
	reactions: z.array(reactionGroupSchema),
});
export type SocialReactionResponse = z.infer<
	typeof socialReactionResponseSchema
>;

/** PATCH /api/forum/threads/:id/options: what its author changes afterwards. */
export const threadOptionsSchema = z.object({ allowReactions: z.boolean() });
export type ThreadOptions = z.infer<typeof threadOptionsSchema>;
