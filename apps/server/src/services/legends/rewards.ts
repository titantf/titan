// Rewards of Defeat the 7 Legends, through the existing flair grant path (a
// `FlairUnlock` row per player and item, source "event"; the catalogue items
// are in @hype/contracts/flair-items-profile):
// - a legend falls: its banner to everyone who hit it (damage above 0);
// - all seven fall: the crest banner to everyone who hit all seven;
// - the season ends: each legend's player gets their own legend's banner.
// - the titles (./titles.ts): "Legend Slayer" for a contributor tier on a
//   legend that fell, "Legend of Titan" with the crest.
// Every payout is an idempotent upsert and marks its document paid after, so
// a crash in between only repeats upserts (the `legends-settle` job retries).
// A banner's notification goes out only for the row that upsert made, so a
// retry never tells a player twice.
import {
	LEGEND_CREST_BANNER_ID,
	legendBannerId,
} from "@hype/contracts/flair-legends";
import { legendTierOf } from "@hype/contracts/legends-hunt";
import {
	FlairUnlockModel,
	LegendBossModel,
	LegendDamageModel,
	LegendHuntModel,
	type mongoose,
} from "@hype/db";

import { Failures } from "../../lib/failures";
import { notify } from "../core/notifications";
import { logGameError } from "../game/core/log";
import { startDefeatLoot } from "./loot-grant";
import { LEGENDS_PAGE, legendTitle } from "./news";
import {
	grantLegendTitle,
	LEGEND_OF_TITAN_TITLE,
	LEGEND_SLAYER_TITLE,
} from "./titles";

type Id = mongoose.Types.ObjectId;

/** Unlocks written per bulk write. */
const GRANT_BATCH = 1000;

/** The notification of a new unlock, to players whose account is known. */
export interface FlairNotice {
	message: string;
	title: string;
	userOf: ReadonlyMap<string, Id>;
}

/** Tell each player whose unlock was made now (never fails the payout). */
async function noticeNew(
	itemId: string,
	batch: readonly string[],
	upserted: Record<number, unknown> | undefined,
	notice: FlairNotice
): Promise<void> {
	for (const index of Object.keys(upserted ?? {})) {
		const steamId = batch[Number(index)];
		const userId = steamId ? notice.userOf.get(steamId) : undefined;
		if (!userId) {
			continue;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one notice per new unlock
			await notify({
				href: LEGENDS_PAGE,
				message: notice.message,
				payload: { itemId },
				recipientId: userId,
				title: notice.title,
				type: "legends.banner",
			});
		} catch (error) {
			logGameError("[legends] banner notice failed", error);
		}
	}
}

/**
 * Give `itemId` to every player in `steamIds` (owners keep their row), and
 * with `notice`, tell the ones it is new to.
 */
export async function grantLegendFlair(
	itemId: string,
	steamIds: readonly string[],
	now: Date = new Date(),
	notice?: FlairNotice
): Promise<number> {
	const unique = [...new Set(steamIds.filter(Boolean))];
	for (let i = 0; i < unique.length; i += GRANT_BATCH) {
		const batch = unique.slice(i, i + GRANT_BATCH);
		const ops = batch.map((steamId) => ({
			updateOne: {
				filter: { itemId, steamId },
				update: { $setOnInsert: { createdAt: now, source: "event" } },
				upsert: true,
			},
		}));
		// biome-ignore lint/performance/noAwaitInLoops: bounded batches, in order
		const res = await FlairUnlockModel.bulkWrite(ops, { ordered: false });
		if (notice) {
			await noticeNew(itemId, batch, res.upsertedIds, notice);
		}
	}
	return unique.length;
}

interface Hitter {
	damage: number;
	steamId: string;
	userId: Id;
}

/** Every player with damage on one boss. */
async function hittersOf(bossId: Id): Promise<Hitter[]> {
	return await LegendDamageModel.find(
		{ bossId, damage: { $gt: 0 } },
		{ _id: 0, damage: 1, steamId: 1, userId: 1 }
	).lean<Hitter[]>();
}

const userMap = (rows: readonly { steamId: string; userId: Id }[]) =>
	new Map(rows.map((r) => [r.steamId, r.userId]));

/**
 * A beaten boss's banner to everyone who hit it, then the crest when it was
 * the last of the seven. Does nothing for a boss not beaten or already paid.
 */
export async function payBossBanners(
	bossId: Id,
	now: Date = new Date()
): Promise<{ crest: number; paid: number }> {
	const boss = await LegendBossModel.findOne(
		{ _id: bossId, bannersPaidAt: null, beatenAt: { $ne: null } },
		{ hunt: 1, name: 1, slot: 1 }
	).lean<{ _id: Id; hunt: Id; name: string; slot: number }>();
	if (!boss) {
		return { crest: 0, paid: 0 };
	}
	// The loot (#863) runs in the background: it is one transaction per player.
	startDefeatLoot(boss._id);
	const hitters = await hittersOf(boss._id);
	const paid = await grantLegendFlair(
		legendBannerId(boss.slot),
		hitters.map((h) => h.steamId),
		now,
		{
			message: `You helped beat ${legendTitle(boss)}. Its banner is yours.`,
			title: "Legend banner",
			userOf: userMap(hitters),
		}
	);
	await grantLegendTitle(
		LEGEND_SLAYER_TITLE,
		hitters.filter((h) => legendTierOf(h.damage)).map((h) => h.userId)
	);
	await LegendBossModel.updateOne(
		{ _id: boss._id },
		{ $set: { bannersPaidAt: now } }
	);
	return { crest: await payCrest(boss.hunt, now), paid };
}

