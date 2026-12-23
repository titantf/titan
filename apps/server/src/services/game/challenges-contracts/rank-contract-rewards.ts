// What a class contract pays, as reward rows (#749): credits, XP and gems
// through the legacy Display items, level-up chests by rarity, and the
// contract's own title and name tag (./rank-contract-trophies.ts). The seed
// (./rank-contracts-seed.ts) writes these rows for new contracts. Two
// one-time upgrades move live contracts on, once per database each:
// `upgradeRankRewardsOnce` (job `upgrade-rank-rewards`) from the first
// ladder's rewards to the raised ones with a name tag per rank from Grand
// Quest up, then `addContractTrophiesOnce` (job `add-contract-trophies`) to a
// title and name tag per contract, which it also gives to players who
// finished one before.
import type { ClassTier } from "@hype/contracts/contract-ranks";
import {
	ContractModel,
	ContractRunModel,
	GameContractMetaModel,
	GameContractRewardModel,
	mongoose,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	RANK_CONTRACTS,
	RANK_REWARDS,
	type RankChests,
	type RankRewards,
} from "./rank-contracts-data";
import { LEGACY_REWARD_IDS } from "./rewards";

export type Id = mongoose.Types.ObjectId;

/** Level-up chests (Miscellaneous "Chest") by rarity, as levelup.ts grants them. */
export const CHEST_LEGACY_IDS: Readonly<Record<keyof RankChests, number>> = {
	epic: 2517,
	legendary: 2518,
	rare: 2516,
};

/** The name tags the first raised ladder paid per rank (20 Dec). */
export type RankNameTag = "grand" | "year10" | "year100";

/** The rank of each first-ladder name tag (a contract of that rank keeps it). */
export const FIRST_LADDER_NAME_TAGS: Readonly<
	Partial<Record<ClassTier, RankNameTag>>
> = { grand: "grand", year10: "year10", year100: "year100" };

interface NameTagDef {
	/** In-game colour of the name (hex, no #). */
	colour: string;
	description: string;
	name: string;
	quality: string;
}

/**
 * The first ladder's rank name tags. Untradable, unmarketable, not giftable
 * and not in the shop (price 0). Since the per-contract trophies each is the
 * name tag of one contract of its rank (./rank-contracts-data.ts).
 */
export const RANK_NAME_TAGS: Readonly<Record<RankNameTag, NameTagDef>> = {
	grand: {
		colour: "E7B53B",
		description: "Paid for a finished Grand Contract.",
		name: "Name Tag: Grand Questor",
		quality: "Mythic",
	},
	year10: {
		colour: "F2695C",
		description: "Paid for a finished 10 Year Contract.",
		name: "Name Tag: Decade Hunter",
		quality: "Exotic",
	},
	year100: {
		colour: "0BB2D4",
		description: "Paid for a finished 100 Year Contract.",
		name: "Name Tag: Centurion",
		quality: "Lost",
	},
};

export const NAME_TAG_TYPE = "Limited Name Tag";
export const NAME_TAG_PREFIX = "Name Tag: ";
export const TAG_IMAGE = "images/items/name_tag.png";

/**
 * Finds or creates the rank name tags. Runs inside a job (the scheduler's
 * lock), so two runs never create the same tag twice.
 */
export async function ensureRankNameTags(): Promise<Map<RankNameTag, Id>> {
	const tags = new Map<RankNameTag, Id>();
	for (const [key, def] of Object.entries(RANK_NAME_TAGS) as [
		RankNameTag,
		NameTagDef,
	][]) {
		// biome-ignore lint/performance/noAwaitInLoops: three tags, found or created once
		const found = await StoreItemModel.findOne(
			{ name: def.name, type: NAME_TAG_TYPE },
			{ _id: 1 }
		).lean();
		if (found) {
			tags.set(key, found._id as Id);
			continue;
		}
		const created = await StoreItemModel.create({
			description: def.description,
			function: def.colour,
			image: TAG_IMAGE,
			isGiftable: false,
			isMarketable: false,
			isTradable: false,
			loadoutSlot: 3,
			maxLevel: 100,
			minLevel: 1,
			name: def.name,
			price: 0,
			quality: def.quality,
			type: NAME_TAG_TYPE,
		});
		tags.set(key, created._id as Id);
	}
	return tags;
}

