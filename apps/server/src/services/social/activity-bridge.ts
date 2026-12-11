// Activity → feed bridge. Producers in other packages (casino, chat LFG,
// events, commerce, challenges, market) record their public events as core
// `Activity` rows inside their own transactions. Legacy load_posts.php showed
// those events as system posts in the activity feed and on profile timelines,
// so this module mirrors each public, feed-worthy Activity into a system
// `Post` exactly once (unique partial index on { refType: "Activity", refId }).
// Runs every minute from the `social-activity-bridge` job; idempotent, so
// overlapping windows and concurrent runs are harmless.
import type { PostKind } from "@hype/db";
import { ActivityModel, mongoose, PostModel, ProfileModel } from "@hype/db";

import { isDuplicateKey } from "./errors";

type ObjectIdT = mongoose.Types.ObjectId;

/** Mirrored posts carry this refType (refId = Activity id). */
export const ACTIVITY_REF_TYPE = "Activity";
/** First run (no mirrored post yet): backfill this far. */
export const BRIDGE_BACKFILL_MS = 7 * 86_400_000;
/** Re-scan this much before the newest mirrored post (late commits). */
export const BRIDGE_OVERLAP_MS = 10 * 60_000;
const BRIDGE_BATCH = 500;

export interface ActivityLean {
	_id: ObjectIdT;
	actorId?: ObjectIdT | null;
	createdAt: Date;
	payload?: unknown;
	refId?: string | null;
	type: string;
}

interface Winner {
	name: string;
	steamId: string;
}

interface Mapped {
	/** Show the actor as the post author (legacy: lfg, plus, contributions, giveaway, mystery box). */
	authored: boolean;
	kind: Exclude<PostKind, "user">;
	payload: Record<string, unknown>;
}

const num = (v: unknown) =>
	typeof v === "number" && Number.isFinite(v) ? v : 0;
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Map one Activity to a system post, or null when it isn't a feed event. */
export function mapActivity(
	activity: ActivityLean,
	winner: Winner | null
): Mapped | null {
	const p = (activity.payload ?? {}) as Record<string, unknown>;
	const refId = activity.refId ?? undefined;
	switch (activity.type) {
		case "lfg.party":
			return {
				authored: true,
				kind: "lfg",
				payload: {
					description: str(p.description),
					partyId: refId,
					partyName: str(p.title),
					playersNeeded: num(p.players),
				},
			};
		case "events.daily_raid":
			return {
				authored: false,
				kind: "daily_raid",
				payload: { gamemode: str(p.gamemode) },
			};
		case "plus.purchase":
			return {
				authored: true,
				kind: "plus_donation",
				payload: {
					amountCents: num(p.amountCents),
					currency: str(p.currency) || "SGD",
					months: num(p.months),
				},
			};
		case "challenges.community.started":
		case "challenges.community.completed":
			return {
				authored: false,
				kind:
					activity.type === "challenges.community.started"
						? "community_challenge_started"
						: "community_challenge_completed",
				payload: {
					challengeId: refId,
					name: str(p.name),
					points: num(p.goal),
					...(activity.type === "challenges.community.completed"
						? { progress: num(p.goal) }
						: {}),
				},
			};
		case "market.mysterybox":
			return {
				authored: true,
				kind: "mystery_box",
				payload: { boxId: refId, name: str(p.name), priceCents: num(p.price) },
			};
		case "casino.safe.spawned":
			return { authored: false, kind: "safe_new", payload: {} };
		case "casino.safe.unlocked":
			return {
				authored: false,
				kind: "safe_unlocked",
				payload: {
					potCents: num(p.pot),
					safeNumber: num(p.number),
					...(winner
						? { winnerName: winner.name, winnerSteamId: winner.steamId }
						: {}),
				},
			};
		case "casino.safe.exploded":
			return {
				authored: false,
				kind: "safe_exploded",
				payload: { safeNumber: num(p.number) },
			};
		case "casino.safe.report":
			return {
				authored: false,
				kind: "safe_status",
				payload: {
					attempts: num(p.attempts),
					potCents: num(p.pot),
					safeNumber: num(p.number),
				},
			};
		case "casino.lottery.contribution":
			return {
				authored: true,
				kind: "lottery_contribution",
				payload: { items: num(p.items), valueCents: num(p.sum) },
			};
		case "casino.lottery.drawn":
			return {
				authored: false,
				kind: "lottery_winner",
				payload: {
					lotteryId: String(num(p.number)),
					sumCents: num(p.pot),
					ticket: num(p.ticket),
					...(activity.actorId
						? {
								winnerName: winner?.name ?? "",
								winnerSteamId: winner?.steamId ?? "",
								won: true,
							}
						: { winnerSteamId: null }),
				},
			};
		case "casino.lottery.report":
			return {
				authored: false,
				kind: "lottery_status",
				payload: {
					lotteryId: String(num(p.number)),
					sumCents: num(p.pot),
					tickets: num(p.tickets),
				},
			};
		case "casino.giveaway.created":
			return {
				authored: true,
				kind: "giveaway",
				payload: { giveawayId: refId, title: str(p.title) },
			};
		default:
			return null;
	}
}

