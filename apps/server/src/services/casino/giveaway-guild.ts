// What the guild sees of a guild-only giveaway (#6337): a guild-only post in
// its feed (which carries the comments), a line in its log and a notification
// for the members who can enter. And the end of the ones that run when the
// guild is disbanded.
import { isAdult } from "@hype/contracts/age";
import { NEW_MEMBER_WAIT_MS } from "@hype/contracts/guilds-rules";
import {
	GiveawayModel,
	GuildMemberModel,
	GuildModel,
	mongoose,
	NotificationModel,
	PostModel,
	PostSubscriptionModel,
	ProfileModel,
	UserModel,
	WITH_GUILD_ONLY,
} from "@hype/db";
import { ageChecksOn } from "../../lib/age-checks";
import { logGuildEvent } from "../guilds/events";
import { notifyAll } from "../guilds/guards";
import { heldRefs } from "../social/held-items";
import { GUILD_GIVEAWAY_NOTICE } from "./giveaway-members";
import { GUILD_GIVEAWAY_REF } from "./giveaway-post";
import { giveawayLock, returnToHost } from "./giveaway-return";
import { emptyPool, returnToPool } from "./guild-pool";
import type { GiveawayDoc, ObjectId, Session } from "./types";

interface NewGiveaway {
	_id: ObjectId;
	endsAt: Date;
	/** The items are from the prize pool of the guild (#6339). */
	fromPool?: boolean;
	guildId: ObjectId;
	items: { bankItemId: string; price: number }[];
	number: number;
	startedAt: Date;
	title: string;
}

/** The post in the guild's feed; only members and staff read it. */
async function writePost(
	g: NewGiveaway,
	host: { id: string; steamId?: string | null },
	session: Session
): Promise<void> {
	const items = g.items.map((item) => ({
		bankItemId: new mongoose.Types.ObjectId(item.bankItemId),
		price: item.price,
	}));
	const refsOf = await heldRefs(items, session);
	const steamId = host.steamId ?? undefined;
	const [post] = await PostModel.create(
		[
			{
				authorId: host.id,
				authorSteamId: steamId,
				createdAt: g.startedAt,
				guildId: g.guildId,
				guildOnly: true,
				kind: "giveaway",
				payload: {
					giveawayId: String(g._id),
					itemRefs: refsOf(items),
					itemTotal: items.length,
					title: g.title,
				},
				refId: String(g._id),
				refType: GUILD_GIVEAWAY_REF,
			},
		],
		{ session }
	);
	// The host hears of the comments, as the writer of any post does.
	await PostSubscriptionModel.create(
		[{ postId: post?._id, steamId, userId: host.id }],
		{ session }
	);
}

/**
 * The members who hear of it: everyone but the host who can enter before it
 * ends, is old enough for games of chance and left the switch on.
 */
async function audienceOf(
	g: NewGiveaway,
	hostId: string,
	session: Session
): Promise<ObjectId[]> {
	const members = await GuildMemberModel.find(
		{
			guildId: g.guildId,
			joinedAt: { $lt: new Date(g.endsAt.getTime() - NEW_MEMBER_WAIT_MS) },
			userId: { $ne: hostId },
		},
		{ userId: 1 },
		{ session }
	).lean<{ userId: ObjectId }[]>();
	const wanting = await ProfileModel.find(
		{
			"notificationPrefs.guildGiveaways": { $ne: false },
			userId: { $in: members.map((member) => member.userId) },
		},
		{ userId: 1 },
		{ session }
	).lean<{ userId: ObjectId }[]>();
	const ids = wanting.map((profile) => profile.userId);
	if (!ageChecksOn()) {
		return ids;
	}
	const users = await UserModel.find(
		{ _id: { $in: ids } },
		{ ageBracket: 1 },
		{ session }
	).lean<{ _id: ObjectId; ageBracket?: unknown }[]>();
	return users.filter((user) => isAdult(user.ageBracket)).map(({ _id }) => _id);
}

/** Tell the guild, and nobody else. In the transaction that starts it. */
export async function announceToGuild(
	g: NewGiveaway,
	host: { id: string; steamId?: string | null },
	session: Session
): Promise<void> {
	await writePost(g, host, session);
	await logGuildEvent(
		g.guildId,
		"giveaway",
		{
			giveaway: {
				...(g.fromPool ? { fromPool: true } : {}),
				number: g.number,
				title: g.title,
			},
			userId: host.id,
		},
		session
	);
	const guild = await GuildModel.findById(
		g.guildId,
		{ tag: 1 },
		{ session }
	).lean<{ tag: string }>();
	const profile = await ProfileModel.findOne(
		{ userId: host.id },
		{ name: 1 },
		{ session }
	).lean<{ name?: string | null }>();
	const audience = await audienceOf(g, host.id, session);
	await notifyAll(
		audience.map((recipientId) => ({
			href: `/casino/giveaways/${g.number}`,
			message: `${profile?.name || "A member"} started a giveaway ${g.fromPool ? "from the prize pool of" : "for"} your guild: ${g.title}`,
			recipientId,
			senderId: host.id,
			tag: guild?.tag ?? "",
			title: "Guild giveaway",
			type: GUILD_GIVEAWAY_NOTICE,
		})),
		session
	);
}

/**
 * The guild is disbanded: its giveaways end without a draw and every host gets
 * the items back. What is in its prize pool, or was given away from it, goes
 * back to the members who added it. `members` lose the notifications about them.
 */
export async function endGuildGiveaways(
	guild: { _id: ObjectId; ownerId: ObjectId },
	members: readonly ObjectId[],
	session: Session
): Promise<void> {
	const running = await GiveawayModel.find(
		{ guildId: guild._id, guildOnly: true, status: "active" },
		{ _id: 1 },
		{ session, ...WITH_GUILD_ONLY }
	).lean<{ _id: ObjectId }[]>();
	for (const { _id } of running) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, one write at a time
		const g = await GiveawayModel.findOneAndUpdate(
			{ _id, status: "active" },
			{ $set: { endedAt: new Date(), status: "ended" } },
			{ returnDocument: "after", session }
		).lean<GiveawayDoc>();
		if (g?.fromPool) {
			// Back in the pool, which goes to its givers below.
			await returnToPool(g, giveawayLock(g), session);
			await GiveawayModel.updateOne(
				{ _id },
				{ $set: { entryCount: 0, returnedToHost: true } },
				{ session }
			);
		} else if (g) {
			await returnToHost(
				g,
				"Your guild was disbanded and your giveaway ended without a draw",
				session
			);
		}
	}
	await emptyPool(guild, session);
	await NotificationModel.deleteMany(
		{ recipientId: { $in: [...members] }, type: GUILD_GIVEAWAY_NOTICE },
		{ session }
	);
}