/** Legacy ids of every item a rank reward row can pay. */
export const RANK_REWARD_LEGACY_IDS: readonly number[] = [
	...Object.values(LEGACY_REWARD_IDS),
	...Object.values(CHEST_LEGACY_IDS),
];

export interface RankRewardRow {
	itemId: Id | undefined;
	/** What the row pays, for reports ("item 2518", "name tag grand"). */
	label: string;
	quantity: number;
}

/** A rank's pay as reward rows take it, with a first-ladder name tag or not. */
export type RankPay = Pick<RankRewards, "credits" | "gems" | "xp"> &
	Partial<Pick<RankRewards, "chests">> & { nameTag?: RankNameTag };

/** Reward rows of a rank's rewards; `itemId` undefined: this database lacks it. */
export function rankRewardRows(
	rewards: RankPay,
	items: ReadonlyMap<number, Id>,
	tags: ReadonlyMap<RankNameTag, Id>
): RankRewardRow[] {
	const byLegacy: [number, number][] = [
		[LEGACY_REWARD_IDS.credits, rewards.credits],
		[LEGACY_REWARD_IDS.xp, rewards.xp],
		[LEGACY_REWARD_IDS.gems, rewards.gems],
		...(Object.entries(rewards.chests ?? {}) as [keyof RankChests, number][])
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([rarity, n]): [number, number] => [CHEST_LEGACY_IDS[rarity], n]),
	];
	const rows: RankRewardRow[] = byLegacy
		.filter(([, quantity]) => quantity > 0)
		.map(([legacyId, quantity]) => ({
			itemId: items.get(legacyId),
			label: `item ${legacyId}`,
			quantity,
		}));
	if (rewards.nameTag) {
		rows.push({
			itemId: tags.get(rewards.nameTag),
			label: `name tag ${rewards.nameTag}`,
			quantity: 1,
		});
	}
	return rows;
}

/** Store item ids by legacy id, of every item a rank reward can pay. */
export async function rankRewardItems(): Promise<Map<number, Id>> {
	const items = await StoreItemModel.find(
		{ legacyId: { $in: [...RANK_REWARD_LEGACY_IDS] } },
		{ legacyId: 1 }
	).lean();
	return new Map(items.map((i) => [Number(i.legacyId), i._id as Id]));
}

/** What the first raised ladder paid a rank (20 Dec), before the trophies. */
export const firstLadderPay = (tier: ClassTier): RankPay => ({
	...RANK_REWARDS[tier],
	...(FIRST_LADDER_NAME_TAGS[tier]
		? { nameTag: FIRST_LADDER_NAME_TAGS[tier] }
		: {}),
});

/** What the first ladder paid (credits in dollars), before #749. */
export const OLD_RANK_REWARDS: Readonly<
	Record<ClassTier, { credits: number; gems: number; xp: number }>
> = {
	grand: { credits: 250, gems: 25, xp: 50_000 },
	s: { credits: 25, gems: 0, xp: 5000 },
	ss: { credits: 50, gems: 0, xp: 10_000 },
	sss: { credits: 100, gems: 0, xp: 20_000 },
	year10: { credits: 500, gems: 50, xp: 100_000 },
	year100: { credits: 1000, gems: 100, xp: 250_000 },
};

/** `data_migrations` marker of the reward upgrade. */
export const RANK_REWARDS_MIGRATION_ID = "rank-contract-rewards-749";

