// A player's big moments in the activity feed (issue #755). Each is written
// in the transaction of the event itself (./moment-events.ts), so nothing
// that happened before this shipped is ever posted and a failed event posts
// nothing. There is no job that looks back.
//
// Rules:
// - The player decides: a private profile never posts, a private inventory
//   never posts item finds, and each kind has a switch in Settings > Privacy
//   (@hype/contracts/feed-settings). Turning one off, or going private, also
//   takes down what is already in the feed.
// - Many small events make one post: the next one of the same kind by the
//   same player within MERGE_MS updates the post instead of writing another.
import {
	FEED_SWITCH,
	type FeedKind,
	type FeedSettingKey,
	type MomentKind,
} from "@hype/contracts/feed-settings";
import { DELETED, type mongoose, PostModel, ProfileModel } from "@hype/db";

import { publishSystemPost, type SystemPayloads } from "./system-posts";

const HOUR_MS = 3_600_000;

/** The next event of the same kind this soon after a post joins it. */
export const MERGE_MS: Readonly<Record<MomentKind, number>> = {
	achievement: 24 * HOUR_MS,
	battlepass_done: 24 * HOUR_MS,
	coinflip_win: 6 * HOUR_MS,
	guild_joined: 24 * HOUR_MS,
	guild_owner: 24 * HOUR_MS,
	jackpot_win: 6 * HOUR_MS,
	level_up: 24 * HOUR_MS,
	rare_drop: 6 * HOUR_MS,
	rebirth: 24 * HOUR_MS,
	// The titles of a day are given out together.
	title_won: 12 * HOUR_MS,
};

/** Feed posts about a guild itself, by `refId` (they have no `guildId`). */
export const GUILD_NEWS_KINDS = [
	"guild_founded",
	"guild_joined",
	"guild_owner",
] as const;

type Session = mongoose.ClientSession | null | undefined;
type Id = string | mongoose.Types.ObjectId;

type FeedChoices = Partial<
	Record<FeedSettingKey | "privateInventory" | "privateProfile", boolean | null>
>;

interface Player {
	settings?: FeedChoices | null;
	steamId: string;
}

/** Whether a player lets this kind of moment into the feed. */
export function sharesMoment(
	player: Pick<Player, "settings">,
	kind: FeedKind
): boolean {
	const settings = player.settings ?? {};
	return !(
		settings.privateProfile === true ||
		(kind === "rare_drop" && settings.privateInventory === true) ||
		settings[FEED_SWITCH[kind]] === false
	);
}

export const feedPlayer = (userId: Id, session?: Session) =>
	ProfileModel.findOne({ userId })
		.select("steamId settings")
		.session(session ?? null)
		.lean<Player>();

export interface MomentOptions {
	/** When it happened; now when left out. */
	now?: Date;
	refId?: string;
	refType?: string;
	session?: Session;
}

/**
 * Post a moment of `userId`, or fold it into their post of the same kind from
 * the last MERGE_MS. `merge` builds the payload from the post's current one.
 */
export async function shareMoment<K extends MomentKind>(
	kind: K,
	userId: Id,
	payload: SystemPayloads[K],
	merge: (previous: Partial<SystemPayloads[K]>) => SystemPayloads[K],
	{ now = new Date(), refId, refType, session = null }: MomentOptions = {}
): Promise<void> {
	const player = await feedPlayer(userId, session);
	if (!(player && sharesMoment(player, kind))) {
		return;
	}
	const recent = await PostModel.findOne({
		authorId: userId,
		createdAt: { $gte: new Date(now.getTime() - MERGE_MS[kind]) },
		deleted: DELETED.visible,
		kind,
	})
		.sort({ createdAt: -1 })
		.select("payload")
		.session(session)
		.lean<{ _id: mongoose.Types.ObjectId; payload?: unknown }>();
	if (recent) {
		await PostModel.updateOne(
			{ _id: recent._id },
			{
				$set: {
					payload: merge((recent.payload ?? {}) as Partial<SystemPayloads[K]>),
					...(refId ? { refId } : {}),
					updatedAt: now,
				},
			},
			{ session: session ?? undefined }
		);
		return;
	}
	await publishSystemPost(kind, payload, {
		actorId: userId,
		actorSteamId: player.steamId,
		refId,
		refType,
		session,
	});
}

/** The kinds a settings change takes out of the feed (a private profile: all). */
export function switchedOff(
	patch: Readonly<Record<string, unknown>>
): FeedKind[] {
	return (Object.keys(FEED_SWITCH) as FeedKind[]).filter(
		(kind) => !sharesMoment({ settings: patch as FeedChoices }, kind)
	);
}

/** The player turned kinds off: their posts of those kinds leave the feed. */
export async function withdrawMoments(
	userId: Id,
	kinds: readonly FeedKind[],
	now = new Date()
): Promise<void> {
	if (kinds.length === 0) {
		return;
	}
	await PostModel.updateMany(
		{
			authorId: userId,
			deleted: DELETED.visible,
			kind: { $in: [...kinds] },
		},
		{
			$set: {
				deleted: DELETED.author,
				deletedAt: now,
				deletedById: userId,
				deletedReason: "The player turned this kind of post off",
			},
		}
	);
}
