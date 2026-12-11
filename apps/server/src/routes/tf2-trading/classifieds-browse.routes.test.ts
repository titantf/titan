// The classifieds board over HTTP (GET /api/tf2/trading/classifieds): live
// buy and sell orders, public, latest bump first, searched by item and
// intent, on the board's read limit. The order book and matches are in
// classifieds-book.routes.test.ts, posting and editing in
// classifieds-write.routes.test.ts.
import { describe, expect, test } from "bun:test";
import type { ClassifiedPage } from "@hype/contracts/tf2-trading/classified";
import { classifiedPageSchema } from "@hype/contracts/tf2-trading/classified";
import { BUMP_COOLDOWN_MS } from "@hype/contracts/tf2-trading/posts";

import {
	board,
	call,
	DEFINDEX,
	expectError,
	expectLimitedPerCaller,
	expectShape,
	makeUser,
	nextAssetId,
	ok,
	ownedItem,
	postBuyOrder,
	postSellOrder,
	registerOutpostSuite,
	setHidden,
	unusualCaptain,
} from "./testing/kit";

registerOutpostSuite();

const ids = (page: ClassifiedPage) => page.items.map((item) => item.id);

const browse = async (query: string): Promise<ClassifiedPage> =>
	expectShape(
		classifiedPageSchema,
		await ok<ClassifiedPage>(await call("GET", `/classifieds?${query}`))
	);

describe("GET /classifieds", () => {
	test("public: live, visible orders, latest bump first, exact shape", async () => {
		const owner = await makeUser();
		const moderator = await makeUser("mod");
		const buy = await postBuyOrder(owner, 8);
		const sell = await postSellOrder(owner, 20);
		const hidden = await postBuyOrder(owner, 9);
		await setHidden(moderator, "posts", hidden.id);
		const closed = await postBuyOrder(owner, 7);
		await ok(await call("POST", `/classifieds/${closed.id}/close`, owner));

		const page = await browse(`ownerId=${owner.id}`);
		expect(page).toEqual({ items: [sell, buy], nextCursor: null });

		const finished = await browse(`ownerId=${owner.id}&state=closed`);
		expect(ids(finished)).toEqual([closed.id]);
		expect(finished.items[0]?.status).toBe("closed");
	});

	test("the same list signed in, hidden orders still left out", async () => {
		const owner = await makeUser();
		const moderator = await makeUser("mod");
		const live = await postBuyOrder(owner, 5);
		const hidden = await postBuyOrder(owner, 6);
		await setHidden(moderator, "posts", hidden.id);
		const res = await call("GET", `/classifieds?ownerId=${owner.id}`, owner);
		const page = expectShape(
			classifiedPageSchema,
			await ok<ClassifiedPage>(res)
		);
		expect(ids(page)).toEqual([live.id]);
	});

	test("filters by intent and by the item searched", async () => {
		const owner = await makeUser();
		const captainBuy = await postBuyOrder(owner, 10);
		const hatBuy = await postBuyOrder(owner, 2, {
			spec: { defindex: DEFINDEX.billsHat },
		});
		const captainSell = await postSellOrder(owner, 30);

		const buys = await browse(`ownerId=${owner.id}&intent=buy`);
		expect(ids(buys)).toEqual([hatBuy.id, captainBuy.id]);
		const sells = await browse(`ownerId=${owner.id}&intent=sell`);
		expect(ids(sells)).toEqual([captainSell.id]);

		const captains = await browse(
			`ownerId=${owner.id}&defindex=${DEFINDEX.teamCaptain}`
		);
		expect(ids(captains)).toEqual([captainSell.id, captainBuy.id]);
		const byName = await browse(`ownerId=${owner.id}&q=bill%27s%20hat`);
		expect(ids(byName)).toEqual([hatBuy.id]);
		// An unusual Burning Flames Captain is sold here and would fill the
		// open Captain bid; a Scorching Flames one only the bid.
		const flames = await browse(
			`ownerId=${owner.id}&defindex=${DEFINDEX.teamCaptain}&quality=unusual&effect=13`
		);
		expect(ids(flames)).toEqual([captainSell.id, captainBuy.id]);
		const scorching = await browse(
			`ownerId=${owner.id}&defindex=${DEFINDEX.teamCaptain}&quality=unusual&effect=14`
		);
		expect(ids(scorching)).toEqual([captainBuy.id]);
	});

	test("a bump puts an order back on top; sort=newest keeps the latest written first", async () => {
		const owner = await makeUser();
		const older = await postBuyOrder(owner, 3);
		const newer = await postSellOrder(
			owner,
			4,
			{},
			ownedItem(nextAssetId(), { defindex: DEFINDEX.billsHat })
		);
		board.advance(BUMP_COOLDOWN_MS);
		await ok(await call("POST", `/classifieds/${older.id}/bump`, owner));
		expect(ids(await browse(`ownerId=${owner.id}`))).toEqual([
			older.id,
			newer.id,
		]);
		expect(ids(await browse(`ownerId=${owner.id}&sort=newest`))).toEqual([
			newer.id,
			older.id,
		]);
	});

	test("pages on with the cursor without overlap", async () => {
		const owner = await makeUser();
		const a = await postBuyOrder(owner, 1);
		const b = await postBuyOrder(owner, 2);
		const c = await postSellOrder(owner, 3, {}, unusualCaptain(nextAssetId()));
		const one = await browse(`ownerId=${owner.id}&limit=2`);
		expect(ids(one)).toEqual([c.id, b.id]);
		expect(one.nextCursor).toEqual(expect.any(String));
		const two = await browse(
			`ownerId=${owner.id}&limit=2&cursor=${encodeURIComponent(one.nextCursor ?? "")}`
		);
		expect(two).toEqual({ items: [a], nextCursor: null });
	});

	test("400 on a query outside the contract", async () => {
		for (const query of [
			"limit=51",
			"limit=0",
			"intent=lend",
			"ownerId=nope",
			"state=hidden",
			"sort=price",
			"quality=shiny",
			`q=${"a".repeat(61)}`,
			"usd=5",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after another
			await expectError(
				await call("GET", `/classifieds?${query}`),
				400,
				"VALIDATION_ERROR"
			);
		}
	});

	test("429 per account, and per address signed out", async () => {
		await expectLimitedPerCaller("read", (user, ip) =>
			call("GET", "/classifieds", user, { ip })
		);
	});
});
