// System posts in the activity feed (legacy post.type 1..17).
//
// Other packages announce events with `publishSystemPost()` (e.g. casino on a
// lottery draw, chat on a marriage). Payloads are structured objects. Legacy
// rows keep their raw `message`; the importer parsed it into `payload` with
// `parseLegacyPostPayload` (@hype/db/lib/legacy-post, the one parser, shared
// with packages/migrate). `describeSystemPost()` (./system-post-describe.ts)
// turns a post into a display headline.
import { type mongoose, type PostKind, PostModel } from "@hype/db";

import type { PostItemsPayload } from "./post-items";

export { parseLegacyPostPayload } from "@hype/db/lib/legacy-post";
export {
	type DescribeContext,
	describeSystemPost,
	ordinal,
	SAFE_EXPLODED_QUIPS,
	type SystemDescription,
	type SystemIcon,
} from "./system-post-describe";

/**
 * Typed payloads per kind (money in integer credit cents; real money as SGD decimals).
 * `PostItemsPayload` is the items the activity bridge adds (#840).
 */
export interface SystemPayloads {
	/** Lifetime goals (kills, ...) and the name of the flair each unlocks. */
	achievement: { goals: { goal: number; item: string; stat: string }[] };
	battlepass_done: { level: number; name: string; slug: string };
	blog: { blogId?: string; legacyBlogId?: number };
	/** `valueCents` is the whole pot, summed over `wins`; `number` the last one. */
	coinflip_win: { number: number; valueCents: number; wins: number };
	community_challenge_completed: {
		/** The week pays by place when it ends (#1406). */
		byPlace?: boolean;
		challengeId?: string;
		/** Imported rows: legacy challenge_community_inventory.id. */
		legacyWeekId?: number;
		name?: string;
		points?: number;
		progress?: number;
	};
	community_challenge_started: {
		/** The week pays by place when it ends (#1406). */
		byPlace?: boolean;
		challengeId?: string;
		/** Imported rows: legacy challenge_community_inventory.id. */
		legacyWeekId?: number;
		name?: string;
		points?: number;
		progress?: number;
	};
	daily_raid: { gamemode: string };
	giveaway: {
		giveawayId?: string;
		hostName?: string;
		title?: string;
	} & Partial<PostItemsPayload>;
	/** One per guild (services/guilds/founding-post): its name and tag now. */
	guild_founded: { name: string; tag: string };
	guild_joined: { name: string; tag: string };
	guild_owner: { name: string; tag: string };
	/** As `coinflip_win`, with the winner's chance in the last round. */
	jackpot_win: {
		chance: number;
		round: number;
		valueCents: number;
		wins: number;
	};
	/** A milestone of the level people see; `rebirths` so far. */
	level_up: { level: number; rebirths: number };
	lfg: {
		description?: string;
		/** Imported rows: legacy lfg party id. */
		legacyPartyId?: number;
		partyId?: string;
		partyName: string;
		playersNeeded: number;
	};
	/** Legacy rows: valueSgd; bridged casino activity: valueCents (credits). */
	lottery_contribution: {
		items: number;
		valueCents?: number;
		valueSgd?: number;
	} & Partial<PostItemsPayload>;
	lottery_status: { lotteryId: string; sumCents: number; tickets: number };
	lottery_winner: {
		lotteryId: string;
		sumCents: number;
		ticket: number;
		winnerName?: string;
		winnerSteamId?: string | null;
		/** Set by the activity bridge when the draw had a winner. */
		won?: boolean;
	} & Partial<PostItemsPayload>;
	marriage: {
		accepterName?: string;
		accepterSteamId?: string;
		proposerName?: string;
		proposerSteamId?: string;
	};
	mystery_box: {
		boxId?: string;
		creatorName?: string;
		/** Imported rows: legacy mysterybox.id. */
		legacyBoxId?: number;
		name?: string;
		priceCents?: number;
	};
	patch: { legacyPatchId?: number; patchId?: string };
	/** Legacy rows: amountSgd; new purchases: amountCents + ISO currency. */
	plus_donation: {
		amountCents?: number;
		amountSgd?: number;
		currency?: string;
		months: number;
	};
	/** The newest finds; `total` counts them all. `how` is a DropHow. */
	rare_drop: {
		how: string;
		items: { name: string; quality: string }[];
		total: number;
	};
	/** From rebirth `from` to `to`, now with this career XP boost. */
	rebirth: { boost: number; chests: number; from: number; to: number };
	safe_exploded: { safeNumber: number };
	safe_new: { safeNumber?: number };
	safe_status: { attempts: number; potCents: number; safeNumber: number };
	safe_unlocked: {
		code?: string;
		potCents?: number;
		safeNumber: number;
		winnerName?: string;
		winnerSteamId?: string;
	};
	/** A frozen season was paid (services/progression/seasons/rewards.ts). */
	season_top: {
		name: string;
		season: number;
		top: { name: string; rank: number; steamId: string }[];
	};
	/** Secret Santa of `year` opened (services/secret-santa/announce.ts). */
	secret_santa: { year: number };
	title_won: { titles: { id: string; name: string; value: number }[] };
	user: Record<string, never>;
}

/**
 * Publish a system post to the activity feed. `actorId` is the user the event
 * is about (shown as the card's author for lfg / plus_donation /
 * lottery_contribution), omitted for pure system events.
 */
export async function publishSystemPost<
	K extends Exclude<PostKind, "user" | "news">,
>(
	kind: K,
	payload: SystemPayloads[K],
	opts: {
		actorId?: string | mongoose.Types.ObjectId;
		actorSteamId?: string;
		refId?: string;
		refType?: string;
		session?: mongoose.ClientSession | null;
	} = {}
) {
	const [post] = await PostModel.create(
		[
			{
				authorId: opts.actorId,
				authorSteamId: opts.actorSteamId,
				kind,
				payload,
				refId: opts.refId,
				refType: opts.refType,
			},
		],
		{ session: opts.session ?? undefined }
	);
	return post;
}
