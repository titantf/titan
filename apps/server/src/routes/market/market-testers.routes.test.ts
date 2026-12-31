// Auctions and live trades while their flags are off (#535): the two test
// accounts can use them with each other, everybody else gets the 404 as before,
// and nothing of a test shows in public.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { HOUR_MS } from "@hype/contracts/auction-rules";
import type {
	Auction,
	AuctionDetail,
	AuctionList,
} from "@hype/contracts/auctions";
import type {
	LiveTradeCandidates,
	LiveTradeCreated,
	LiveTradeStatus,
} from "@hype/contracts/live-trades";
import {
	InventoryItemModel,
	ItemHistoryModel,
	LiveTradeModel,
	MarketAuctionModel,
	MarketSaleModel,
	mongoose,
	ProfileModel,
	TradeOfferModel,
} from "@hype/db";

import { setFlag } from "../../services/core/flags";
import { setTestAccountsForTests } from "../../services/core/test-accounts";
import { historyBriefs } from "../../services/inventory/history-briefs";
import {
	getItemHistory,
	recentHistory,
} from "../../services/inventory/history-views";
import { press, toReview } from "../../services/market/live-trade-test-helpers";
import { giveItem } from "../../services/market/market.fixtures";
import { readReputations } from "../../services/market/trade-reputation";
import type { SessionUser } from "../../testing/session-users";
import { errorCode } from "../../testing/test-client";
import {
	credits,
	loadMarketRoutesSuite,
	makeRouteItem,
	ownerOf,
} from "./market-routes.fixtures";

const { call, makeUser } = await loadMarketRoutesSuite();

const TRADES = "/live-trades";
/** In cents: enough for the highest bid on an item of $10. */
const CREDITS = 3000;

const switchBoth = async (on: boolean) => {
	const staff = new mongoose.Types.ObjectId();
	await setFlag("auctions", on, staff);
	await setFlag("liveTrades", on, staff);
};

/** A player whose page is open and who takes offers from everybody. */
async function online(): Promise<SessionUser> {
	const user = await makeUser({ credits: CREDITS });
	await ProfileModel.updateOne(
		{ userId: user.id },
		{
			$set: {
				lastSeenWebAt: new Date(),
				"settings.tradeOffersTitan": "everyone",
			},
		}
	);
	return user;
}

const actor = (user: SessionUser) => ({ ...ownerOf(user), name: "tester" });

const allow = (...users: SessionUser[]) =>
	setTestAccountsForTests(users.map((user) => user.id).join(","));

/** Two accounts on the list, and a player who is not. */
async function people() {
	const [one, two, other] = [await online(), await online(), await online()];
	allow(one, two);
	return { one, other, two };
}

async function start(seller: SessionUser) {
	const item = await makeRouteItem();
	const row = await giveItem(ownerOf(seller), item._id);
	const res = await call("POST", "/auctions", {
		body: {
			durationMs: 24 * HOUR_MS,
			inventoryItemId: String(row._id),
			startPrice: "1.00",
		},
		user: seller,
	});
	return { itemId: String(item._id), res };
}

async function started(seller: SessionUser) {
	const { itemId, res } = await start(seller);
	expect(res.status).toBe(201);
	return { id: ((await res.json()) as Auction).id, itemId };
}

const bid = (id: string, user?: SessionUser, amount = "2") =>
	call("POST", `/auctions/${id}/bids`, { body: { amount }, user });

const invite = (red: SessionUser, blu: SessionUser) =>
	call("POST", TRADES, { body: { player: blu.id }, user: red });

async function invited(red: SessionUser, blu: SessionUser): Promise<string> {
	const res = await invite(red, blu);
	expect(res.status).toBe(201);
	return ((await res.json()) as LiveTradeCreated).id;
}

/** Every way to an auction: the list, its page, a bid, a cancel. */
const auctionAnswers = async (id: string, user?: SessionUser) => {
	const answers = await Promise.all([
		call("GET", "/auctions", { user }),
		call("GET", `/auctions/${id}`, { user }),
		bid(id, user),
		call("POST", `/auctions/${id}/cancel`, { user }),
	]);
	return answers.map((res) => res.status);
};

/** Every route of a live trade. */
const tradeAnswers = async (
	id: string,
	partner: SessionUser,
	user?: SessionUser
) => {
	const answers = await Promise.all([
		call("GET", TRADES, { user }),
		call("GET", `${TRADES}/players`, { user }),
		call("GET", `${TRADES}/inventory`, { user }),
		call("GET", `${TRADES}/${id}`, { user }),
		call("POST", TRADES, { body: { player: partner.id }, user }),
		call("POST", `${TRADES}/${id}/actions`, {
			body: { type: "accept" },
			user,
		}),
		call("POST", `${TRADES}/${id}/messages`, { body: { text: "hi" }, user }),
		call("POST", `${TRADES}/${id}/beat`, { body: { presence: "here" }, user }),
	]);
	return answers.map((res) => res.status);
};