export interface RankRewardsReport {
	/** Contracts whose rewards staff changed: left as they are. */
	edited: string[];
	/** What this database lacks to pay the new rewards (nothing changed then). */
	lacking: string[];
	/** Seed contracts this database does not have. */
	missing: string[];
	/** Finished runs paid at the old rates before the upgrade. */
	paidOld: number;
	upgraded: string[];
}

export const sameRows = (
	a: { itemId: unknown; quantity: number }[],
	b: { itemId: unknown; quantity: number }[]
) => {
	const key = (rows: typeof a) =>
		rows
			.map((r) => `${String(r.itemId)}:${r.quantity}`)
			.sort()
			.join(",");
	return key(a) === key(b);
};

/** The ladder contract of a seed (by name and class rank), if it exists. */
export async function seedContractId(
	name: string,
	tier: ClassTier
): Promise<Id | null> {
	const named = await ContractModel.find({ name }, { _id: 1 }).lean();
	if (named.length === 0) {
		return null;
	}
	const meta = await GameContractMetaModel.findOne(
		{
			category: "class",
			contractId: { $in: named.map((c) => c._id) },
			tier,
		},
		{ contractId: 1 }
	).lean();
	return (meta?.contractId as Id | undefined) ?? null;
}

/**
 * Moves every ladder contract that still pays exactly the first ladder's
 * rewards to `RANK_REWARDS`, one transaction per contract; a contract staff
 * changed is left alone and reported. Runs once: a marker in
 * `data_migrations` after a full run. A run that lacks an item (a chest)
 * changes nothing and leaves no marker, so the next run tries again.
 * Undo: the old rows are `OLD_RANK_REWARDS`. Null: the marker says it is done.
 */
export async function upgradeRankRewardsOnce(): Promise<RankRewardsReport | null> {
	const markers = mongoose.connection.collection<{
		_id: string;
		at: Date;
		changed: number;
	}>("data_migrations");
	if (await markers.findOne({ _id: RANK_REWARDS_MIGRATION_ID })) {
		return null;
	}
	const items = await rankRewardItems();
	const tags = await ensureRankNameTags();
	const report: RankRewardsReport = {
		edited: [],
		lacking: [],
		missing: [],
		paidOld: 0,
		upgraded: [],
	};
	const lacking = new Set(
		(Object.keys(RANK_REWARDS) as ClassTier[])
			.flatMap((t) => rankRewardRows(firstLadderPay(t), items, tags))
			.filter((r) => !r.itemId)
			.map((r) => r.label)
	);
	if (lacking.size > 0) {
		report.lacking = [...lacking];
		return report;
	}
	for (const seed of RANK_CONTRACTS) {
		// biome-ignore lint/performance/noAwaitInLoops: 12 contracts, one transaction each
		const contractId = await seedContractId(seed.name, seed.tier);
		if (!contractId) {
			report.missing.push(seed.name);
			continue;
		}
		const old = rankRewardRows(OLD_RANK_REWARDS[seed.tier], items, tags);
		const next = rankRewardRows(firstLadderPay(seed.tier), items, tags);
		const upgraded = await withTransaction(async (session) => {
			const rows = await GameContractRewardModel.find(
				{ contractId },
				{ itemId: 1, quantity: 1 },
				{ session }
			).lean();
			if (sameRows(rows, next)) {
				return true;
			}
			if (!sameRows(rows, old)) {
				return false;
			}
			await GameContractRewardModel.deleteMany({ contractId }, { session });
			await GameContractRewardModel.insertMany(
				next.map((r) => ({
					contractId,
					itemId: r.itemId,
					quantity: r.quantity,
				})),
				{ session }
			);
			return true;
		});
		(upgraded ? report.upgraded : report.edited).push(seed.name);
		report.paidOld += await ContractRunModel.countDocuments({
			contractId,
			status: "rewarded",
		});
	}
	await markers.updateOne(
		{ _id: RANK_REWARDS_MIGRATION_ID },
		{ $setOnInsert: { at: new Date(), changed: report.upgraded.length } },
		{ upsert: true }
	);
	return report;
}
