// TF2 listings and Titan+ over HTTP (#1368): the listing limit with and
// without it (GET /listings/usage), the auto-bump switch
// (PUT /listings/:id/auto-bump), two bumps sent at once, and a run of the job
// that moves a listing to the top of the board.
import { beforeEach, describe, expect, test } from "bun:test";

import type {
	Listing,
	ListingPage,
	ListingUsage,
} from "@hype/contracts/tf2-trading/listing";
import { listingUsageSchema } from "@hype/contracts/tf2-trading/listing";

import {
	board,
	call,
	db,
	expectError,
	expectShape,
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

const { runAutoBumps } = await import(
	"../../services/market/outpost-auto-bump"
);

registerOutpostSuite();

beforeEach(async () => {
	await db.Tf2TradePostModel.deleteMany({});
});

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const plusFor = (user: SessionUser, days: number) =>
	db.ProfileModel.updateOne(
		{ userId: user.id },
		{ $set: { plusUntil: new Date(Date.now() + days * DAY) } }
	);

async function makeMember(): Promise<SessionUser> {
	const member = await makeUser();
	await plusFor(member, 30);
	return member;
}

const autoBump = (user: SessionUser | null, listing: Listing, on: boolean) =>
	call("PUT", `${postPath(listing)}/auto-bump`, user, { body: { on } });
const usageOf = async (user: SessionUser) =>
	ok<ListingUsage>(await call("GET", "/listings/usage", user));
const read = async (listing: Listing, user: SessionUser | null) =>
	ok<Listing>(await call("GET", postPath(listing), user));

/** Copies of the listing, until its owner has `total` live ones. */
async function fillUp(listing: Listing, total: number): Promise<void> {
	const stored = await db.Tf2ListingModel.findById(listing.id).lean();
	const { _id, ...fields } = stored as NonNullable<typeof stored>;
	await db.Tf2ListingModel.insertMany(
		Array.from({ length: total - 1 }, () => ({
			...fields,
			haves: fields.haves.map((have) => ({ ...have, assetId: nextAssetId() })),
		}))
	);
}

function postAnother(owner: SessionUser): Promise<Response> {
	const assetId = nextAssetId();
	board.setBackpack(owner.steamId, [scattergun(assetId)]);
	return call("POST", "/listings", owner, {
		body: listingInput(owner, [assetId]),
	});
}

describe("the listing limit", () => {
	test("30 for everyone, 60 with Titan+, and the form can show it", async () => {
		const owner = await makeUser();
		await fillUp(await postListing(owner), 30);
		expect(expectShape(listingUsageSchema, await usageOf(owner))).toEqual({
			maxOpen: 30,
			open: 30,
			plus: false,
		});
		await expectError(await postAnother(owner), 409, "LIMIT_REACHED");
		await plusFor(owner, 30);
		await ok(await postAnother(owner), 201);
		expect(await usageOf(owner)).toEqual({ maxOpen: 60, open: 31, plus: true });
	});

	test("the usage is the caller's own: 401 signed out", async () => {
		await expectError(
			await call("GET", "/listings/usage", null),
			401,
			"UNAUTHORIZED"
		);
	});
});

describe("PUT /listings/:id/auto-bump", () => {
	test("401 signed out, 403 for a stranger, 403 PLUS_REQUIRED without Titan+", async () => {
		const owner = await makeUser();
		const listing = await postListing(owner);
		await expectError(await autoBump(null, listing, true), 401, "UNAUTHORIZED");
		await expectError(
			await autoBump(await makeMember(), listing, true),
			403,
			"FORBIDDEN"
		);
		await expectError(
			await autoBump(owner, listing, true),
			403,
			"PLUS_REQUIRED"
		);
	});

	test("on, paused when Titan+ ends, off without it; nobody else sees it", async () => {
		const owner = await makeMember();
		const listing = await postListing(owner);
		expect(listing.autoBump).toBeUndefined();
		const on = await ok<Listing>(await autoBump(owner, listing, true));
		expect(on.autoBump).toBe("on");
		expect((await read(listing, null)).autoBump).toBeUndefined();
		await plusFor(owner, -1);
		expect((await read(listing, owner)).autoBump).toBe("paused");
		const off = await ok<Listing>(await autoBump(owner, listing, false));
		expect(off.autoBump).toBeUndefined();
	});

	test("stopped while an item is missing on Steam, on once it is back (#5183)", async () => {
		const owner = await makeMember();
		const listing = await postListing(owner);
		await ok(await autoBump(owner, listing, true));
		const missing = (itemsMissingAt: Date | null) =>
			db.Tf2ListingModel.updateOne(
				{ _id: listing.id },
				{ $set: { itemsMissingAt } }
			);
		await missing(new Date());
		expect((await read(listing, owner)).autoBump).toBe("stopped");
		expect((await read(listing, null)).autoBump).toBeUndefined();
		await missing(null);
		expect((await read(listing, owner)).autoBump).toBe("on");
	});

	test("409 on a closed listing", async () => {
		const owner = await makeMember();
		const listing = await postListing(owner);
		await ok(
			await call("POST", `${postPath(listing)}/close`, owner, { body: {} })
		);
		await expectError(await autoBump(owner, listing, true), 409, "POST_CLOSED");
	});
});

test("two bumps sent at once: one goes through", async () => {
	const owner = await makeUser();
	const listing = await postListing(owner);
	board.advance(31 * MINUTE);
	const answers = await Promise.all([
		call("POST", `${postPath(listing)}/bump`, owner),
		call("POST", `${postPath(listing)}/bump`, owner),
	]);
	expect(answers.map(({ status }) => status).sort()).toEqual([200, 429]);
});

test("a run puts the auto-bumped listing on top of the board", async () => {
	const owner = await makeMember();
	const mine = await postListing(owner);
	await ok(await autoBump(owner, mine, true));
	board.advance(5 * MINUTE);
	const newer = await postListing(await makeUser());
	const ids = async () =>
		(await ok<ListingPage>(await call("GET", "/listings"))).items.map(
			({ id }) => id
		);
	expect(await ids()).toEqual([newer.id, mine.id]);
	const due = new Date(Date.parse(mine.bumpedAt) + 30 * MINUTE);
	expect((await runAutoBumps(due)).tf2).toBe(1);
	expect(await ids()).toEqual([mine.id, newer.id]);
	expect((await runAutoBumps(due)).tf2).toBe(0);
});
