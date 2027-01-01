// The players someone actually knows (#1056): a per-player list of recent
// contacts, scored by how much and how recently they interacted. Every player
// search and picker ranks with it (./player-suggestions.ts). Built from a few
// indexed reads (follows, the notifications other players caused, trades,
// guild mates, games on the same server) and kept per player for a minute,
// so typing never rescans history.
import {
	FollowModel,
	GuildMemberModel,
	NotificationModel,
	TradeOfferModel,
} from "@hype/db";

import { playedTogetherInteractions } from "./played-together";

/** One thing two players did together. */
export interface Interaction {
	at: Date | null;
	/** An event with a time worth showing ("Played together 2h ago"). */
	dated?: boolean;
	/** True for standing ties (friends, guild) that do not fade with age. */
	lasting?: boolean;
	/** Plain English, from the viewer's side ("Commented on your post"). */
	reason: string;
	/** The other player's user id. */
	userId: string;
	/** Base weight before the age decay. */
	weight: number;
}

export interface Contact {
	/** Newest interaction, when one has a time. */
	at: Date | null;
	reason: string;
	/** When the reason happened, for a dated one ("2h ago"); else null. */
	reasonAt?: Date | null;
	score: number;
	userId: string;
}

/** An interaction counts half as much after this long. */
export const HALF_LIFE_MS = 14 * 86_400_000;
/** Interactions older than this are not read. */
const LOOKBACK_MS = 90 * 86_400_000;
const NOTIFICATIONS_READ = 300;
const FOLLOWS_READ = 300;
const TRADES_READ = 40;
const GUILD_READ = 60;

/** Notification types other players cause, with their weight and reason. */
const NOTIFICATION_KINDS: Record<string, { reason: string; weight: number }> = {
	"birthday.gift_opened": { reason: "Opened your gift", weight: 12 },
	"forum.award": { reason: "Gave your thread an award", weight: 8 },
	"forum.comment.like": { reason: "Liked your reply", weight: 4 },
	"forum.mention": { reason: "Mentioned you", weight: 10 },
	"forum.reply": { reason: "Replied to you", weight: 10 },
	"gift.received": { reason: "Sent you a gift", weight: 15 },
	"guild.invite": { reason: "Invited you to a guild", weight: 6 },
	"guild.request": { reason: "Asked to join your guild", weight: 6 },
	"lfg.invite": { reason: "Invited you to a party", weight: 6 },
	"lfg.party": { reason: "Partied with you", weight: 12 },
	"party.accept": { reason: "Partied with you", weight: 12 },
	"party.invite": { reason: "Invited you to a party", weight: 6 },
	"party.request": { reason: "Asked to join your party", weight: 6 },
	"santa.matched": { reason: "Your Secret Santa match", weight: 12 },
	"shop.gift.cart": { reason: "Sent you a gift", weight: 15 },
	"shop.gift.item": { reason: "Sent you a gift", weight: 15 },
	"social.award": { reason: "Gave your post an award", weight: 8 },
	"social.comment": { reason: "Commented on your post", weight: 10 },
	"social.like": { reason: "Liked your post", weight: 4 },
	"social.mention": { reason: "Mentioned you", weight: 10 },
	"social.profile_comment": { reason: "Wrote on your profile", weight: 10 },
	"social.quote": { reason: "Quoted your post", weight: 10 },
	"social.reaction": { reason: "Reacted to your post", weight: 4 },
	"social.repost": { reason: "Reposted your post", weight: 4 },
	"supply.gift": { reason: "Sent you a gift", weight: 15 },
};

const TRADE_WEIGHT = 20;
const FRIEND_WEIGHT = 30;
const FOLLOWING_WEIGHT = 12;
const FOLLOWER_WEIGHT = 6;
const GUILD_WEIGHT = 15;

/** How much one interaction is worth now. */
export function interactionValue(i: Interaction, now: Date): number {
	if (i.lasting || !i.at) {
		return i.weight;
	}
	const age = Math.max(0, now.getTime() - i.at.getTime());
	return i.weight * 0.5 ** (age / HALF_LIFE_MS);
}

/**
 * Sums each player's interactions into one score. The reason is the single
 * interaction worth the most now; `at` is the newest one.
 */
export function scoreContacts(
	interactions: Interaction[],
	now: Date,
	selfId?: string
): Contact[] {
	const byUser = new Map<string, Contact & { best: number }>();
	for (const i of interactions) {
		if (i.userId === selfId) {
			continue;
		}
		const value = interactionValue(i, now);
		const reasonAt = i.dated ? i.at : null;
		const row = byUser.get(i.userId);
		if (!row) {
			byUser.set(i.userId, {
				at: i.at,
				best: value,
				reason: i.reason,
				reasonAt,
				score: value,
				userId: i.userId,
			});
			continue;
		}
		row.score += value;
		if (value > row.best) {
			row.best = value;
			row.reason = i.reason;
			row.reasonAt = reasonAt;
		} else if (
			i.reason === row.reason &&
			reasonAt &&
			row.reasonAt &&
			reasonAt > row.reasonAt
		) {
			// The same reason again, later: show the newest time.
			row.reasonAt = reasonAt;
		}
		if (i.at && (!row.at || i.at > row.at)) {
			row.at = i.at;
		}
	}
	return [...byUser.values()]
		.map(({ best: _best, ...c }) => c)
		.sort((a, b) => b.score - a.score);
}

interface Oid {
	toString: () => string;
}

