// Live trades (#535) against the database: who may sit down, that both sides
// swap in one step or not at all, and that nothing is lost, doubled or moved
// twice when two people press at the same moment.
// Requires the local replica set: bun test apps/server/src/services/market
import { describe, expect, test } from "bun:test";
import { INVITE_TTL_MS } from "@hype/contracts/live-trade-rules";
import {
	BlockModel,
	InventoryItemModel,
	LiveTradeModel,
	mongoose,
	ProfileModel,
	TRADE_TAX_SETTINGS_KEY,
	TradeItemModel,
	TradeOfferModel,
	TradeTaxSettingsModel,
} from "@hype/db";

import type { Actor } from "./common";
import {
	copiesOf,
	creditsOf,
	fulfilled,
	giveItem,
	makeItem,
	makeUser,
	rejectedCodes,
	setupMarketDb,
} from "./exchange-test-helpers";
import { closeLiveTradesOnBan, sweepLiveTrades } from "./live-trade-close";
import { inviteToTrade } from "./live-trade-invite";
import {
	invite,
	onlineUser,
	openTable,
	press,
	tableOf,
	toReview,
} from "./live-trade-test-helpers";
import {
	liveTradeCandidates,
	liveTradeStatus,
	readTable,
} from "./live-trade-views";
import { actAtTable, beatAtTable, sayAtTable } from "./live-trades";

setupMarketDb();

const codeOf = async (work: Promise<unknown>) =>
	rejectedCodes(await Promise.allSettled([work]))[0];

const gemsOf = async (actor: Actor) =>
	(await ProfileModel.findOne({ userId: actor.userId }).lean())?.gems ?? 0;

/** RED's hat and 300 credits against BLU's hat and 4 gems. */
async function dealt() {
	const red = await onlineUser("red", 1000);
	const blu = await onlineUser("blu", 0, 10);
	const [hat, cap] = [await makeItem(), await makeItem()];
	const redRow = await giveItem(red, hat._id);
	const bluRow = await giveItem(blu, cap._id);
	const id = await openTable(red, blu);
	await press(red, id, { itemId: String(redRow._id), type: "add_item" });
	await press(blu, id, { itemId: String(bluRow._id), type: "add_item" });
	return { blu, bluRow, cap, hat, id, red, redRow };
}

