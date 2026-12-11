// System posts in the activity feed (legacy post.type 1..17).
//
// Other packages announce events with `publishSystemPost()` (e.g. casino on a
// lottery draw, chat on a marriage). Payloads are structured objects. Legacy
// rows keep their raw `message`; the importer parsed it into `payload` with
// `parseLegacyPostPayload` (@hype/db/lib/legacy-post, the one parser, shared
// with packages/migrate). `describeSystemPost()` (./system-post-describe.ts)
// turns a post into a display headline.
import type { mongoose, PostKind } from "@hype/db";
import { PostModel } from "@hype/db";

export { parseLegacyPostPayload } from "@hype/db/lib/legacy-post";
export {
	type DescribeContext,
	describeSystemPost,
	ordinal,
	SAFE_EXPLODED_QUIPS,
	type SystemDescription,
	type SystemIcon,
} from "./system-post-describe";

/** Typed payloads per kind (money in integer credit cents; real money as SGD decimals). */
export interface SystemPayloads {
	blog: { blogId?: string; legacyBlogId?: number };
	community_challenge_completed: {
		challengeId?: string;
		/** Imported rows: legacy challenge_community_inventory.id. */
		legacyWeekId?: number;
		name?: string;
		points?: number;
		progress?: number;
	};
	community_challenge_started: {
		challengeId?: string;
		/** Imported rows: legacy challenge_community_inventory.id. */
		legacyWeekId?: number;
		name?: string;
		points?: number;
		progress?: number;
	};
	daily_raid: { gamemode: string };
	giveaway: { giveawayId?: string; hostName?: string; title?: string };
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
	};
	lottery_status: { lotteryId: string; sumCents: number; tickets: number };
	lottery_winner: {
		lotteryId: string;
		sumCents: number;
		ticket: number;
		winnerName?: string;
		winnerSteamId?: string | null;
		/** Set by the activity bridge when the draw had a winner. */
		won?: boolean;
	};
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
