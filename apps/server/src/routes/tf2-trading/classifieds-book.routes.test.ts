// The classifieds order book and matches over HTTP: GET
// /api/tf2/trading/classifieds/book (the bids and asks of one item spec) and
// GET /classifieds/:id/matches (the counter orders an order meets). Both
// public, on the board's read limit. A bid meets an ask only when it covers
// it in keys and in metal: the board never converts one into the other.
import { describe, expect, test } from "bun:test";
import type {
	Classified,
	OrderBook,
} from "@hype/contracts/tf2-trading/classified";
import {
	classifiedSchema,
	orderBookSchema,
} from "@hype/contracts/tf2-trading/classified";
import { z } from "zod";

import {
	call,
	DEFINDEX,
	EFFECT,
	expectError,
	expectLimitedPerCaller,
	expectShape,
	makeUser,
	nextAssetId,
	ok,
	ownedItem,
	postBuyOrder,
	postListing,
	postSellOrder,
	registerOutpostSuite,
	setHidden,
	unusualCaptain,
} from "./testing/kit";

registerOutpostSuite();

const ids = (orders: readonly Classified[]) => orders.map((order) => order.id);

const CAPTAIN_FLAMES = `defindex=${DEFINDEX.teamCaptain}&quality=unusual&effect=${EFFECT.burningFlames}`;

describe("GET /classifieds/book", () => {
	test("highest bids and lowest asks of the spec, live and visible only, exact shape", async () => {
		const [anyCaptain, flamesBid, scorchingBid, closedBid] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser(),
			makeUser(),
		]);
		const [cheapAsk, dearAsk, otherEffectAsk, hiddenAsk] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser(),
			makeUser(),
		]);
		const moderator = await makeUser("mod");
		// A bid that leaves the quality and effect open counts for every value.
		const openBid = await postBuyOrder(anyCaptain, 10);
		const exactBid = await postBuyOrder(flamesBid, 12, {
			spec: {
				defindex: DEFINDEX.teamCaptain,
				effect: EFFECT.burningFlames,
				quality: "unusual",
			},
		});
		await postBuyOrder(scorchingBid, 20, {
			spec: {
				defindex: DEFINDEX.teamCaptain,
				effect: EFFECT.scorchingFlames,
				quality: "unusual",
			},
		});
		const closed = await postBuyOrder(closedBid, 30);
		await ok(await call("POST", `/classifieds/${closed.id}/close`, closedBid));
		const dear = await postSellOrder(dearAsk, 15);
		const cheap = await postSellOrder(cheapAsk, 14);
		await postSellOrder(
			otherEffectAsk,
			5,
			{},
			unusualCaptain(nextAssetId(), EFFECT.scorchingFlames)
		);
		const hidden = await postSellOrder(hiddenAsk, 1);
		await setHidden(moderator, "posts", hidden.id);

		const res = await call("GET", `/classifieds/book?${CAPTAIN_FLAMES}`);
		const book = expectShape(orderBookSchema, await ok<OrderBook>(res));
		expect(book).toEqual({ buys: [exactBid, openBid], sells: [cheap, dear] });
	});

	test("an item nobody trades has an empty book", async () => {
		const res = await call(
			"GET",
			`/classifieds/book?defindex=${DEFINDEX.nameTag}`
		);
		expect(expectShape(orderBookSchema, await ok<OrderBook>(res))).toEqual({
			buys: [],
			sells: [],
		});
	});

	test("the same book signed in as signed out", async () => {
		const reader = await makeUser();
		const path = `/classifieds/book?${CAPTAIN_FLAMES}`;
		const signedOut = await ok<OrderBook>(await call("GET", path));
		expect(await ok<OrderBook>(await call("GET", path, reader))).toEqual(
			signedOut
		);
	});

	test("400 on a spec the catalog or the contract refuses, and on unknown keys", async () => {
		for (const query of [
			"",
			"defindex=abc",
			"defindex=424242",
			`defindex=${DEFINDEX.teamCaptain}&quality=unique&effect=${EFFECT.burningFlames}`,
			`defindex=${DEFINDEX.teamCaptain}&effect=99999`,
			`defindex=${DEFINDEX.scattergun}&paint=1`,
			`defindex=${DEFINDEX.teamCaptain}&killstreak=3`,
			`defindex=${DEFINDEX.teamCaptain}&intent=buy`,
			`defindex=${DEFINDEX.teamCaptain}&usd=5`,
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await expectError(
				await call("GET", `/classifieds/book?${query}`),
				400,
				"VALIDATION_ERROR"
			);
		}
	});

	test("429 per account, and per address signed out", async () => {
		await expectLimitedPerCaller("read", (user, ip) =>
			call("GET", `/classifieds/book?${CAPTAIN_FLAMES}`, user, { ip })
		);
	});
});