const all404 = (count: number) => new Array(count).fill(404);

beforeEach(async () => {
	await switchBoth(false);
});

afterEach(async () => {
	setTestAccountsForTests("");
	await switchBoth(false);
});

describe("a test auction", () => {
	test("runs from the start to the sale between the two accounts", async () => {
		const { one, two } = await people();
		const { id, itemId } = await started(one);
		const page = await call("GET", `/auctions/${id}`, { user: two });
		expect(page.headers.get("cache-control")).toBe("private, no-store");
		expect((await page.json()) as AuctionDetail).toMatchObject({ id });
		const list = (await (
			await call("GET", "/auctions", { user: two })
		).json()) as AuctionList;
		expect(list.auctions.map((auction) => auction.id)).toEqual([id]);
		expect((await bid(id, two)).status).toBe(200);
		expect(await credits(two)).toBe(CREDITS - 200);
		// The price cap wins at once.
		const won = (await (await bid(id, two, "20")).json()) as Auction;
		expect(won.status).toBe("sold");
		expect(await credits(one)).toBeGreaterThan(CREDITS);
		expect(
			await InventoryItemModel.countDocuments({ itemId, userId: two.id })
		).toBe(1);
	});

	test("the seller can cancel it while nobody has bid", async () => {
		const { one, two } = await people();
		const { id } = await started(one);
		const theirs = await call("POST", `/auctions/${id}/cancel`, { user: two });
		expect(theirs.status).toBe(404);
		const own = await call("POST", `/auctions/${id}/cancel`, { user: one });
		expect((await own.json()) as Auction).toMatchObject({
			status: "cancelled",
		});
	});

	test("does not exist for anybody else", async () => {
		const { one, other } = await people();
		const { id } = await started(one);
		expect(await auctionAnswers(id, other)).toEqual(all404(4));
		expect(await auctionAnswers(id)).toEqual(all404(4));
		expect((await start(other)).res.status).toBe(404);
		expect(await credits(other)).toBe(CREDITS);
	});

	test("the accounts reach no auction of another player", async () => {
		const { one, other } = await people();
		await switchBoth(true);
		const { id } = await started(other);
		await switchBoth(false);
		const list = (await (
			await call("GET", "/auctions", { user: one })
		).json()) as AuctionList;
		expect(list).toMatchObject({ auctions: [], running: 0 });
		expect((await call("GET", `/auctions/${id}`, { user: one })).status).toBe(
			404
		);
		expect((await bid(id, one)).status).toBe(404);
	});

	test("stays hidden when the flag goes on and when the list is emptied", async () => {
		const { one, other, two } = await people();
		const { id } = await started(one);
		await switchBoth(true);
		expect((await call("GET", `/auctions/${id}`)).status).toBe(404);
		expect((await bid(id, other)).status).toBe(404);
		const list = (await (await call("GET", "/auctions")).json()) as AuctionList;
		expect(list.auctions.map((auction) => auction.id)).not.toContain(id);
		expect((await call("GET", `/auctions/${id}`, { user: two })).status).toBe(
			200
		);
		setTestAccountsForTests("");
		expect((await call("GET", `/auctions/${id}`, { user: two })).status).toBe(
			404
		);
		await switchBoth(false);
		expect(await auctionAnswers(id, one)).toEqual(all404(4));
	});

	test("an auction started with the flag on is no test", async () => {
		const { one } = await people();
		await switchBoth(true);
		const { id } = await started(one);
		expect((await call("GET", `/auctions/${id}`)).status).toBe(200);
		const row = await MarketAuctionModel.findById(id).lean();
		expect(row?.test).toBeUndefined();
	});

	test("leaves no sale price and no public history", async () => {
		const { one, two } = await people();
		const { id, itemId } = await started(one);
		expect((await bid(id, two, "20")).status).toBe(200);
		expect(await MarketSaleModel.countDocuments({ itemId })).toBe(0);
		expect(await recentHistory(itemId)).toMatchObject({
			items: [],
			movedThisWeek: 0,
		});
		const moved = await ItemHistoryModel.findOne({
			event: "sold",
			itemId,
		}).lean();
		expect(moved?.via).toBe("test");
		const papers = await getItemHistory(Number(moved?.serial), null, {
			limit: 20,
		});
		expect(papers?.events.map((event) => event.event)).not.toContain("sold");
		expect(papers?.owners.map((owner) => owner.how)).not.toContain("sold");
		const brief = (await historyBriefs([moved?.serial])).get(
			Number(moved?.serial)
		);
		expect(brief?.owners ?? 0).toBe(papers?.owners.length ?? 0);
	});
});