/** The crest to everyone who hit all seven, once all seven are beaten. */
export async function payCrest(
	huntId: Id,
	now: Date = new Date()
): Promise<number> {
	const hunt = await LegendHuntModel.findOne(
		{ _id: huntId, crestPaidAt: null },
		{ _id: 1 }
	).lean();
	if (!hunt) {
		return 0;
	}
	const bosses = await LegendBossModel.find(
		{ hunt: huntId },
		{ beatenAt: 1 }
	).lean<{ _id: Id; beatenAt: Date | null }[]>();
	if (bosses.length === 0 || bosses.some((b) => !b.beatenAt)) {
		return 0;
	}
	const rows = await LegendDamageModel.aggregate<{ _id: string; userId: Id }>([
		{
			$match: { bossId: { $in: bosses.map((b) => b._id) }, damage: { $gt: 0 } },
		},
		{
			$group: {
				_id: "$steamId",
				bosses: { $sum: 1 },
				userId: { $first: "$userId" },
			},
		},
		{ $match: { bosses: bosses.length } },
	]);
	const paid = await grantLegendFlair(
		LEGEND_CREST_BANNER_ID,
		rows.map((r) => r._id),
		now,
		{
			message:
				"All seven legends fell. The crest is yours for hitting each one.",
			title: "Legends crest",
			userOf: userMap(rows.map((r) => ({ steamId: r._id, userId: r.userId }))),
		}
	);
	await grantLegendTitle(
		LEGEND_OF_TITAN_TITLE,
		rows.map((r) => r.userId)
	);
	await LegendHuntModel.updateOne(
		{ _id: huntId },
		{ $set: { crestPaidAt: now } }
	);
	return paid;
}

/** Each legend's player gets their own banner once the season is over. */
async function settleHunt(huntId: Id, now: Date): Promise<number> {
	const bosses = await LegendBossModel.find(
		{ hunt: huntId },
		{ slot: 1, steamId: 1 }
	).lean<{ slot: number; steamId: string }[]>();
	for (const boss of bosses) {
		// biome-ignore lint/performance/noAwaitInLoops: seven bosses, in order
		await grantLegendFlair(legendBannerId(boss.slot), [boss.steamId], now);
	}
	await LegendHuntModel.updateOne(
		{ _id: huntId },
		{ $set: { settledAt: now } }
	);
	return bosses.length;
}

/**
 * The `legends-settle` job: banners of beaten bosses not paid yet (a payout
 * the fold could not finish), the crest of hunts whose payout was cut off
 * after the last boss's banners, and the legends' own banners of hunts whose
 * season ended. One that fails does not stop the others; the call throws after
 * them, and the next run tries it.
 */
export async function settleLegends(
	now: Date = new Date()
): Promise<{ bosses: number; crests: number; settled: number }> {
	const unpaid = await LegendBossModel.find(
		{ bannersPaidAt: null, beatenAt: { $ne: null } },
		{ _id: 1 }
	).lean<{ _id: Id }[]>();
	const failures = new Failures();
	for (const boss of unpaid) {
		// biome-ignore lint/performance/noAwaitInLoops: one boss at a time
		await failures.run(
			{ action: "legends.banners_failed", bossId: String(boss._id) },
			() => payBossBanners(boss._id, now)
		);
	}
	const uncrowned = await LegendHuntModel.find(
		{ crestPaidAt: null },
		{ _id: 1 }
	).lean<{ _id: Id }[]>();
	let crests = 0;
	for (const hunt of uncrowned) {
		// biome-ignore lint/performance/noAwaitInLoops: one hunt a season
		const paid = await failures.run(
			{ action: "legends.crest_failed", huntId: String(hunt._id) },
			() => payCrest(hunt._id, now)
		);
		crests += paid ?? 0;
	}
	const ended = await LegendHuntModel.find(
		{ endsAt: { $lte: now }, settledAt: null },
		{ _id: 1 }
	).lean<{ _id: Id }[]>();
	let settled = 0;
	for (const hunt of ended) {
		// biome-ignore lint/performance/noAwaitInLoops: one hunt a season
		const given = await failures.run(
			{ action: "legends.settle_failed", huntId: String(hunt._id) },
			() => settleHunt(hunt._id, now)
		);
		settled += given ?? 0;
	}
	failures.throwIfAny("rewards of the legends could not be given");
	return { bosses: unpaid.length, crests, settled };
}
