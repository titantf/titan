// What is new for everybody, per section (#1559): the last 30 days, read once
// a minute for the whole server. Each player's counter is a filter over it, so
// a page load costs no list query.
import { NEWS_LIMITS } from "@hype/contracts/whats-new";
import {
	ChallengeCategoryModel,
	ChallengeSetModel,
	ContractModel,
	type mongoose,
	PlayerContractModel,
	STAFF_CONTRACT_FILTER,
	StoreItemModel,
	SupplyOfferModel,
} from "@hype/db";

import { shopCatalogFilter } from "../commerce/items";
import { stateFilter } from "../commerce/supply/offer-list";
import { liveOfferGroups } from "../game/challenges-contracts/contract-offers";
import { cached } from "../stats/cache";

type Id = mongoose.Types.ObjectId;

const DAY_MS = 86_400_000;
const LIST_TTL_MS = 60_000;

export interface NewItem {
	/** When it became new. */
	at: Date;
	/** The account that made it: it is not news to them. */
	by?: string;
	id: string;
}

export interface NewList {
	/** When the list was read: what came later is not on it. */
	asOf: Date;
	/** Something waits to be claimed. */
	claim?: boolean;
	items: NewItem[];
}

/** How far back anything can be new. */
export const oldestNews = (now: Date) =>
	new Date(now.getTime() - NEWS_LIMITS.days * DAY_MS);

/** A list that is the same for everybody, read once a minute. */
export const list =
	(name: string, read: (now: Date) => Promise<NewItem[]>) => () =>
		cached<NewList>(`whats-new:${name}`, LIST_TTL_MS, async () => {
			const asOf = new Date();
			return { asOf, items: await read(asOf) };
		});

async function playerContracts(now: Date): Promise<NewItem[]> {
	const rows = await PlayerContractModel.find(
		{
			endsAt: { $gt: now },
			publishedAt: { $gt: oldestNews(now) },
			status: "live",
		},
		{ authorId: 1, contractId: 1, publishedAt: 1 }
	).lean<{ authorId: Id; contractId: Id; publishedAt: Date }[]>();
	return rows.map((row) => ({
		at: row.publishedAt,
		by: String(row.authorId),
		id: String(row.contractId),
	}));
}

/**
 * Staff contracts on the board that were never on it before. The board deals
 * out old contracts again every day (contract-rotation.ts): those are not new.
 */
async function staffContracts(now: Date): Promise<NewItem[]> {
	const oldest = oldestNews(now);
	const offers = await liveOfferGroups(now);
	const rows = await ContractModel.find(
		{
			...STAFF_CONTRACT_FILTER,
			$or: [
				{ firstOfferedAt: { $gt: oldest } },
				// Event and season contracts take no turns: new when written.
				{
					createdAt: { $gt: oldest },
					firstOfferedAt: null,
					lastOfferedAt: null,
				},
			],
			_id: { $in: [...offers.values()].map((offer) => offer.contractId) },
			enabled: true,
			origin: { $ne: "guild" },
		},
		{ createdAt: 1, firstOfferedAt: 1 }
	).lean<{ _id: Id; createdAt: Date; firstOfferedAt?: Date | null }[]>();
	return rows.map((row) => ({
		at: row.firstOfferedAt ?? row.createdAt,
		id: String(row._id),
	}));
}

export const newOnContractMarket = list("contract-market", async (now) =>
	(await Promise.all([playerContracts(now), staffContracts(now)])).flat()
);

/** Campaigns and packs that opened, as the Campaigns page lists them. */
export const newCampaigns = list("campaign", async (now) => {
	const categories = await ChallengeCategoryModel.find(
		{ enabled: true },
		{ _id: 1 }
	).lean();
	const rows = await ChallengeSetModel.find(
		{
			$or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
			categoryId: { $in: categories.map((category) => category._id) },
			// A pack behind a code, or of an event, is not for everybody.
			code: { $in: ["", null] },
			enabled: true,
			eventId: null,
			unlockAt: { $gt: oldestNews(now), $lte: now },
		},
		{ unlockAt: 1 }
	).lean<{ _id: Id; unlockAt: Date }[]>();
	return rows.map((row) => ({ at: row.unlockAt, id: String(row._id) }));
});

/** Items that joined the shop's catalogue. */
export const newInShop = list("shop", async (now) => {
	const rows = await StoreItemModel.find(
		{ ...shopCatalogFilter, createdAt: { $gt: oldestNews(now), $lte: now } },
		{ createdAt: 1 }
	).lean<{ _id: Id; createdAt: Date }[]>();
	return rows.map((row) => ({ at: row.createdAt, id: String(row._id) }));
});

/**
 * Offers on sale now that opened, or got more stock from staff. The daily
 * deals are on the shop's page and new every day: they are not counted.
 */
export const newInSupplyStore = list("supply", async (now) => {
	const recent = { $gt: oldestNews(now), $lte: now };
	const rows = await SupplyOfferModel.find(
		{
			...stateFilter("live", now),
			$or: [{ startsAt: recent }, { restockedAt: recent }],
			rotation: { $ne: "deal" },
		},
		{ restockedAt: 1, startsAt: 1 }
	).lean<{ _id: Id; restockedAt?: Date | null; startsAt: Date }[]>();
	return rows.map(({ _id, restockedAt, startsAt }) => ({
		at: restockedAt && restockedAt > startsAt ? restockedAt : startsAt,
		id: String(_id),
	}));
});
