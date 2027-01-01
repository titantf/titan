// The guild log (issue #688): one `guild_events` row per thing that happened,
// written by the change itself in the same transaction (join, leave, kick,
// rank, hand-over, contract picked or finished, a member's rare drop, a guild
// level, a guild-only giveaway), so the
// log is never made up afterwards. Disband removes every social row of the
// guild (`deleteGuildSocial`); its posts stay rows of social_posts.
import {
	GUILD_DROP_HOWS,
	GUILD_DROP_MIN_QUALITY,
	type GuildDropHow,
	type GuildEventKind,
	type GuildJoinVia,
} from "@hype/contracts/guild-social";
import { type DropHow, qualityRankOf } from "@hype/contracts/item-history";
import {
	DELETED,
	GuildEventModel,
	GuildInviteLinkModel,
	GuildMemberModel,
	GuildPendingModel,
	GuildXpModel,
	mongoose,
	PostModel,
	WITH_GUILD_ONLY,
} from "@hype/db";

import { dropNoticesOfPosts } from "../social/post-notices";

type Id = string | mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

const toId = (id: Id): mongoose.Types.ObjectId =>
	new mongoose.Types.ObjectId(String(id));

export interface GuildEventInput {
	/** Who did it, when not the player (kick, rank, accepted request, invite). */
	byId?: Id | null;
	contract?: string;
	/** The guild-only giveaway (giveaway, giveaway_won). */
	giveaway?: { fromPool?: boolean; number: number; title: string };
	/** Names of the items put in the prize pool (pool_added). */
	items?: string[];
	/** The guild level reached (level). */
	level?: number;
	medal?: "bronze" | "silver" | "gold";
	/** The player the line is about. */
	userId?: Id;
	via?: GuildJoinVia;
}

/** Append one line to a guild's log (inside the caller's transaction). */
export async function logGuildEvent(
	guildId: Id,
	kind: GuildEventKind,
	input: GuildEventInput,
	session?: Session
): Promise<void> {
	await GuildEventModel.create(
		[
			{
				guildId: toId(guildId),
				kind,
				...(input.byId ? { byId: toId(input.byId) } : {}),
				...(input.contract ? { contract: input.contract } : {}),
				...(input.giveaway ? { giveaway: input.giveaway } : {}),
				...(input.items ? { items: input.items } : {}),
				...(input.level ? { level: input.level } : {}),
				...(input.medal ? { medal: input.medal } : {}),
				...(input.userId ? { userId: toId(input.userId) } : {}),
				...(input.via ? { via: input.via } : {}),
			},
		],
		session ? { session } : {}
	);
}

/** An item a player got by luck or play, as the drops feed records it. */
export interface MemberDrop {
	itemId: Id;
	quality: string;
	quantity: number;
	/** Serials of the copies; the line keeps one only when it is one copy. */
	serials: readonly number[];
	userId: Id;
}

const isGuildDropHow = (how: DropHow): how is GuildDropHow =>
	(GUILD_DROP_HOWS as readonly string[]).includes(how);

/**
 * A line for each rare drop of a guild member (GUILD_DROP_MIN_QUALITY and
 * above, dropped or unboxed), in the grant's own transaction. Players in no
 * guild and everything less rare write nothing.
 */
export async function logMemberDrops(
	how: DropHow,
	drops: readonly MemberDrop[],
	session: Session
): Promise<void> {
	if (!isGuildDropHow(how)) {
		return;
	}
	const least = qualityRankOf(GUILD_DROP_MIN_QUALITY);
	const rare = drops.filter((d) => qualityRankOf(d.quality) >= least);
	if (rare.length === 0) {
		return;
	}
	const members = await GuildMemberModel.find(
		{ userId: { $in: [...new Set(rare.map((d) => String(d.userId)))] } },
		"guildId userId",
		{ session }
	).lean<
		{ guildId: mongoose.Types.ObjectId; userId: mongoose.Types.ObjectId }[]
	>();
	const guildOf = new Map(members.map((m) => [String(m.userId), m.guildId]));
	const rows = rare.flatMap((d) => {
		const guildId = guildOf.get(String(d.userId));
		const [serial] = d.serials;
		return guildId
			? [
					{
						guildId,
						how,
						itemId: toId(d.itemId),
						kind: "drop" as const,
						...(d.quantity === 1 && serial ? { serial } : {}),
						userId: toId(d.userId),
					},
				]
			: [];
	});
	if (rows.length > 0) {
		await GuildEventModel.insertMany(rows, { session });
	}
}

/** How a player came in, for the joined line (see `addMember`). */
export interface JoinedVia {
	byId?: Id | null;
	via: GuildJoinVia;
}

/**
 * A player who may no longer invite (kicked, left, set back to member): the
 * links they made and the invites they sent that nobody answered yet stop
 * working with the change.
 */
export async function dropInvitesOf(
	guildId: Id,
	userId: Id,
	session: Session
): Promise<void> {
	await GuildInviteLinkModel.deleteMany(
		{ byId: toId(userId), guildId: toId(guildId) },
		{ session }
	);
	await GuildPendingModel.deleteMany(
		{ byId: toId(userId), guildId: toId(guildId), kind: "invite" },
		{ session }
	);
}

/**
 * Disband: the log, the guild XP and the invite links go with the guild. Its guild-only
 * posts are removed (kept hidden, for staff only, like every removed post)
 * with the notifications about them;
 * the public ones stay in the feed as their authors' own posts.
 */
export async function deleteGuildSocial(
	guildId: Id,
	byId: Id,
	session: Session
): Promise<void> {
	const id = toId(guildId);
	const inside = { deleted: DELETED.visible, guildId: id, guildOnly: true };
	const posts = await PostModel.find(inside, "_id", {
		session,
		...WITH_GUILD_ONLY,
	}).lean();
	await dropNoticesOfPosts(posts, session);
	await PostModel.updateMany(
		inside,
		{
			$set: {
				deleted: DELETED.admin,
				deletedAt: new Date(),
				deletedById: toId(byId),
				deletedReason: "The guild was disbanded",
			},
			$unset: { guildPinnedAt: 1 },
		},
		{ session }
	);
	await PostModel.updateMany(
		{ guildId: id, guildOnly: { $ne: true } },
		{ $unset: { guildId: 1, guildPinnedAt: 1 } },
		{ session }
	);
	await GuildInviteLinkModel.deleteMany({ guildId: id }, { session });
	await GuildEventModel.deleteMany({ guildId: id }, { session });
	await GuildXpModel.deleteMany({ guildId: id }, { session });
}
