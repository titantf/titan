// A trader's page head over HTTP (GET /api/tf2/trading/traders/:steamId):
// who they are and their live counts, public, known only through visible
// posts, on the board's read limit.
import { describe, expect, test } from "bun:test";
import type { TraderPage } from "@hype/contracts/tf2-trading/posts";
import { traderPageSchema } from "@hype/contracts/tf2-trading/posts";

import {
	call,
	expectError,
	expectLimitedPerCaller,
	expectShape,
	makeUser,
	ok,
	postBuyOrder,
	postListing,
	registerOutpostSuite,
	setHidden,
} from "./testing/kit";

registerOutpostSuite();

describe("GET /traders/:steamId", () => {
	test("the trader with live listing and order counts, exact shape", async () => {
		const trader = await makeUser();
		await postListing(trader);
		await postListing(trader);
		await postBuyOrder(trader);
		const closed = await postListing(trader);
		await ok(await call("POST", `/listings/${closed.id}/close`, trader));

		const res = await call("GET", `/traders/${trader.steamId}`);
		expect(expectShape(traderPageSchema, await ok<TraderPage>(res))).toEqual({
			liveClassifieds: 1,
			liveListings: 2,
			trader: {
				id: trader.id,
				image: null,
				name: trader.name,
				steamId: trader.steamId,
			},
		});
	});

	test("hidden posts are not counted, and a trader with only hidden posts is not found", async () => {
		const trader = await makeUser();
		const moderator = await makeUser("mod");
		const listing = await postListing(trader);
		await setHidden(moderator, "posts", listing.id);
		await expectError(
			await call("GET", `/traders/${trader.steamId}`),
			404,
			"NOT_FOUND"
		);
	});

	test("404 for a Steam account with no post", async () => {
		const stranger = await makeUser();
		await expectError(
			await call("GET", `/traders/${stranger.steamId}`),
			404,
			"NOT_FOUND"
		);
	});

	test("the same page signed in, also to the trader themselves", async () => {
		const trader = await makeUser();
		const reader = await makeUser();
		await postListing(trader);
		const path = `/traders/${trader.steamId}`;
		const page = await ok<TraderPage>(await call("GET", path));
		expect(await ok<TraderPage>(await call("GET", path, reader))).toEqual(page);
		expect(await ok<TraderPage>(await call("GET", path, trader))).toEqual(page);
	});

	test("400 for a path that is not a SteamID64, or any query", async () => {
		const trader = await makeUser();
		await postListing(trader);
		for (const path of [
			"/traders/gaben",
			"/traders/7656119800000000",
			"/traders/765611980000000011",
			`/traders/${trader.steamId}?ownerId=${trader.id}`,
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await expectError(await call("GET", path), 400, "VALIDATION_ERROR");
		}
	});

	test("429 per account, and per address signed out", async () => {
		const trader = await makeUser();
		await postListing(trader);
		await expectLimitedPerCaller("read", (user, ip) =>
			call("GET", `/traders/${trader.steamId}`, user, { ip })
		);
	});
});