describe("inviting", () => {
	test("both see it, and accepting seats both", async () => {
		const red = await onlineUser("red");
		const blu = await onlineUser("blu");
		const id = await invite(red, blu);
		expect((await liveTradeStatus(red.userId)).current?.id).toBe(id);
		const waiting = await liveTradeStatus(blu.userId);
		expect(waiting.current).toBeNull();
		expect(waiting.invites.map((one) => one.id)).toEqual([id]);
		await actAtTable(blu, id, { type: "accept" });
		expect((await liveTradeStatus(blu.userId)).current?.id).toBe(id);
		expect((await tableOf(id)).seatedIds.map(String).sort()).toEqual(
			[String(red.userId), String(blu.userId)].sort()
		);
	});

	test("refuses yourself, strangers to the site, offline and blocked players", async () => {
		const red = await onlineUser("red");
		const offline = await onlineUser("offline");
		await ProfileModel.updateOne(
			{ userId: offline.userId },
			{ $unset: { lastSeenWebAt: 1 } }
		);
		const blocked = await onlineUser("blocked");
		await BlockModel.create({
			blockedId: red.userId,
			blockerId: blocked.userId,
		});
		expect(await codeOf(invite(red, red))).toBe("SELF");
		expect(await codeOf(inviteToTrade(red, "nobody-by-this-name"))).toBe(
			"PARTNER_NOT_FOUND"
		);
		expect(await codeOf(invite(red, offline))).toBe("PLAYER_OFFLINE");
		expect(await codeOf(invite(red, blocked))).toBe("OFFERS_CLOSED");
		expect(await LiveTradeModel.countDocuments({ redId: red.userId })).toBe(0);
	});

	test("a player who asks for their trade URL is reached only with it", async () => {
		const red = await onlineUser("red");
		const blu = await onlineUser("blu");
		await ProfileModel.updateOne(
			{ userId: blu.userId },
			{
				$set: {
					secretKey: "abcd1234",
					"settings.tradeOffersTitan": "unlisted",
				},
			}
		);
		expect(await codeOf(invite(red, blu))).toBe("SECRET_MISMATCH");
		const url = `https://titan.tf/trading/new?partner=${String(blu.userId)}&secret=abcd1234`;
		const id = await inviteToTrade(red, url);
		// Who just sat at a table with them may ask for another one.
		await actAtTable(blu, id, { type: "accept" });
		await actAtTable(red, id, { type: "cancel" });
		expect(await invite(red, blu)).toBeString();
	});

	test("a private inventory refuses the invite as it refuses an offer (#4411)", async () => {
		const red = await onlineUser("red");
		const blu = await onlineUser("blu");
		await ProfileModel.updateOne(
			{ userId: blu.userId },
			{ $set: { "settings.privateInventory": true } }
		);
		expect(await codeOf(invite(red, blu))).toBe("PRIVATE_INVENTORY");
		expect(await LiveTradeModel.countDocuments({ redId: red.userId })).toBe(0);
		// The player with the private inventory may ask, and be asked again.
		const id = await openTable(blu, red);
		await actAtTable(red, id, { type: "cancel" });
		expect(await invite(red, blu)).toBeString();
	});

	test("one table per player, and at most three unanswered invites", async () => {
		const [red, blu, third] = [
			await onlineUser("red"),
			await onlineUser("blu"),
			await onlineUser("third"),
		];
		const id = await openTable(red, blu);
		expect(await codeOf(invite(red, third))).toBe("LIVE_TRADE_SEATED");
		expect(await codeOf(invite(third, blu))).toBe("PLAYER_BUSY");
		await actAtTable(blu, id, { type: "cancel" });
		for (let i = 0; i < 3; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one invite after the other
			const next = await invite(third, blu);
			await actAtTable(blu, next, { type: "decline" });
		}
		expect(await codeOf(invite(third, blu))).toBe("INVITED_OFTEN");
	});

	test("two invites accepted at the same moment: one table, not two", async () => {
		const [red, blu, third] = [
			await onlineUser("red"),
			await onlineUser("blu"),
			await onlineUser("third"),
		];
		const ids = [await invite(red, blu), await invite(third, blu)];
		const results = await Promise.allSettled(
			ids.map((id) => actAtTable(blu, id, { type: "accept" }))
		);
		expect(fulfilled(results)).toHaveLength(1);
		expect(rejectedCodes(results)).toEqual(["LIVE_TRADE_SEATED"]);
	});

	test("two players who invited each other: accepting takes back the own invite", async () => {
		const red = await onlineUser("red");
		const blu = await onlineUser("blu");
		const mine = await invite(blu, red);
		const id = await invite(red, blu);
		await actAtTable(blu, id, { type: "accept" });
		expect((await tableOf(mine)).open).toBe(false);
		expect((await tableOf(id)).state.phase).toBe("open");
	});
});

