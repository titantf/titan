// Rewards of Defeat the 7 Legends, through the existing flair grant path (a
// `FlairUnlock` row per player and item, source "event"; the catalogue items
// are in @hype/contracts/flair-items-profile):
// - a legend falls: its banner to everyone who hit it (damage above 0);
// - all seven fall: the crest banner to everyone who hit all seven;
// - the season ends: each legend's player gets their own legend's banner.
// Every payout is an idempotent upsert and marks its document paid after, so
// a crash in between only repeats upserts (the `legends-settle` job retries).
//
// The spec's titles ("Legend Slayer", "Legend of Titan") are not granted:
// the site has no permanent titles yet (services/titles holds only the daily
// and region titles).
import {
	LEGEND_CREST_BANNER_ID,
	legendBannerId,
} from "@hype/contracts/flair-legends";
import {
	FlairUnlockModel,
	LegendBossModel,
	LegendDamageModel,
	LegendHuntModel,
	type mongoose,
} from "@hype/db";

type Id = mongoose.Types.ObjectId;

/** Unlocks written per bulk write. */
const GRANT_BATCH = 1000;

/** Give `itemId` to every player in `steamIds` (owners keep their row). */
export async function grantLegendFlair(
	itemId: string,
	steamIds: readonly string[],
	now: Date = new Date()
): Promise<number> {
	const unique = [...new Set(steamIds.filter(Boolean))];
	for (let i = 0; i < unique.length; i += GRANT_BATCH) {
		const ops = unique.slice(i, i + GRANT_BATCH).map((steamId) => ({
			updateOne: {
				filter: { itemId, steamId },
				update: { $setOnInsert: { createdAt: now, source: "event" } },
				upsert: true,
			},
		}));
		// biome-ignore lint/performance/noAwaitInLoops: bounded batches, in order
		await FlairUnlockModel.bulkWrite(ops, { ordered: false });
	}
	return unique.length;
}

/** Every player with damage on one boss. */
async function hittersOf(bossId: Id): Promise<string[]> {
	const rows = await LegendDamageModel.find(
		{ bossId, damage: { $gt: 0 } },
		{ _id: 0, steamId: 1 }
	).lean<{ steamId: string }[]>();
	return rows.map((r) => r.steamId);
}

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
		{ hunt: 1, slot: 1 }
	).lean<{ _id: Id; hunt: Id; slot: number }>();
	if (!boss) {
		return { crest: 0, paid: 0 };
	}
	const paid = await grantLegendFlair(
		legendBannerId(boss.slot),
		await hittersOf(boss._id),
		now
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
	const rows = await LegendDamageModel.aggregate<{ _id: string }>([
		{
			$match: { bossId: { $in: bosses.map((b) => b._id) }, damage: { $gt: 0 } },
		},
		{ $group: { _id: "$steamId", bosses: { $sum: 1 } } },
		{ $match: { bosses: bosses.length } },
	]);
	const paid = await grantLegendFlair(
		LEGEND_CREST_BANNER_ID,
		rows.map((r) => r._id),
		now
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
 * the fold could not finish), and the legends' own banners of hunts whose
 * season ended.
 */
export async function settleLegends(
	now: Date = new Date()
): Promise<{ bosses: number; settled: number }> {
	const unpaid = await LegendBossModel.find(
		{ bannersPaidAt: null, beatenAt: { $ne: null } },
		{ _id: 1 }
	).lean<{ _id: Id }[]>();
	for (const boss of unpaid) {
		// biome-ignore lint/performance/noAwaitInLoops: one boss at a time
		await payBossBanners(boss._id, now);
	}
	const ended = await LegendHuntModel.find(
		{ endsAt: { $lte: now }, settledAt: null },
		{ _id: 1 }
	).lean<{ _id: Id }[]>();
	let settled = 0;
	for (const hunt of ended) {
		// biome-ignore lint/performance/noAwaitInLoops: one hunt a season
		settled += await settleHunt(hunt._id, now);
	}
	return { bosses: unpaid.length, settled };
}
