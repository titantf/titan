// Notifications + @mentions for the activity feed.
import { markdownText } from "@hype/contracts/markdown-text";
import {
	MENTION_MAX,
	plainMentions,
	readMentions,
} from "@hype/contracts/mentions";
import { type mongoose, NotificationModel } from "@hype/db";

import { newlyMentionedUserIds } from "../core/mention-links";
import { inAudience } from "../guilds/post-access";
import { blockersAmong } from "./block-checks";

type Id = string | mongoose.Types.ObjectId;

export interface SocialNotification {
	message: string;
	payload?: Record<string, unknown>;
	recipientId: Id;
	senderId?: Id;
	title: string;
	type: string;
}

/** Insert activity notifications (legacy sender 'Titan.TF Activity' / 'BOT'). */
export async function notify(
	items: SocialNotification[],
	session?: mongoose.ClientSession | null
): Promise<void> {
	if (items.length === 0) {
		return;
	}
	await NotificationModel.insertMany(
		items.map((n) => ({
			category: "activity",
			message: n.message,
			payload: n.payload,
			recipientId: n.recipientId,
			senderId: n.senderId,
			title: n.title,
			type: n.type,
		})),
		{ session: session ?? undefined }
	);
}

/** Bound the fan-out (legacy had none). */
export const MAX_MENTIONS = MENTION_MAX;

/**
 * Who a text mentions, as lookup keys in order (a SteamID64 for a picked
 * player, the lower-cased handle as typed), each once, max MAX_MENTIONS.
 */
export const extractMentions = (text: string): string[] =>
	readMentions(text, MAX_MENTIONS).map((mention) =>
		mention.kind === "account" ? mention.steamId : mention.handle.toLowerCase()
	);

/** Where a mention was written: the post, or one comment or reply on it. */
export interface MentionPlace {
	/** The comment or reply, when the mention is in one. */
	commentId?: Id;
	context: "post" | "comment" | "reply";
	/** The comment is on a page that is no post (#1636). */
	onPage?: boolean;
	postId: Id;
}

/**
 * The link of one comment: on the post it is under, or on its own page when it
 * is on a page that is no post (#1636).
 */
export const commentHref = (
	place: Pick<MentionPlace, "onPage" | "postId">,
	commentId: Id
): string =>
	`/activity/${place.onPage ? `reply/${String(commentId)}` : String(place.postId)}#comment-${String(commentId)}`;

/** The link a mention notification opens: the post, or the exact comment. */
export const mentionHref = (place: MentionPlace): string =>
	place.commentId
		? commentHref(place, place.commentId)
		: `/activity/${String(place.postId)}`;

/**
 * Tell each player a text mentions, once: never the author, never someone who
 * may not read it or blocked the author, and after an edit only players the
 * old text did not mention. Returns who was told.
 */
export async function notifyMentions(
	opts: MentionPlace & {
		/** The only players who may read it; null: anyone may. */
		audience?: readonly mongoose.Types.ObjectId[] | null;
		authorId: Id;
		authorName: string;
		/** A player who hears about it another way. */
		except?: Id;
		/** The text before an edit: who it mentioned was told already. */
		previous?: string;
		text: string;
	}
): Promise<mongoose.Types.ObjectId[]> {
	const ids = await newlyMentionedUserIds(opts.text, opts.previous);
	// A player who blocked the author is not told (#216).
	const blockers = await blockersAmong(opts.authorId, ids);
	const recipients = ids.filter(
		(id) =>
			String(id) !== String(opts.authorId) &&
			String(id) !== String(opts.except) &&
			!blockers.has(String(id)) &&
			inAudience(opts.audience ?? null, id)
	);
	await notify(
		recipients.map((recipientId) => ({
			message: `${opts.authorName} has mentioned you in a ${opts.context}.`,
			payload: {
				...(opts.commentId ? { commentId: String(opts.commentId) } : {}),
				href: mentionHref(opts),
				postId: String(opts.postId),
			},
			recipientId,
			senderId: opts.authorId,
			title: "New Mention",
			type: "social.mention",
		}))
	);
	return recipients;
}

const characters = new Intl.Segmenter("en", { granularity: "grapheme" });

/** The start of `text`, at most `max` long and never with half an emoji. */
const startOf = (text: string, max: number): string =>
	text.slice(0, characters.segment(text).containing(max)?.index ?? max);

/**
 * First `max` chars of a comment for notification text (plain text; React
 * escapes on render). A picked player reads as `@Name`, and Markdown as its
 * words, so a picture is not a line of code.
 */
export function snippet(text: string, max = 100): string {
	const plain = markdownText(plainMentions(text));
	return plain.length > max ? `${startOf(plain, max)}..` : plain;
}