describe("the swap", () => {
	test("items, credits and gems change hands once, and the history has it", async () => {
		const { blu, cap, hat, id, red } = await dealt();
		await press(red, id, { amount: 300, type: "set_credits" });
		await toReview(red, blu, id);
		await press(red, id, "confirm");
		expect(await copiesOf(blu, hat._id)).toBe(0);
		await press(blu, id, "confirm");
		expect(await copiesOf(blu, hat._id)).toBe(1);
		expect(await copiesOf(red, cap._id)).toBe(1);
		expect(await creditsOf(red)).toBe(700);
		expect(await creditsOf(blu)).toBe(300);
		const row = await tableOf(id);
		expect(row).toMatchObject({ open: false, seatedIds: [] });
		expect(row.state.phase).toBe("completed");
		expect(await TradeOfferModel.findById(id).lean()).toMatchObject({
			money: 300,
			partnerMoney: 0,
			status: "accepted",
		});
		expect(await TradeItemModel.countDocuments({ tradeId: row._id })).toBe(2);
	});

	test("gems from the other side go to the inviter", async () => {
		const { blu, id, red } = await dealt();
		await press(blu, id, { amount: 4, type: "set_gems" });
		await toReview(red, blu, id);
		await press(blu, id, "confirm");
		await press(red, id, "confirm");
		expect(await gemsOf(red)).toBe(4);
		expect(await gemsOf(blu)).toBe(6);
	});

	test("both confirm at the same moment: it happens exactly once", async () => {
		const { blu, cap, hat, id, red } = await dealt();
		await toReview(red, blu, id);
		const { version } = (await tableOf(id)).state;
		await Promise.all([
			actAtTable(red, id, { type: "confirm", version }),
			actAtTable(blu, id, { type: "confirm", version }),
		]);
		expect(await copiesOf(blu, hat._id)).toBe(1);
		expect(await copiesOf(red, cap._id)).toBe(1);
		expect(await TradeItemModel.countDocuments({ tradeId: id })).toBe(2);
	});

	test("an item that left meanwhile: nothing moves and the table ends", async () => {
		const { blu, cap, id, red, redRow } = await dealt();
		await toReview(red, blu, id);
		await press(red, id, "confirm");
		const thief = await makeUser("elsewhere");
		await InventoryItemModel.updateOne(
			{ _id: redRow._id },
			{ $set: { userId: thief.userId } }
		);
		expect(await codeOf(press(blu, id, "confirm"))).toBe("LIVE_TRADE_REFUSED");
		expect(await copiesOf(red, cap._id)).toBe(0);
		expect((await tableOf(id)).state).toMatchObject({
			end: { reason: "item_unavailable" },
			phase: "ended",
		});
	});

	test("credits that were spent meanwhile: nothing moves, both look again", async () => {
		const { blu, hat, id, red } = await dealt();
		await press(red, id, { amount: 800, type: "set_credits" });
		await toReview(red, blu, id);
		await press(red, id, "confirm");
		await ProfileModel.updateOne(
			{ userId: red.userId },
			{ $set: { credits: 100 } }
		);
		expect(await codeOf(press(blu, id, "confirm"))).toBe("LIVE_TRADE_REFUSED");
		expect(await copiesOf(blu, hat._id)).toBe(0);
		const { state } = await tableOf(id);
		expect(state.phase).toBe("open");
		expect(state.sides.red).toMatchObject({ credits: 0, ready: false });
	});

	test("the receiver pays the tax both saw, and a new tax asks both again", async () => {
		const { blu, id, red } = await dealt();
		await press(red, id, { amount: 1000, type: "set_credits" });
		await toReview(red, blu, id);
		await TradeTaxSettingsModel.updateOne(
			{ key: TRADE_TAX_SETTINGS_KEY },
			{ $set: { percent: 10 } },
			{ upsert: true }
		);
		try {
			expect(await codeOf(press(red, id, "confirm"))).toBe(
				"LIVE_TRADE_REFUSED"
			);
			expect((await tableOf(id)).taxPercent).toBe(10);
			await toReview(red, blu, id);
			await press(red, id, "confirm");
			await press(blu, id, "confirm");
			expect(await creditsOf(red)).toBe(0);
			expect(await creditsOf(blu)).toBe(900);
		} finally {
			await TradeTaxSettingsModel.deleteMany({});
		}
	});
});

describe("at the table", () => {
	test("only your own items, and only for the two players", async () => {
		const { bluRow, id, red } = await dealt();
		const stranger = await onlineUser("stranger");
		expect(
			await codeOf(
				press(red, id, { itemId: String(bluRow._id), type: "add_item" })
			)
		).toBe("LIVE_TRADE_REFUSED");
		expect(await codeOf(actAtTable(stranger, id, { type: "cancel" }))).toBe(
			"NOT_FOUND"
		);
		expect(await codeOf(beatAtTable(stranger.userId, id, "here"))).toBe(
			"NOT_FOUND"
		);
		expect(await readTable(id, stranger.userId)).toBeNull();
	});

	test("an old stack stays off the table (#6582)", async () => {
		const red = await onlineUser("red");
		const blu = await onlineUser("blu");
		const hat = await makeItem();
		const row = await giveItem(red, hat._id);
		await InventoryItemModel.updateOne(
			{ _id: row._id },
			{ $set: { quantity: 3 } }
		);
		const id = await openTable(red, blu);
		expect(
			await codeOf(
				press(red, id, { itemId: String(row._id), type: "add_item" })
			)
		).toBe("ITEM_STACK");
	});

	test("changes at the same moment are all kept", async () => {
		const { blu, id, red } = await dealt();
		await Promise.all([
			actAtTable(red, id, { amount: 250, type: "set_credits" }),
			sayAtTable(blu, id, "one second"),
			sayAtTable(red, id, "take your time"),
		]);
		const row = await tableOf(id);
		expect(row.state.sides.red.credits).toBe(250);
		expect(row.messages.map((m) => m.text).sort()).toEqual([
			"one second",
			"take your time",
		]);
	});

	test("the view names the viewer's balance only, and what is on the table", async () => {
		const { blu, id, red } = await dealt();
		const mine = await readTable(id, red.userId);
		const theirs = await readTable(id, blu.userId);
		expect(mine).toMatchObject({ balance: { credits: 1000 }, you: "red" });
		expect(theirs).toMatchObject({
			balance: { credits: 0, gems: 10 },
			you: "blu",
		});
		expect(mine?.items).toHaveLength(2);
		expect(mine?.items[0]).toMatchObject({ tradable: true, value: 1000 });
	});

	test("an item the shop sells for gems counts for what the gems are worth", async () => {
		const red = await onlineUser("red");
		const gems = { currency: "gems", currencyPrice: 20 };
		const inGems = await giveItem(red, (await makeItem(0, gems))._id);
		const notSold = await giveItem(red, (await makeItem(0))._id);
		const id = await openTable(red, await onlineUser("blu"));
		await press(
			red,
			id,
			{ itemId: String(inGems._id), type: "add_item" },
			{ itemId: String(notSold._id), type: "add_item" }
		);
		const items = (await readTable(id, red.userId))?.items ?? [];
		const byId = new Map(items.map((one) => [one.inventoryItemId, one]));
		// 20 gems are worth $6.00.
		expect(byId.get(String(inGems._id))).toMatchObject({
			value: 600,
			valueSource: "shop",
		});
		expect(byId.get(String(notSold._id))).toMatchObject({
			value: null,
			valueSource: null,
		});
	});

	test("a report without news writes no new revision; a new presence does", async () => {
		const { id, red } = await dealt();
		const before = (await tableOf(id)).rev;
		expect((await beatAtTable(red.userId, id, "here")).rev).toBe(before);
		expect((await beatAtTable(red.userId, id, "picking")).rev).toBe(before + 1);
	});
});

