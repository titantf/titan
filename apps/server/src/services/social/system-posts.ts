// System posts in the activity feed (legacy post.type 1..17).
//
// Other packages announce events with `publishSystemPost()` (e.g. casino on a
// lottery draw, chat on a marriage). Payloads are structured objects. Legacy
// rows keep their raw `message`; the importer parsed it into `payload` with
// `parseLegacyPostPayload` (@hype/db/lib/legacy-post, the one parser, shared
// with packages/migrate). `describeSystemPost()` (./system-post-describe.ts)
// turns a post into a display headline.
import { type mongoose, type PostKind, PostModel } from "@hype/db";

import { queueGlobalLine } from "./global-lines";
import type { FoundItem, PostItemRef, PostItemsPayload } from "./item-refs";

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
 * What a post of small events names: a thread, a loadout, a traded item. An
 * item of a trade also says which one it is, for its tile (#840).
 */
export interface NamedThing extends PostItemRef {
	/** What the post links to while it tells of one event. */
	id?: string;
	/** The map it happened on, for the post's picture. */
	map?: string;
	/** Without colour codes. */
	name: string;
	/** A TF2 item on the Outpost, not one of titan's (#1369). */
	tf2?: true;
}

/** Small events of one kind in one post, the newest first. */
export interface NamedThings {
	/** How many events the post tells of. */
	count: number;
	things: NamedThing[];
	/** How many things there were; `things` keeps the newest. */
	total: number;
}

/**
 * Typed payloads per kind (money in integer credit cents; real money as SGD decimals).
 * `PostItemsPayload` is the items the event was about (#840).
 */
export interface SystemPayloads {
	/** Lifetime goals (kills, ...) and the name of the flair each unlocks. */
	achievement: { goals: { goal: number; item: string; stat: string }[] };
	/** Every door of the calendar of `year`, from the player's first one. */
	advent_done: { year: number };
	/** `years` since the wedding with this partner. */
	anniversary: {
		partnerName: string;
		partnerSteamId: string;
		years: number;
	};
	battlepass_done: { level: number; name: string; slug: string };
	/** `what` is the product's slug. The amount is never stored. */
	big_purchase: { count: number; what: string };
	/** `year` is the one of this birthday, never the birth year. */
	birthday: { steamId: string; year: number };
	blog: { blogId?: string; legacyBlogId?: number };
	bounty_head: NamedThings;
	card_set_done: NamedThings;
	/** The best floor of the Climb the player ever reached. */
	climb_best: { floor: number };
	/**
	 * `coins` is the whole pot in Lucky Coins, summed over `wins`; `number` the
	 * last one. A post from before Lucky Coins has `valueCents` instead.
	 */
	coinflip_win: {
		coins?: number;
		number: number;
		valueCents?: number;
		wins: number;
	} & Partial<PostItemsPayload>;
	collection_done: NamedThings;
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
	/** The goal is met and the week goes on in Overtime (#1970). */
	community_challenge_overtime: {
		challengeId?: string;
		name?: string;
		/** The goal that was met. */
		points?: number;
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
	/** A place in the top 3 of a community goal. */
	community_place: { rank: number; week: number };
	contract_done: NamedThings;
	daily_raid: { gamemode: string };
	flair_unlocked: NamedThings;
	giveaway: {
		giveawayId?: string;
		hostName?: string;
		title?: string;
	} & Partial<PostItemsPayload>;
	/** The medals of a guild's finished week of contracts. */
	guild_contract: { gold: number; name: string; silver: number; tag: string };
	/** One per guild (services/guilds/founding-post): its name and tag now. */
	guild_founded: { name: string; tag: string };
	guild_joined: { name: string; tag: string };
	guild_owner: { name: string; tag: string };
	guild_renamed: { name: string; tag: string };
	item_crafted: NamedThings;
	/** As `coinflip_win`, with the winner's chance in the last round. */
	jackpot_win: {
		chance: number;
		coins?: number;
		round: number;
		valueCents?: number;
		wins: number;
	} & Partial<PostItemsPayload>;
	/** The winner is left out when their profile is private. */
	legend_defeated: {
		legend: string;
		winnerName?: string;
		winnerSteamId?: string;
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
		/** What the party plays (#2202); a post from before has none. */
		target?: string;
	};
	loadout_shared: NamedThings;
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
	/** `total` medals, each with its copy. */
	medal_earned: NamedThings;
	mission_done: NamedThings;
	mystery_box: {
		boxId?: string;
		creatorName?: string;
		/** Imported rows: legacy mysterybox.id. */
		legacyBoxId?: number;
		name?: string;
		priceCents?: number;
	};
	pack_done: NamedThings;
	patch: { legacyPatchId?: number; patchId?: string };
	/** Whole hours on the servers, a milestone. */
	playtime: { hours: number };
	/** Legacy rows: amountSgd; new purchases: amountCents + ISO currency. */
	plus_donation: {
		amountCents?: number;
		amountSgd?: number;
		currency?: string;
		months: number;
	};
	/** The best finds; `total` counts them all. `how` is a DropHow. */
	rare_drop: {
		how: string;
		items: FoundItem[];
		total: number;
	};
	/** From rebirth `from` to `to`, now with this career XP boost. */
	rebirth: {
		boost: number;
		chests: number;
		/** Times the credits too, once a rebirth gives that. */
		credits?: number;
		from: number;
		to: number;
	};
	/** Good trade ratings so far, a milestone. */
	reputation: { count: number; steamId: string };
	safe_exploded: { safeNumber: number };
	safe_new: { safeNumber?: number };
	safe_status: {
		attempts: number;
		/** The one-off prize staff put on it, when there is one (#382). */
		bonusCents?: number;
		potCents: number;
		safeNumber: number;
	};
	safe_unlocked: {
		/** Paid with the pot, when staff had put one on it (#382). */
		bonusCents?: number;
		code?: string;
		potCents?: number;
		safeNumber: number;
		winnerName?: string;
		winnerSteamId?: string;
	};
	santa_opened: NamedThings;
	screenshot_shared: NamedThings;
	/** The player finished a season in the top 3. */
	season_place: { name: string; rank: number; season: number };
	/** A frozen season was paid (services/progression/seasons/rewards.ts). */
	season_top: {
		name: string;
		season: number;
		top: { name: string; rank: number; steamId: string }[];
	};
	/** Secret Santa of `year` opened (services/secret-santa/announce.ts). */
	secret_santa: { year: number };
	thread_new: NamedThings;
	title_won: { titles: { id: string; name: string; value: number }[] };
	/** A tournament ended (services/tournaments/payout.ts). */
	tournament_top: {
		name: string;
		top: { name: string; rank: number; steamId: string }[];
		tournamentId: string;
	};
	/** `things` are the items on offer, `count` the trade posts. */
	trade_posted: NamedThings;
	trade_sold: NamedThings;
	/** As `rare_drop`, each with the name of its effect. */
	unusual_drop: {
		how: string;
		items: (FoundItem & { effect: string })[];
		total: number;
	};
	user: Record<string, never>;
	vote_accepted: NamedThings;
	/** `source` is where the weapon came from: "giant" or "legend". */
	weapon_kept: {
		items: (FoundItem & { source: string })[];
		total: number;
	};
	workshop_accepted: NamedThings;
}

interface PostOptions {
	actorId?: string | mongoose.Types.ObjectId;
	actorSteamId?: string;
	refId?: string;
	refType?: string;
	session?: mongoose.ClientSession | null;
}

type SystemKind = Exclude<PostKind, "user" | "news" | "page">;

/**
 * Publish a system post to the activity feed, and on the waiting list of the
 * all-server chat line when its kind goes there (./global-lines.ts). `actorId` is the user the event
 * is about (shown as the card's author for lfg / plus_donation /
 * lottery_contribution), omitted for pure system events.
 */
export async function publishSystemPost<K extends SystemKind>(
	kind: K,
	payload: SystemPayloads[K],
	opts: PostOptions = {}
) {
	await queueGlobalLine(kind, payload, {
		session: opts.session,
		steamId: opts.actorSteamId,
	});
	return await createSystemPost(kind, payload, opts);
}

/** The post alone, for a caller that queued its chat line itself. */
export async function createSystemPost<K extends SystemKind>(
	kind: K,
	payload: SystemPayloads[K],
	opts: PostOptions = {}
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
