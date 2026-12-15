// Money and item jobs the delayed job queue now runs at the exact due time:
// when the queued run, the backstop cron tick and a lock-less run fire at
// the same moment, the items move exactly once (local replica set). A stake
// leaves the inventory; a win or a return puts it back in one inventory.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	BankItemModel,
	CoinflipModel,
	DelayedJobModel,
	GiveawayModel,
	InventoryItemModel,
	JackpotItemModel,
	JackpotModel,
	mongoose,
	NotificationModel,
} from "@hype/db";
import { createGiveaway } from "../services/casino/giveaway";
import { joinGiveaway } from "../services/casino/giveaway-join";
import {
	clearCollections,
	makeStakeItems,
	makeUser,
	setupTestDb,
	type TestUser,
} from "../services/casino/test-helpers";
import {
	COINFLIP_EXPIRY_MS,
	createCoinflip,
} from "../services/coinflip/coinflips";
import {
	depositToJackpot,
	ensureCurrentRound,
	JACKPOT_LONE_REFUND_MS,
} from "../services/coinflip/jackpot";
import { job as drawGiveaways } from "./draw-giveaways";
import { job as drawJackpot } from "./draw-jackpot";
import { expireCoinflips } from "./pkg-coinflip";
import { DUE_MARGIN_MS } from "./stream/arming";
import {
	armRecords,
	armRuleFor,
	fireTogether,
	queueRows,
} from "./test-helpers";

setupTestDb("jobs_exactly_once");
beforeEach(async () => {
	await clearCollections();
	await DelayedJobModel.deleteMany({});
});

const MINUTE = 60_000;
const oid = (id: string) => new mongoose.Types.ObjectId(id);
const item = async (user: TestUser, price: number) =>
	(await makeStakeItems(user, [price]))[0] as string;
/** The store items behind staked inventory rows (each test item has its own). */
const defsOf = async (ids: string[]) =>
	(
		await InventoryItemModel.find({ _id: { $in: ids } }, { itemId: 1 }).lean()
	).map((row) => row.itemId);
/** Who has each of `defs` in their inventory now; no copy may still be held. */
const owners = async (defs: mongoose.Types.ObjectId[]) => {
	expect(
		await BankItemModel.countDocuments({
			deleted: false,
			itemId: { $in: defs },
			locked: true,
		})
	).toBe(0);
	return (await InventoryItemModel.find({ itemId: { $in: defs } }).lean()).map(
		(row) => String(row.userId)
	);
};

describe("draw-giveaways", () => {
	test("armed at endsAt; queue + backstop + lock-less run draw the winner once", async () => {
		const host = await makeUser();
		const items = await makeStakeItems(host, [500, 250]);
		const defs = await defsOf(items);
		const g = await createGiveaway(host, {
			itemIds: items,
			durationSec: 3600,
			maxEntries: 0,
			message: "hi",
			title: "Test",
		});
		const entrant = await makeUser();
		await joinGiveaway(entrant, g.id);
		const rule = armRuleFor(
			drawGiveaways,
			GiveawayModel.collection.collectionName
		);

		// Armed for the exact end (plus the margin).
		await armRecords(rule, [oid(g.id)]);
		const endsAt = (await GiveawayModel.findById(g.id).lean())?.endsAt as Date;
		expect((await queueRows(drawGiveaways.name))[0]?.runAt).toEqual(
			new Date(endsAt.getTime() + DUE_MARGIN_MS)
		);

		// It ends now: re-armed for the new end, then everything fires.
		await GiveawayModel.updateOne(
			{ _id: g.id },
			{ $set: { endsAt: new Date(Date.now() - MINUTE) } }
		);
		await armRecords(rule, [oid(g.id)]);
		await fireTogether(drawGiveaways);

		const done = await GiveawayModel.findById(g.id).lean();
		expect(done?.status).toBe("ended");
		expect(String(done?.winnerId)).toBe(entrant.id);
		expect(await owners(defs)).toEqual([entrant.id, entrant.id]);
		expect(
			await NotificationModel.countDocuments({ recipientId: entrant.userId })
		).toBe(1);
		expect(await queueRows(drawGiveaways.name)).toHaveLength(0);
	});

	test("backstop alone still draws a giveaway nobody armed", async () => {
		const host = await makeUser();
		const items = await makeStakeItems(host, [300]);
		const defs = await defsOf(items);
		const g = await createGiveaway(host, {
			itemIds: items,
			durationSec: 3600,
			maxEntries: 0,
			message: "",
			title: "Unarmed",
		});
		await GiveawayModel.updateOne(
			{ _id: g.id },
			{ $set: { endsAt: new Date(Date.now() - MINUTE) } }
		);
		await fireTogether(drawGiveaways);
		const done = await GiveawayModel.findById(g.id).lean();
		expect(done?.returnedToHost).toBe(true);
		expect(await owners(defs)).toEqual([host.id]);
		expect(
			await NotificationModel.countDocuments({ recipientId: host.userId })
		).toBe(1);
	});
});