describe("closing without a press", () => {
	test("the clean-up ends old invites and frees the seat", async () => {
		const red = await onlineUser("red");
		const id = await invite(red, await onlineUser("blu"));
		await sweepLiveTrades(new Date(Date.now() + INVITE_TTL_MS));
		expect(await tableOf(id)).toMatchObject({ open: false, seatedIds: [] });
		expect(await invite(red, await onlineUser("other"))).toBeString();
	});

	test("the clean-up reaches every open table, a batch at a time", async () => {
		const ids: string[] = [];
		for (const name of ["one", "two", "three"]) {
			// biome-ignore lint/performance/noAwaitInLoops: the order of the tables counts
			ids.push(await invite(await onlineUser(name), await onlineUser("blu")));
		}
		const later = new Date(Date.now() + INVITE_TTL_MS);
		const { closed } = await sweepLiveTrades(later, 1);
		expect(closed).toBeGreaterThanOrEqual(3);
		const open = await LiveTradeModel.countDocuments({
			_id: { $in: ids },
			open: true,
		});
		expect(open).toBe(0);
	});

	test("a ban ends the player's table", async () => {
		const { blu, id } = await dealt();
		const session = await mongoose.startSession();
		try {
			await session.withTransaction(() =>
				closeLiveTradesOnBan(
					new mongoose.Types.ObjectId(String(blu.userId)),
					new Date(),
					session
				)
			);
		} finally {
			await session.endSession();
		}
		expect((await tableOf(id)).state).toMatchObject({
			end: { by: "blu", reason: "cancelled" },
		});
	});
});

describe("whom to invite", () => {
	test("earlier trade partners who are here, never a blocked one", async () => {
		const [me, here, away, blocked] = [
			await onlineUser("me"),
			await onlineUser("here"),
			await makeUser("away"),
			await onlineUser("blocked"),
		];
		for (const other of [here, away, blocked]) {
			// biome-ignore lint/performance/noAwaitInLoops: three rows
			await TradeOfferModel.create({
				partnerId: other.userId,
				senderId: me.userId,
				status: "accepted",
			});
		}
		await BlockModel.create({
			blockedId: blocked.userId,
			blockerId: me.userId,
		});
		const { candidates } = await liveTradeCandidates(me.userId);
		expect(candidates.map((c) => [c.user.name, c.busy])).toEqual([
			["here", false],
		]);
	});

	test("never a player with a private profile or a private inventory", async () => {
		const me = await onlineUser("me");
		for (const setting of [null, "privateProfile", "privateInventory"]) {
			// biome-ignore lint/performance/noAwaitInLoops: three players, one after the other
			const other = await onlineUser(setting ?? "open");
			await TradeOfferModel.create({
				partnerId: other.userId,
				senderId: me.userId,
				status: "accepted",
			});
			if (setting) {
				await ProfileModel.updateOne(
					{ userId: other.userId },
					{ $set: { [`settings.${setting}`]: true } }
				);
			}
		}
		const { candidates } = await liveTradeCandidates(me.userId);
		expect(candidates.map((c) => c.user.name)).toEqual(["open"]);
	});
});
