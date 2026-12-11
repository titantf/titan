// Posting and editing classifieds over HTTP: POST /api/tf2/trading/classifieds
// (a buy order by item spec, a sell order from the caller's own backpack,
// answered with the counter orders it already meets) and PATCH
// /classifieds/:id (note, price and trade link of the caller's live order).
// Prices are keys and metal only. The routes every post shares (close, bump,
// comments...) are in the post route suites.
import { describe, expect, test } from "bun:test";
import type {
	Classified,
	ClassifiedCreated,
} from "@hype/contracts/tf2-trading/classified";
import {
	classifiedCreatedSchema,
	classifiedSchema,
	MAX_LIVE_CLASSIFIEDS,
} from "@hype/contracts/tf2-trading/classified";
import { MAX_NOTE_LENGTH } from "@hype/contracts/tf2-trading/posts";
import { MAX_PRICE_KEYS } from "@hype/contracts/tf2-trading/price";
import type { SessionUser } from "./testing/kit";
import {
	board,
	call,
	DEFINDEX,
	db,
	EFFECT,
	exhaustLimit,
	expectError,
	expectShape,
	makeUser,
	makeUserWithoutSteam,
	nextAssetId,
	offerLink,
	ok,
	ownedItem,
	postBuyOrder,
	postSellOrder,
	registerOutpostSuite,
	scattergun,
	unusualCaptain,
} from "./testing/kit";

registerOutpostSuite();

const create = (user: SessionUser | null, body: unknown) =>
	call("POST", "/classifieds", user, { body });

const buyBody = (extra: Record<string, unknown> = {}) => ({
	intent: "buy",
	price: { keys: 10, scrap: 0 },
	spec: { defindex: DEFINDEX.teamCaptain },
	...extra,
});

/** A sell order body for a fresh unusual Captain put into the owner's backpack. */
function sellBody(owner: SessionUser, extra: Record<string, unknown> = {}) {
	const item = unusualCaptain(nextAssetId());
	board.setBackpack(owner.steamId, [item]);
	return {
		assetId: item.assetId,
		intent: "sell",
		price: { keys: 10, scrap: 0 },
		...extra,
	};
}

const faceOf = (user: SessionUser) => ({
	id: user.id,
	image: null,
	name: user.name,
	steamId: user.steamId,
});