/** Activity types mirrored into the feed. */
export const BRIDGED_ACTIVITY_TYPES = [
	"lfg.party",
	"events.daily_raid",
	"plus.purchase",
	"challenges.community.started",
	"challenges.community.completed",
	"market.mysterybox",
	"casino.safe.spawned",
	"casino.safe.unlocked",
	"casino.safe.exploded",
	"casino.safe.report",
	"casino.lottery.contribution",
	"casino.lottery.drawn",
	"casino.lottery.report",
	"casino.giveaway.created",
] as const;

async function windowStart(now: Date): Promise<Date> {
	const last = await PostModel.findOne({ refType: ACTIVITY_REF_TYPE })
		.sort("-createdAt")
		.select("createdAt")
		.lean();
	return last
		? new Date(last.createdAt.getTime() - BRIDGE_OVERLAP_MS)
		: new Date(now.getTime() - BRIDGE_BACKFILL_MS);
}

async function loadWinners(activities: ActivityLean[]) {
	const ids = [
		...new Set(
			activities
				.map((a) => (a.actorId ? String(a.actorId) : ""))
				.filter(Boolean)
		),
	];
	if (ids.length === 0) {
		return new Map<string, Winner>();
	}
	const profiles = await ProfileModel.find({
		userId: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) },
	})
		.select("userId name steamId")
		.lean();
	return new Map(
		profiles.map((p) => [
			String(p.userId),
			{ name: p.name ?? "", steamId: p.steamId },
		])
	);
}

async function mirrorBatch(activities: ActivityLean[]): Promise<number> {
	const ids = activities.map((a) => String(a._id));
	const done = new Set(
		(
			await PostModel.find({
				refId: { $in: ids },
				refType: ACTIVITY_REF_TYPE,
			}).distinct("refId")
		).map(String)
	);
	const pending = activities.filter((a) => !done.has(String(a._id)));
	const winners = await loadWinners(pending);
	const docs = pending.flatMap((a) => {
		const winner = a.actorId ? (winners.get(String(a.actorId)) ?? null) : null;
		const mapped = mapActivity(a, winner);
		if (!mapped) {
			return [];
		}
		return [
			{
				authorId: mapped.authored ? (a.actorId ?? undefined) : undefined,
				authorSteamId: mapped.authored ? winner?.steamId : undefined,
				createdAt: a.createdAt,
				kind: mapped.kind,
				payload: mapped.payload,
				refId: String(a._id),
				refType: ACTIVITY_REF_TYPE,
				updatedAt: a.createdAt,
			},
		];
	});
	if (docs.length === 0) {
		return 0;
	}
	try {
		const inserted = await PostModel.insertMany(docs, { ordered: false });
		return inserted.length;
	} catch (error) {
		// A concurrent run mirrored some of them first: the unique index kept one.
		if (isDuplicateKey(error)) {
			const result = (error as { insertedDocs?: unknown[] }).insertedDocs;
			return result?.length ?? 0;
		}
		throw error;
	}
}

/**
 * Mirror public feed-worthy activities created since the newest mirrored post
 * (minus an overlap) into system posts. Returns how many posts were created.
 */
export async function syncActivityPosts({
	now = new Date(),
}: {
	now?: Date;
} = {}): Promise<{ created: number; scanned: number }> {
	let since = await windowStart(now);
	let lastId: ObjectIdT | null = null;
	let created = 0;
	let scanned = 0;
	for (;;) {
		const filter: Record<string, unknown> = {
			type: { $in: BRIDGED_ACTIVITY_TYPES },
			visibility: "public",
		};
		filter.$or = lastId
			? [
					{ createdAt: { $gt: since } },
					{ _id: { $gt: lastId }, createdAt: since },
				]
			: [{ createdAt: { $gte: since } }];
		// biome-ignore lint/performance/noAwaitInLoops: keyset pagination is sequential by design
		const batch = await ActivityModel.find(filter)
			.sort("createdAt _id")
			.limit(BRIDGE_BATCH)
			.select("actorId createdAt payload refId type")
			.lean<ActivityLean[]>();
		if (batch.length === 0) {
			break;
		}
		scanned += batch.length;
		created += await mirrorBatch(batch);
		const tail = batch.at(-1);
		if (!tail || batch.length < BRIDGE_BATCH) {
			break;
		}
		since = tail.createdAt;
		lastId = tail._id;
	}
	return { created, scanned };
}