describe("a test live trade", () => {
	test("swaps between the two accounts and counts nowhere", async () => {
		const { one, two } = await people();
		const item = await makeRouteItem();
		const row = await giveItem(ownerOf(one), item._id);
		const id = await invited(one, two);
		const status = (await (
			await call("GET", TRADES, { user: two })
		).json()) as LiveTradeStatus;
		expect(status.invites.map((asked) => asked.id)).toEqual([id]);
		const accepted = await call("POST", `${TRADES}/${id}/actions`, {
			body: { type: "accept" },
			user: two,
		});
		expect(accepted.status).toBe(200);
		expect(accepted.headers.get("cache-control")).toBe("private, no-store");
		const [red, blu] = [actor(one), actor(two)];
		await press(red, id, { itemId: String(row._id), type: "add_item" });
		await press(blu, id, { amount: 100, type: "set_credits" });
		await toReview(red, blu, id);
		await press(red, id, "confirm");
		await press(blu, id, "confirm");
		expect(
			await InventoryItemModel.countDocuments({
				itemId: item._id,
				userId: two.id,
			})
		).toBe(1);
		expect(await credits(two)).toBe(CREDITS - 100);
		expect(await TradeOfferModel.findById(id).lean()).toMatchObject({
			status: "accepted",
			test: true,
		});
		const { players } = await readReputations([one.steamId, two.steamId]);
		expect(Object.values(players).map((player) => player.trades)).toEqual([
			0, 0,
		]);
		expect(await recentHistory(String(item._id))).toMatchObject({
			items: [],
			movedThisWeek: 0,
		});
		const trade = await call("GET", `/trades/${id}`, { user: one });
		expect(trade.status).toBe(200);
		expect(await trade.json()).not.toHaveProperty("canRate");
	});

	test("does not exist for anybody else", async () => {
		const { one, other, two } = await people();
		const id = await invited(one, two);
		expect(await tradeAnswers(id, one, other)).toEqual(all404(8));
		expect(await tradeAnswers(id, one)).toEqual(all404(8));
		expect(await LiveTradeModel.findById(id).lean()).toMatchObject({
			open: true,
			test: true,
		});
	});

	test("a player who is not on the list cannot be invited or listed", async () => {
		const { one, other, two } = await people();
		const refused = await invite(one, other);
		const unknown = await call("POST", TRADES, {
			body: { player: "nobody-by-this-name" },
			user: one,
		});
		expect([refused.status, unknown.status]).toEqual([404, 404]);
		expect(await errorCode(refused)).toBe(await errorCode(unknown));
		expect(await LiveTradeModel.countDocuments({ redId: one.id })).toBe(0);
		// Both traded with `one` before: only the other test account shows.
		await TradeOfferModel.create(
			[other, two].map((partner) => ({
				partnerId: partner.id,
				senderId: one.id,
				status: "accepted" as const,
			}))
		);
		const { candidates } = (await (
			await call("GET", `${TRADES}/players`, { user: one })
		).json()) as LiveTradeCandidates;
		expect(candidates.map(({ user }) => user.userId)).toEqual([two.id]);
	});

	test("the accounts reach no table with another player", async () => {
		const { one, other } = await people();
		await switchBoth(true);
		const id = await invited(other, one);
		await switchBoth(false);
		const status = (await (
			await call("GET", TRADES, { user: one })
		).json()) as LiveTradeStatus;
		expect(status).toMatchObject({ current: null, invites: [] });
		expect((await call("GET", `${TRADES}/${id}`, { user: one })).status).toBe(
			404
		);
	});

	test("ends for both when the list is emptied", async () => {
		const { one, two } = await people();
		const id = await invited(one, two);
		setTestAccountsForTests("");
		expect(await tradeAnswers(id, one, two)).toEqual(all404(8));
	});
});

describe("a list that does not name two accounts", () => {
	test("lets nobody in", async () => {
		const [one, two, third] = [await online(), await online(), await online()];
		for (const users of [[], [one], [one, one], [one, two, third]]) {
			allow(...users);
			// biome-ignore lint/performance/noAwaitInLoops: one list after the other
			const answers = await Promise.all([
				call("GET", "/auctions", { user: one }),
				call("GET", TRADES, { user: one }),
				invite(one, two),
			]);
			expect(answers.map((res) => res.status)).toEqual(all404(3));
			expect((await start(one)).res.status).toBe(404);
		}
	});
});