async function followInteractions(userId: string): Promise<Interaction[]> {
	const [mine, theirs] = await Promise.all([
		FollowModel.find({ followerId: userId }, "followeeId createdAt")
			.sort({ createdAt: -1 })
			.limit(FOLLOWS_READ)
			.lean<{ createdAt?: Date; followeeId: Oid }[]>(),
		FollowModel.find({ followeeId: userId }, "followerId createdAt")
			.sort({ createdAt: -1 })
			.limit(FOLLOWS_READ)
			.lean<{ createdAt?: Date; followerId: Oid }[]>(),
	]);
	const followsMe = new Set(theirs.map((f) => String(f.followerId)));
	const out: Interaction[] = mine.map((f) => {
		const id = String(f.followeeId);
		return followsMe.has(id)
			? {
					at: f.createdAt ?? null,
					lasting: true,
					reason: "Friends",
					userId: id,
					weight: FRIEND_WEIGHT,
				}
			: {
					at: f.createdAt ?? null,
					lasting: true,
					reason: "You follow them",
					userId: id,
					weight: FOLLOWING_WEIGHT,
				};
	});
	const iFollow = new Set(out.map((i) => i.userId));
	for (const f of theirs) {
		const id = String(f.followerId);
		if (!iFollow.has(id)) {
			out.push({
				at: f.createdAt ?? null,
				reason: "Follows you",
				userId: id,
				weight: FOLLOWER_WEIGHT,
			});
		}
	}
	return out;
}

async function notificationInteractions(
	userId: string,
	since: Date
): Promise<Interaction[]> {
	// The { recipientId, createdAt } index; rows without a sender are system ones.
	const rows = await NotificationModel.find(
		{ createdAt: { $gte: since }, recipientId: userId },
		"senderId type createdAt"
	)
		.sort({ createdAt: -1 })
		.limit(NOTIFICATIONS_READ)
		.lean<{ createdAt?: Date; senderId?: Oid | null; type?: string }[]>();
	return rows.flatMap((n) => {
		const kind = NOTIFICATION_KINDS[n.type ?? ""];
		return kind && n.senderId
			? [
					{
						at: n.createdAt ?? null,
						dated: true,
						reason: kind.reason,
						userId: String(n.senderId),
						weight: kind.weight,
					},
				]
			: [];
	});
}

interface TradeRow {
	createdAt?: Date;
	partnerId: Oid;
	senderId: Oid;
}

async function tradeInteractions(
	userId: string,
	since: Date
): Promise<Interaction[]> {
	const fields = "senderId partnerId createdAt";
	// Newest first; a player has few offers, all under their { senderId | partnerId } indexes.
	const [sent, received] = await Promise.all([
		TradeOfferModel.find(
			{ createdAt: { $gte: since }, senderId: userId },
			fields
		)
			.sort({ _id: -1 })
			.limit(TRADES_READ)
			.lean<TradeRow[]>(),
		TradeOfferModel.find(
			{ createdAt: { $gte: since }, partnerId: userId },
			fields
		)
			.sort({ _id: -1 })
			.limit(TRADES_READ)
			.lean<TradeRow[]>(),
	]);
	return [...sent, ...received].map((t) => ({
		at: t.createdAt ?? null,
		dated: true,
		reason: "Traded with you",
		userId: String(String(t.senderId) === userId ? t.partnerId : t.senderId),
		weight: TRADE_WEIGHT,
	}));
}

async function guildInteractions(userId: string): Promise<Interaction[]> {
	const me = await GuildMemberModel.findOne({ userId }, "guildId").lean();
	if (!me) {
		return [];
	}
	const mates = await GuildMemberModel.find(
		{ guildId: me.guildId, userId: { $ne: userId } },
		"userId"
	)
		.sort({ joinedAt: -1 })
		.limit(GUILD_READ)
		.lean<{ userId: Oid }[]>();
	return mates.map((m) => ({
		at: null,
		lasting: true,
		reason: "In your guild",
		userId: String(m.userId),
		weight: GUILD_WEIGHT,
	}));
}

/** Everything the viewer did with other players lately, from the database. */
export async function loadInteractions(
	userId: string,
	now = new Date()
): Promise<Interaction[]> {
	const since = new Date(now.getTime() - LOOKBACK_MS);
	const parts = await Promise.all([
		followInteractions(userId),
		notificationInteractions(userId, since),
		tradeInteractions(userId, since),
		guildInteractions(userId),
		// The game sessions are a separate store: a failure there must not
		// empty every picker.
		playedTogetherInteractions(userId, since).catch(() => []),
	]);
	return parts.flat();
}

/** Contacts are kept per player for this long. */
const CONTACTS_TTL_MS = 60_000;
const CONTACTS_CACHE_MAX = 5000;
const contactsCache = new Map<string, { at: number; contacts: Contact[] }>();

/** The viewer's contacts, best first (cached a minute per player). */
export async function recentContacts(
	userId: string,
	now = new Date()
): Promise<Contact[]> {
	const hit = contactsCache.get(userId);
	if (hit && now.getTime() - hit.at < CONTACTS_TTL_MS) {
		return hit.contacts;
	}
	const contacts = scoreContacts(
		await loadInteractions(userId, now),
		now,
		userId
	);
	if (contactsCache.size >= CONTACTS_CACHE_MAX) {
		const oldest = contactsCache.keys().next().value;
		if (oldest !== undefined) {
			contactsCache.delete(oldest);
		}
	}
	contactsCache.delete(userId);
	contactsCache.set(userId, { at: now.getTime(), contacts });
	return contacts;
}

/** Drops a player's cached contacts (tests; after a follow or trade). */
export function forgetContacts(userId?: string): void {
	if (userId) {
		contactsCache.delete(userId);
	} else {
		contactsCache.clear();
	}
}