describe("draw-jackpot", () => {
	test("armed at drawAt after the 2nd deposit; drawn and paid once", async () => {
		const round = await ensureCurrentRound();
		const a = await makeUser();
		const b = await makeUser();
		const aItems = [await item(a, 600), await item(a, 400)];
		const bItems = [await item(b, 1000)];
		const defs = await defsOf([...aItems, ...bItems]);
		await depositToJackpot(a, round.round, aItems);
		const rule = armRuleFor(
			drawJackpot,
			JackpotModel.collection.collectionName
		);

		// One player: armed for the lone refund.
		await armRecords(rule, [round._id]);
		const lone = await JackpotModel.findById(round._id).lean();
		const loneAt = lone?.lastDepositAt ?? new Date(Number.NaN);
		expect((await queueRows(drawJackpot.name))[0]?.runAt).toEqual(
			new Date(loneAt.getTime() + JACKPOT_LONE_REFUND_MS + DUE_MARGIN_MS)
		);

		// Second player: re-armed for the draw.
		await depositToJackpot(b, round.round, bItems);
		await armRecords(rule, [round._id]);
		const two = await JackpotModel.findById(round._id).lean();
		const drawAt = two?.drawAt ?? new Date(Number.NaN);
		expect((await queueRows(drawJackpot.name))[0]?.runAt).toEqual(
			new Date(drawAt.getTime() + DUE_MARGIN_MS)
		);

		await JackpotModel.updateOne(
			{ _id: round._id },
			{ $set: { drawAt: new Date(Date.now() - MINUTE) } }
		);
		await armRecords(rule, [round._id]);
		await fireTogether(drawJackpot);

		const ended = await JackpotModel.findById(round._id).lean();
		expect(ended?.ended).toBe(true);
		expect(await JackpotModel.countDocuments({ ended: true })).toBe(1);
		const winner = String(ended?.winnerId);
		expect([a.id, b.id]).toContain(winner);
		// Every deposited item went to the winner's inventory except the house
		// cut, which the lottery now holds.
		const toWinner = await InventoryItemModel.find({
			itemId: { $in: defs },
			userId: winner,
		}).lean();
		const cut = await BankItemModel.find({
			deleted: false,
			itemId: { $in: defs },
			locked: true,
			"lockRef.refType": "Lottery",
		}).lean();
		expect(
			await InventoryItemModel.countDocuments({ itemId: { $in: defs } })
		).toBe(toWinner.length);
		expect(toWinner.length + cut.length).toBe(3);
		expect(cut.length).toBeLessThanOrEqual(1);
		// The next round exists once.
		expect(await JackpotModel.countDocuments({ ended: false })).toBe(1);
	});

	test("a lone deposit is refunded once at deposit + 24 h", async () => {
		const round = await ensureCurrentRound();
		const u = await makeUser();
		const items = [await item(u, 400), await item(u, 600)];
		const defs = await defsOf(items);
		await depositToJackpot(u, round.round, items);
		await JackpotModel.updateOne(
			{ _id: round._id },
			{
				$set: {
					lastDepositAt: new Date(Date.now() - JACKPOT_LONE_REFUND_MS - MINUTE),
				},
			}
		);
		await armRecords(
			armRuleFor(drawJackpot, JackpotModel.collection.collectionName),
			[round._id]
		);
		await fireTogether(drawJackpot);
		const jp = await JackpotModel.findById(round._id).lean();
		expect(jp?.ended).toBe(false);
		expect(jp?.participants).toHaveLength(0);
		expect(jp?.sum).toBe(0);
		expect(
			await JackpotItemModel.countDocuments({ jackpotId: round._id })
		).toBe(0);
		expect(await owners(defs)).toEqual([u.id, u.id]);
	});
});

describe("coinflip-expire-open", () => {
	test("armed at creation + expiry; the host gets the items back once", async () => {
		const host = await makeUser();
		const items = [await item(host, 100), await item(host, 200)];
		const defs = await defsOf(items);
		const flip = await createCoinflip(host, 1, items);
		const doc = await CoinflipModel.findOne({ number: flip.number }).lean();
		const createdAt = doc?.createdAt ?? new Date(Number.NaN);
		const rule = armRuleFor(
			expireCoinflips,
			CoinflipModel.collection.collectionName
		);
		await armRecords(rule, [doc?._id]);
		expect((await queueRows(expireCoinflips.name))[0]?.runAt).toEqual(
			new Date(createdAt.getTime() + COINFLIP_EXPIRY_MS + DUE_MARGIN_MS)
		);
		await CoinflipModel.updateOne(
			{ _id: doc?._id },
			{
				$set: { createdAt: new Date(Date.now() - COINFLIP_EXPIRY_MS - MINUTE) },
			}
		);
		await armRecords(rule, [doc?._id]);
		await fireTogether(expireCoinflips);
		expect(await CoinflipModel.exists({ _id: doc?._id })).toBeNull();
		expect(await owners(defs)).toEqual([host.id, host.id]);
		expect(await BankItemModel.countDocuments({ locked: true })).toBe(0);
	});
});
