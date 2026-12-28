// The sweep that closes Outpost listings whose items left the backpack
// (services/tf2/trading/listings/listing-sweep.ts), on listings posted over
// HTTP and with a made-up Steam. Closing a listing by mistake is the thing to
// avoid: every read that proves nothing must leave it open.
import { beforeEach, describe, expect, test } from "bun:test";

import type { Listing } from "@hype/contracts/tf2-trading/listing";

import type { PlayerItemsRead } from "../../services/tf2/steam/reader";
import {
	board,
	call,
	db,
	listingInput,
	makeUser,
	nextAssetId,
	ok,
	postListing,
	postPath,
	registerOutpostSuite,
	type SessionUser,
	scattergun,
} from "./testing/kit";

const { sweepGoneListings } = await import(
	"../../services/tf2/trading/listings/listing-sweep"
);
const { backpackPrivate, steamRateLimited, steamUnavailable } = await import(
	"../../services/tf2/steam/errors"
);

registerOutpostSuite();

beforeEach(async () => {
	await db.Tf2TradePostModel.deleteMany({});
});

const MINUTE = 60_000;
const start = Date.now() + 60 * MINUTE;
const at = (minutes: number) => new Date(start + minutes * MINUTE);

/** A good read of a backpack holding these assets. */
const holding = (
	assetIds: readonly string[],
	now: Date,
	extra: Partial<PlayerItemsRead> = {}
): PlayerItemsRead => ({
	fetchedAt: now,
	items: assetIds.map((id) => ({
		id: Number(id),
	})) as unknown as PlayerItemsRead["items"],
	private: false,
	stale: false,
	totalItems: assetIds.length,
	...extra,
});

/** One run in which Steam answers every trader the same way. */
const sweep = (now: Date, answer: (now: Date) => PlayerItemsRead) =>
	sweepGoneListings({ now, read: async () => answer(now) });

const read = async (listing: Listing): Promise<Listing> =>
	ok<Listing>(await call("GET", postPath(listing), null));

const assetsOf = (listing: Listing) =>
	listing.haves.map((have) => have.assetId);

/** A listing of two Scatterguns. */
async function postPair(owner: SessionUser): Promise<Listing> {
	const assetIds = [nextAssetId(), nextAssetId()];
	board.setBackpack(
		owner.steamId,
		assetIds.map((id) => scattergun(id))
	);
	const res = await call("POST", "/listings", owner, {
		body: listingInput(owner, assetIds),
	});
	return ok<Listing>(res, 201);
}

describe("closing a listing whose items are gone", () => {
	test("the first look closes nothing, a second one that agrees does", async () => {
		const listing = await postListing(await makeUser());
		const first = await sweep(at(0), (now) => holding(["1"], now));
		expect(first).toMatchObject({ checked: 1, closed: 0 });
		expect((await read(listing)).status).toBe("open");
		const second = await sweep(at(40), (now) => holding(["1"], now));
		expect(second).toMatchObject({ checked: 1, closed: 1 });
		expect(await read(listing)).toMatchObject({
			closedAt: at(40).toISOString(),
			closedReason: "items_gone",
			status: "closed",
		});
	});

	test("an item that is back between two looks starts the count again", async () => {
		const listing = await postListing(await makeUser());
		await sweep(at(0), (now) => holding([], now));
		await sweep(at(40), (now) => holding(assetsOf(listing), now));
		await sweep(at(80), (now) => holding([], now));
		expect((await read(listing)).status).toBe("open");
		await sweep(at(120), (now) => holding([], now));
		expect((await read(listing)).status).toBe("closed");
	});

	test("one item left keeps it open", async () => {
		const listing = await postPair(await makeUser());
		const left = assetsOf(listing).slice(0, 1);
		await sweep(at(0), (now) => holding(left, now));
		await sweep(at(40), (now) => holding(left, now));
		expect((await read(listing)).status).toBe("open");
	});

	test("a missing item is noted until all are back (#3965)", async () => {
		const listing = await postPair(await makeUser());
		const missingAt = async () =>
			(await db.Tf2ListingModel.findById(listing.id).lean())?.itemsMissingAt;
		const all = assetsOf(listing);
		await sweep(at(0), (now) => holding(all, now));
		expect(await missingAt()).toBeUndefined();
		await sweep(at(40), (now) => holding(all.slice(0, 1), now));
		expect(await missingAt()).toEqual(at(40));
		await sweep(at(80), (now) => holding(all, now));
		expect(await missingAt()).toBeUndefined();
	});

	test("a listing changed since the first look needs two new ones", async () => {
		const listing = await postListing(await makeUser());
		await sweep(at(0), (now) => holding([], now));
		await db.Tf2TradePostModel.updateOne(
			{ _id: listing.id },
			{ $set: { updatedAt: at(5) } },
			{ timestamps: false }
		);
		await sweep(at(40), (now) => holding([], now));
		expect((await read(listing)).status).toBe("open");
		await sweep(at(80), (now) => holding([], now));
		expect((await read(listing)).status).toBe("closed");
	});
});

describe("reads that prove nothing", () => {
	const UNPROVEN: [string, (now: Date) => PlayerItemsRead][] = [
		["private", (now) => holding([], now, { private: true })],
		["stale", (now) => holding([], now, { stale: true })],
		["missing items", (now) => holding(["1"], now, { totalItems: 2 })],
		[
			"older than the listing",
			(now) => holding([], now, { fetchedAt: new Date(0) }),
		],
		[
			"a private backpack error",
			() => {
				throw backpackPrivate();
			},
		],
		[
			"Steam not answering",
			(now) => {
				throw steamUnavailable("No answer", now);
			},
		],
		[
			"Steam's limit",
			(now) => {
				throw steamRateLimited(now);
			},
		],
	];

	test.each(UNPROVEN)("%s never closes a listing", async (_, answer) => {
		const listing = await postListing(await makeUser());
		await sweep(at(0), answer);
		await sweep(at(40), answer);
		await sweep(at(80), answer);
		expect((await read(listing)).status).toBe("open");
	});

	test("Steam's limit ends the run and keeps everyone's place", async () => {
		await postListing(await makeUser());
		await postListing(await makeUser());
		let asked = 0;
		const result = await sweepGoneListings({
			now: at(0),
			read: () => {
				asked += 1;
				return Promise.reject(steamRateLimited(at(1)));
			},
		});
		expect(asked).toBe(1);
		expect(result).toMatchObject({ checked: 0, stopped: "rate_limited" });
		expect(
			await db.Tf2TradePostModel.countDocuments({
				itemsCheckedAt: { $exists: true },
			})
		).toBe(0);
	});
});

describe("who is looked at", () => {
	test("one read per trader for all their listings, then not again for 30 minutes", async () => {
		const owner = await makeUser();
		await postListing(owner);
		await postListing(owner);
		const other = await makeUser();
		await postListing(other);
		const asked: string[] = [];
		const run = (now: Date, owners?: number) =>
			sweepGoneListings({
				now,
				owners,
				read: (steamId) => {
					asked.push(steamId);
					return Promise.resolve(holding([], now));
				},
			});
		await run(at(0));
		expect(asked.toSorted()).toEqual([owner.steamId, other.steamId].toSorted());
		await run(at(10));
		expect(asked).toHaveLength(2);
		await run(at(35), 1);
		expect(asked).toHaveLength(3);
	});
});