describe("POST /classifieds", () => {
	test("401 signed out", async () => {
		await expectError(await create(null, buyBody()), 401, "UNAUTHORIZED");
	});

	test("403 without a linked Steam account", async () => {
		const noSteam = await makeUserWithoutSteam();
		await expectError(
			await create(noSteam, buyBody()),
			403,
			"STEAM_ACCOUNT_REQUIRED"
		);
	});

	test("201: a buy order by spec, exact shape, with no match yet", async () => {
		const owner = await makeUser();
		const spec = {
			defindex: DEFINDEX.teamCaptain,
			effect: EFFECT.burningFlames,
			quality: "unusual" as const,
		};
		const res = await create(
			owner,
			buyBody({
				note: "Paying < 1 key over & quick",
				price: { keys: 40, scrap: 12 },
				spec,
				tradeOfferUrl: offerLink(owner.steamId),
			})
		);
		const created = expectShape(
			classifiedCreatedSchema,
			await ok<ClassifiedCreated>(res, 201)
		);
		expect(created).toEqual({
			matches: [],
			order: {
				assetId: null,
				bumpedAt: created.order.createdAt,
				closedAt: null,
				commentCount: 0,
				createdAt: expect.any(String),
				hidden: false,
				hiddenReason: null,
				id: expect.any(String),
				intent: "buy",
				item: {
					classes: expect.any(Array),
					iconUrl: expect.any(String),
					name: "Burning Flames Team Captain",
					spec,
				},
				// Plain text, answered as written (screens print it as text).
				note: "Paying < 1 key over & quick",
				owner: faceOf(owner),
				price: { keys: 40, scrap: 12 },
				status: "open",
				tradeOfferUrl: offerLink(owner.steamId),
			},
		});
	});

	test("201: a sell order from the caller's backpack, answered with the bids it meets", async () => {
		const seller = await makeUser();
		const bidder = await makeUser();
		const lowBidder = await makeUser();
		const spec = { defindex: DEFINDEX.billsHat };
		const bid = await postBuyOrder(bidder, 12, { spec });
		await postBuyOrder(lowBidder, 10, { spec });
		const item = ownedItem(nextAssetId(), spec);
		board.setBackpack(seller.steamId, [item]);
		const res = await create(seller, {
			assetId: item.assetId,
			intent: "sell",
			price: { keys: 11, scrap: 0 },
		});
		const created = expectShape(
			classifiedCreatedSchema,
			await ok<ClassifiedCreated>(res, 201)
		);
		expect(created.matches).toEqual([bid]);
		expect(created.order).toEqual({
			assetId: item.assetId,
			bumpedAt: created.order.createdAt,
			closedAt: null,
			commentCount: 0,
			createdAt: expect.any(String),
			hidden: false,
			hiddenReason: null,
			id: expect.any(String),
			intent: "sell",
			item: {
				classes: item.classes,
				iconUrl: item.iconUrl,
				name: item.name,
				spec: item.spec,
			},
			note: "",
			owner: faceOf(seller),
			price: { keys: 11, scrap: 0 },
			status: "open",
			tradeOfferUrl: null,
		});
	});

	test("the owner is the session user; a client cannot name one", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		await expectError(
			await create(owner, buyBody({ ownerId: other.id })),
			400,
			"VALIDATION_ERROR"
		);
		await expectError(
			await create(owner, buyBody({ ownerSteamId: other.steamId })),
			400,
			"VALIDATION_ERROR"
		);
	});

	test("400 on the contract's limits and on anything but keys and metal", async () => {
		const owner = await makeUser();
		const sell = sellBody(owner);
		const bodies: unknown[] = [
			{},
			buyBody({ intent: "lend" }),
			buyBody({ spec: undefined }),
			buyBody({ spec: { defindex: DEFINDEX.teamCaptain, colour: "red" } }),
			buyBody({ assetId: nextAssetId() }),
			{ ...sell, assetId: undefined },
			{ ...sell, spec: { defindex: DEFINDEX.teamCaptain } },
			{ ...sell, assetId: "not-an-asset" },
			buyBody({ note: "x".repeat(MAX_NOTE_LENGTH + 1) }),
			buyBody({ price: { keys: 0, scrap: 0 } }),
			buyBody({ price: { keys: 1, scrap: 0, usd: 20 } }),
			buyBody({ price: { cents: 500 } }),
			buyBody({ price: { keys: MAX_PRICE_KEYS + 1, scrap: 0 } }),
			buyBody({ price: { keys: 1.5, scrap: 0 } }),
			buyBody({ note: "or $20 over PayPal" }),
			buyBody({ note: "will add titan credits" }),
			buyBody({ note: "Clean <b>Captain</b>" }),
			buyBody({ tradeOfferUrl: "https://example.com/trade" }),
		];
		for (const body of bodies) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await expectError(await create(owner, body), 400, "VALIDATION_ERROR");
		}
	});

	test("400 for another account's trade link and a spec the catalog refuses", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		const stolen = await expectError(
			await create(owner, buyBody({ tradeOfferUrl: offerLink(other.steamId) })),
			400,
			"VALIDATION_ERROR"
		);
		expect(stolen.details?.issues?.[0]?.path).toBe("tradeOfferUrl");
		for (const spec of [
			{ defindex: 424_242 },
			{ defindex: DEFINDEX.somethingSpecial },
			{
				defindex: DEFINDEX.teamCaptain,
				effect: EFFECT.burningFlames,
				quality: "unique",
			},
			{ defindex: DEFINDEX.teamCaptain, killstreak: 3 },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await expectError(
				await create(owner, buyBody({ spec })),
				400,
				"VALIDATION_ERROR"
			);
		}
	});

	test("409 for an item not in the caller's backpack or not tradable", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		const theirs = sellBody(other);
		await expectError(await create(owner, theirs), 409, "ITEM_UNAVAILABLE");
		const untradable = scattergun(nextAssetId(), { tradable: false });
		board.setBackpack(owner.steamId, [untradable]);
		await expectError(
			await create(owner, {
				assetId: untradable.assetId,
				intent: "sell",
				price: { keys: 1, scrap: 0 },
			}),
			409,
			"ITEM_UNAVAILABLE"
		);
	});

	test("409 for an item already on sale in another live order of the caller", async () => {
		const owner = await makeUser();
		const body = sellBody(owner);
		await ok(await create(owner, body), 201);
		await expectError(
			await create(owner, { ...body, price: { keys: 9, scrap: 0 } }),
			409,
			"ASSET_ALREADY_ON_SALE"
		);
	});

	test("409 LIMIT_REACHED at the live order cap", async () => {
		const owner = await makeUser();
		const template = await postBuyOrder(owner, 1);
		const stored = await db.Tf2ClassifiedModel.findById(template.id).lean();
		const { _id, ...fields } = stored as NonNullable<typeof stored>;
		await db.Tf2ClassifiedModel.insertMany(
			Array.from({ length: MAX_LIVE_CLASSIFIEDS - 1 }, () => fields)
		);
		await expectError(await create(owner, buyBody()), 409, "LIMIT_REACHED");
	});

	test("429 past the caller's hourly order limit", async () => {
		const owner = await makeUser();
		await exhaustLimit("classifiedCreate", owner);
		await expectError(await create(owner, buyBody()), 429, "RATE_LIMITED");
		// The limit is the caller's own: another trader still posts.
		await ok(await create(await makeUser(), buyBody()), 201);
	});
});

