// Notifications + @mentions for the activity feed.
import type { mongoose } from "@hype/db";
import { NotificationModel, ProfileModel } from "@hype/db";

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

/** Legacy mention regex: /(^|[^a-z0-9_])@([a-z0-9_]+)/i. */
const MENTION_RE = /(?<lead>^|[^a-z0-9_])@(?<handle>[a-z0-9_]+)/giu;
const STEAMID64_RE = /^7656\d{13}$/u;
const DIGITS_RE = /^\d+$/u;
/** Bound the fan-out (legacy had none). */
export const MAX_MENTIONS = 10;

/** Unique mention tokens in order of appearance (max MAX_MENTIONS). */
export function extractMentions(text: string): string[] {
	const tokens: string[] = [];
	for (const match of text.matchAll(MENTION_RE)) {
		const [, , token] = match;
		if (token && !tokens.includes(token.toLowerCase())) {
			tokens.push(token.toLowerCase());
		}
		if (tokens.length >= MAX_MENTIONS) {
			break;
		}
	}
	return tokens;
}

/**
 * Resolve mention tokens to user ids. A token is a SteamID64, a legacy numeric
 * profile id (legacy `@<user.id>`), or a username (case-insensitive).
 */
export async function resolveMentions(
	tokens: string[]
): Promise<mongoose.Types.ObjectId[]> {
	if (tokens.length === 0) {
		return [];
	}
	const steamIds = tokens.filter((t) => STEAMID64_RE.test(t));
	const legacyIds = tokens
		.filter((t) => DIGITS_RE.test(t) && !STEAMID64_RE.test(t))
		.map(Number);
	const usernames = tokens.filter((t) => !DIGITS_RE.test(t));
	const or: Record<string, unknown>[] = [];
	if (steamIds.length > 0) {
		or.push({ steamId: { $in: steamIds } });
	}
	if (legacyIds.length > 0) {
		or.push({ legacyId: { $in: legacyIds } });
	}
	const [byIds, byName] = await Promise.all([
		or.length > 0
			? ProfileModel.find({ $or: or }).select("userId").lean()
			: Promise.resolve([]),
		usernames.length > 0
			? ProfileModel.find({ username: { $in: usernames } })
					.collation({ locale: "en", strength: 2 })
					.select("userId")
					.lean()
			: Promise.resolve([]),
	]);
	const seen = new Set<string>();
	const ids: mongoose.Types.ObjectId[] = [];
	for (const p of [...byIds, ...byName]) {
		const key = String(p.userId);
		if (!seen.has(key)) {
			seen.add(key);
			ids.push(p.userId as mongoose.Types.ObjectId);
		}
	}
	return ids;
}

/** Notify every mentioned user except the author. */
export async function notifyMentions(opts: {
	authorId: Id;
	authorName: string;
	context: "post" | "comment";
	postId: Id;
	text: string;
}): Promise<number> {
	const ids = await resolveMentions(extractMentions(opts.text));
	const recipients = ids.filter((id) => String(id) !== String(opts.authorId));
	await notify(
		recipients.map((recipientId) => ({
			message: `${opts.authorName} has mentioned you in a ${opts.context}.`,
			payload: {
				href: `/activity/${opts.postId}`,
				postId: String(opts.postId),
			},
			recipientId,
			senderId: opts.authorId,
			title: "New Mention",
			type: "social.mention",
		}))
	);
	return recipients.length;
}

/** First `max` chars of a comment for notification text (plain text; React escapes on render). */
export const snippet = (text: string, max = 100): string =>
	text.length > max ? `${text.slice(0, max)}..` : text;
