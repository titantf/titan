// A reaction is a site emote or one standard emoji (#6344). Both are stored
// under an `emoteId`, so the unique indexes hold for both: an emoji gets one
// made from its own text, and the row keeps the emoji beside it.
import { createHash } from "node:crypto";
import {
	HEART_REACTION,
	isEmojiReaction,
	isOneEmoji,
	REACTION_KINDS_MAX,
	REACTION_OWN_MAX,
} from "@hype/contracts/emoji";

import { emoteExists } from "./emotes";
import { ForumError } from "./errors";
import { type ObjectId, Types } from "./mongo";

export interface ReactionKey {
	emoji?: string;
	emoteId: ObjectId;
}

/** Bytes of an ObjectId. */
const ID_BYTES = 12;

export const emojiId = (emoji: string): ObjectId =>
	new Types.ObjectId(
		createHash("sha256")
			.update(`emoji:${emoji}`)
			.digest()
			.subarray(0, ID_BYTES)
			.toString("hex")
	);

/**
 * The key reaction `id` is stored under, also of an emote that was deleted
 * since: that one can still be taken back (#6364).
 */
export const storedKey = (id: string): ReactionKey =>
	isEmojiReaction(id)
		? { emoji: id, emoteId: emojiId(id) }
		: { emoteId: new Types.ObjectId(id) };

/** The stored key of reaction `id`; throws for what nobody can react with. */
export async function reactionKey(id: string): Promise<ReactionKey> {
	if (isEmojiReaction(id)) {
		if (isOneEmoji(id)) {
			return { emoji: id, emoteId: emojiId(id) };
		}
	} else if (await emoteExists(id)) {
		return { emoteId: new Types.ObjectId(id) };
	}
	throw new ForumError(400, "INVALID_EMOTE", "Unknown emote.");
}

/** The same for what has a heart of its own: there a heart is the like. */
export function reactionKeyBesideLike(id: string): Promise<ReactionKey> {
	if (id === HEART_REACTION) {
		throw new ForumError(400, "INVALID_EMOTE", "The heart is the like here.");
	}
	return reactionKey(id);
}

/** What is already there. */
export interface Reacted {
	/** The different reactions, of everyone. */
	kinds: readonly ObjectId[];
	/** How many of them are the player's. */
	own: number;
}

/** Whether another reaction of this player fits. */
export function assertFits({ kinds, own }: Reacted, emoteId: ObjectId): void {
	if (own >= REACTION_OWN_MAX) {
		throw new ForumError(
			409,
			"TOO_MANY_REACTIONS",
			`You can add up to ${REACTION_OWN_MAX} different reactions. Take one back first.`
		);
	}
	if (
		kinds.length >= REACTION_KINDS_MAX &&
		!kinds.some((kind) => String(kind) === String(emoteId))
	) {
		throw new ForumError(
			409,
			"TOO_MANY_REACTIONS",
			`There are ${REACTION_KINDS_MAX} different reactions here already. Pick one of those.`
		);
	}
}

/** For a thread or post whose author keeps reactions off (#6345). */
export function reactionsOff(): ForumError {
	return new ForumError(403, "REACTIONS_OFF", "Reactions are off here.");
}