describe("PATCH /classifieds/:id", () => {
	const edit = (user: SessionUser | null, id: string, body: unknown) =>
		call("PATCH", `/classifieds/${id}`, user, { body });

	test("200: the caller's live order, edited without a bump, exact shape", async () => {
		const owner = await makeUser();
		const order = await postSellOrder(owner, 10);
		board.advance(60_000);
		const res = await edit(owner, order.id, {
			note: "Price lowered",
			price: { keys: 9, scrap: 3 },
			tradeOfferUrl: offerLink(owner.steamId, "Zz998877"),
		});
		const updated = expectShape(classifiedSchema, await ok<Classified>(res));
		expect(updated).toEqual({
			...order,
			note: "Price lowered",
			price: { keys: 9, scrap: 3 },
			tradeOfferUrl: offerLink(owner.steamId, "Zz998877"),
		});
	});

	test("401 signed out, 403 on someone else's, 404 for an unknown id", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		const order = await postBuyOrder(owner, 4);
		await expectError(
			await edit(null, order.id, { note: "mine now" }),
			401,
			"UNAUTHORIZED"
		);
		await expectError(
			await edit(other, order.id, { note: "mine now" }),
			403,
			"FORBIDDEN"
		);
		await expectError(
			await edit(owner, "0123456789abcdef01234567", { note: "x" }),
			404,
			"NOT_FOUND"
		);
		await expectError(
			await edit(owner, "nope", { note: "x" }),
			400,
			"VALIDATION_ERROR"
		);
	});

	test("400 on an empty edit, a field outside the contract, money or another account's link", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		const order = await postBuyOrder(owner, 4);
		for (const body of [
			{},
			{ ownerId: other.id },
			{ intent: "sell" },
			{ spec: { defindex: DEFINDEX.billsHat } },
			{ assetId: nextAssetId() },
			{ note: "x".repeat(MAX_NOTE_LENGTH + 1) },
			{ note: "or 15 usd" },
			{ note: "<script>alert(1)</script>" },
			{ price: { keys: 0, scrap: 0 } },
			{ price: { keys: 1, scrap: 0, usd: 5 } },
			{ tradeOfferUrl: offerLink(other.steamId) },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await expectError(
				await edit(owner, order.id, body),
				400,
				"VALIDATION_ERROR"
			);
		}
	});

	test("409 POST_CLOSED on a closed order", async () => {
		const owner = await makeUser();
		const order = await postBuyOrder(owner, 4);
		await ok(await call("POST", `/classifieds/${order.id}/close`, owner));
		await expectError(
			await edit(owner, order.id, { note: "again" }),
			409,
			"POST_CLOSED"
		);
	});

	test("429 past the caller's write limit", async () => {
		const owner = await makeUser();
		const order = await postBuyOrder(owner, 4);
		await exhaustLimit("write", owner);
		await expectError(
			await edit(owner, order.id, { note: "again" }),
			429,
			"RATE_LIMITED"
		);
	});
});