describe("GET /classifieds/:id/matches", () => {
	const hat = () => ownedItem(nextAssetId(), { defindex: DEFINDEX.billsHat });
	const matchesOf = (order: { id: string }) =>
		call("GET", `/classifieds/${order.id}/matches`);

	test("a bid meets other traders' asks it covers in keys and metal, lowest first, exact shape", async () => {
		const [buyer, cheap, mid, metal, dear] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser(),
			makeUser(),
			makeUser(),
		]);
		const lowest = await postSellOrder(cheap, 2, {}, hat());
		const middle = await postSellOrder(mid, 4, {}, hat());
		// More metal than the bid offers: not met, whatever a key is worth.
		await postSellOrder(metal, 3, { price: { keys: 3, scrap: 5 } }, hat());
		await postSellOrder(dear, 6, {}, hat());
		// The buyer's own ask is never a match.
		await postSellOrder(buyer, 1, {}, hat());
		const bid = await postBuyOrder(buyer, 5, {
			spec: { defindex: DEFINDEX.billsHat },
		});

		const res = await matchesOf(bid);
		const matches = expectShape(
			z.array(classifiedSchema),
			await ok<Classified[]>(res)
		);
		expect(matches).toEqual([lowest, middle]);
	});

	test("an ask meets other traders' bids at or over it, highest first", async () => {
		const [seller, high, low, under] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser(),
			makeUser(),
		]);
		const spec = { defindex: DEFINDEX.rocketLauncher };
		const lowBid = await postBuyOrder(low, 7, { spec });
		const highBid = await postBuyOrder(high, 9, { spec });
		await postBuyOrder(under, 6, { spec });
		const ask = await postSellOrder(
			seller,
			7,
			{},
			ownedItem(nextAssetId(), spec)
		);
		const matches = await ok<Classified[]>(await matchesOf(ask));
		expect(ids(matches)).toEqual([highBid.id, lowBid.id]);
	});

	test("a hidden order is its owner's and the moderators' alone: 404 for everyone else", async () => {
		const owner = await makeUser();
		const stranger = await makeUser();
		const moderator = await makeUser("mod");
		const order = await postBuyOrder(owner, 3);
		await setHidden(moderator, "posts", order.id);
		const path = `/classifieds/${order.id}/matches`;
		await expectError(await call("GET", path), 404, "NOT_FOUND");
		await expectError(await call("GET", path, stranger), 404, "NOT_FOUND");
		await ok(await call("GET", path, owner));
		await ok(await call("GET", path, moderator));
	});

	test("404 for an unknown id and for a listing's id", async () => {
		const owner = await makeUser();
		const listing = await postListing(owner);
		await expectError(
			await call("GET", "/classifieds/0123456789abcdef01234567/matches"),
			404,
			"NOT_FOUND"
		);
		await expectError(await matchesOf(listing), 404, "NOT_FOUND");
	});

	test("400 for an id that is not one, or any query", async () => {
		const order = await postBuyOrder(await makeUser(), 2);
		await expectError(
			await call("GET", "/classifieds/nope/matches"),
			400,
			"VALIDATION_ERROR"
		);
		await expectError(
			await call("GET", `/classifieds/${order.id}/matches?limit=5`),
			400,
			"VALIDATION_ERROR"
		);
	});

	test("429 per account, and per address signed out", async () => {
		const order = await postBuyOrder(await makeUser(), 2);
		await expectLimitedPerCaller("read", (user, ip) =>
			call("GET", `/classifieds/${order.id}/matches`, user, { ip })
		);
	});
});
