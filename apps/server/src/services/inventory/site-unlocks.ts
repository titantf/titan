// Looks bought before site items were inventory items (#933), and looks still
// bought through the Loadout: the unlock row becomes a copy in the player's
// inventory at the price they paid. Each row is claimed (`itemisedAt`) in the
// transaction that creates its copy, so it gives one copy however often or
// from how many places this runs. Rows whose store item is not in the
// catalogue yet wait, and still count as owned meanwhile.
//
// A season item (#1506) goes the same way: ../flair/season.ts writes the row
// when the player earns it, and the copy comes with a notification.
import { plainText } from "@hype/contracts/colour-codes";
import { type FlairItem, findFlairItem } from "@hype/contracts/flair-catalog";
import {
	FlairUnlockModel,
	type mongoose,
	ProfileModel,
	WardrobeUnlockModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { notify } from "../core/notifications";
import { type ClientSession, grantItems, type Owner } from "./items";
import { siteStoreItems } from "./site-items";

type ObjectId = mongoose.Types.ObjectId;

/** Rows of each kind turned into items per run. */
const BATCH = 500;

/** Bought long ago, so it is no news for the drops feed. */
const CAUSE = { feed: false, origin: "shop" } as const;

const SEASON_CAUSE = { activity: "season", origin: "reward" } as const;

interface UnlockRow {
	_id: ObjectId;
	itemId: string;
	priceCents?: number | null;
}

type Claim = (session: ClientSession) => Promise<{ modifiedCount: number }>;

const claimFlair =
	({ _id }: UnlockRow): Claim =>
	(session) =>
		FlairUnlockModel.updateOne(
			{ _id, itemisedAt: null },
			{ $set: { itemisedAt: new Date() } },
			{ session }
		);

/** A season item into the inventory, and the news of it. */
async function giveSeasonItem(
	owner: Owner,
	storeItemId: ObjectId,
	{ name, season }: FlairItem,
	session: ClientSession
): Promise<void> {
	await grantItems(owner, storeItemId, 1, session, { cause: SEASON_CAUSE });
	const title = plainText(name);
	await notify(
		{
			category: "activity",
			href: "/loadout?tab=site#look",
			message: `You turned in ${season?.contracts} ${season?.contractsName} and earned ${title}. It is in your inventory: put it on in your Loadout.`,
			recipientId: owner.userId,
			title: `${title} is yours`,
			type: "flair.season-reward",
		},
		session
	);
}

/** One unlock into one copy; false when another run was first. */
const itemise = (
	owner: Owner,
	storeItemId: ObjectId,
	row: UnlockRow,
	claim: Claim,
	session?: ClientSession
): Promise<boolean> =>
	withTransaction(
		async (tx) => {
			if ((await claim(tx)).modifiedCount === 0) {
				return false;
			}
			const item = findFlairItem(row.itemId);
			if (item?.season) {
				await giveSeasonItem(owner, storeItemId, item, tx);
				return true;
			}
			await grantItems(owner, storeItemId, 1, tx, {
				cause: CAUSE,
				paidPrice: row.priceCents ?? 0,
			});
			return true;
		},
		{ session }
	);

/**
 * The season item a player earned just now, into their inventory in the
 * caller's transaction. False when the catalogue does not have the item yet:
 * the job turns the row into a copy later.
 */
export async function itemiseEarnedFlair(
	owner: Owner,
	itemId: string,
	session?: ClientSession
): Promise<boolean> {
	const items = await siteStoreItems("flair", [itemId], session);
	const storeItemId = items.get(itemId);
	const row = await FlairUnlockModel.findOne(
		{ itemId, itemisedAt: null, steamId: owner.steamId },
		null,
		{ session }
	).lean<UnlockRow>();
	if (!(storeItemId && row)) {
		return false;
	}
	return await itemise(owner, storeItemId, row, claimFlair(row), session);
}

/** Bought and season Flair into inventory items: one player's, or everyone's. */
export async function itemiseFlairUnlocks(steamId?: string): Promise<number> {
	const items = await siteStoreItems("flair");
	const rows = await FlairUnlockModel.find({
		itemId: { $in: [...items.keys()] },
		itemisedAt: null,
		...(steamId ? { steamId } : {}),
	})
		.sort({ _id: 1 })
		.limit(BATCH)
		.lean<(UnlockRow & { steamId: string })[]>();
	const profiles = await ProfileModel.find(
		{ steamId: { $in: rows.map((row) => row.steamId) } },
		{ steamId: 1, userId: 1 }
	).lean<{ steamId: string; userId?: ObjectId }[]>();
	const users = new Map(profiles.map((p) => [p.steamId, p.userId]));
	let done = 0;
	for (const row of rows) {
		const userId = users.get(row.steamId);
		const storeItemId = items.get(row.itemId);
		if (!(userId && storeItemId)) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one short transaction per row, so one failure undoes one row
		const made = await itemise(
			{ steamId: row.steamId, userId },
			storeItemId,
			row,
			claimFlair(row)
		);
		done += made ? 1 : 0;
	}
	return done;
}

/** Unlocked Wardrobe cosmetics into inventory items, the same way. */
export async function itemiseWardrobeUnlocks(
	forUser?: string | ObjectId
): Promise<number> {
	const items = await siteStoreItems("wardrobe");
	const rows = await WardrobeUnlockModel.find({
		itemId: { $in: [...items.keys()] },
		itemisedAt: null,
		...(forUser ? { userId: forUser } : {}),
	})
		.sort({ _id: 1 })
		.limit(BATCH)
		.lean<(UnlockRow & { userId: ObjectId })[]>();
	const profiles = await ProfileModel.find(
		{ userId: { $in: rows.map((row) => row.userId) } },
		{ steamId: 1, userId: 1 }
	).lean<{ steamId?: string; userId: ObjectId }[]>();
	const steamIds = new Map(profiles.map((p) => [String(p.userId), p.steamId]));
	let done = 0;
	for (const row of rows) {
		const steamId = steamIds.get(String(row.userId));
		const storeItemId = items.get(row.itemId);
		if (!(steamId && storeItemId)) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one short transaction per row, so one failure undoes one row
		const made = await itemise(
			{ steamId, userId: row.userId },
			storeItemId,
			row,
			(session) =>
				WardrobeUnlockModel.updateOne(
					{ _id: row._id, itemisedAt: null },
					{ $set: { itemisedAt: new Date() } },
					{ session }
				)
		);
		done += made ? 1 : 0;
	}
	return done;
}
