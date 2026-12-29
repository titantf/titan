// "Send gift" on a present (#1778): it is the other player's at once, once
// however often it is asked for, with a notification and one history entry
// that names both. The receiver's gift setting and blocks count, and nobody
// but the wrapper, while they still have it, learns what is inside.
import { afterEach, describe, expect, test } from "bun:test";
import { PRESENT_NAME } from "@hype/contracts/gift-wrap";
import {
	BlockModel,
	FollowModel,
	InventoryItemModel,
	ItemHistoryModel,
	LoadoutSlotModel,
	NotificationModel,
	StoreItemModel,
} from "@hype/db";

import { registerEmailEnqueue } from "../email/queue";
import { settleEmailTriggers } from "../email/triggers";
import type { EnqueueEmailInput } from "../email/types";
import { setGiftSetting } from "../market/gift-partner";
import { sendCheck, sendPresent } from "./gift-send";
import { giftWrapState, unwrapItem, wrapItem } from "./gift-wrap";
import { ensureGiftWrapItem, GIFT_WRAP_ID } from "./gift-wrap-item";
import {
	giveCopy,
	makePlayer,
	makeStoreItem,
	type Player,
	setupHistoryDb,
} from "./history-test-helpers";
import { inspectItem, listInventory } from "./queries";

setupHistoryDb();

/** A tradable hat of `player`, and a Gift Wrap to wrap it with. */
async function hatAndWrap(player: Player) {
	await ensureGiftWrapItem();
	const paper = await StoreItemModel.findOne({ legacyId: GIFT_WRAP_ID }).lean();
	if (!paper) {
		throw new Error("no Gift Wrap in the catalog");
	}
	await giveCopy(player, paper._id);
	const hat = await makeStoreItem({ name: "Party Hat", type: "Trail" });
	await StoreItemModel.updateOne(
		{ _id: hat._id },
		{ $set: { isTradable: true } }
	);
	return { hat, ...(await giveCopy(player, hat._id)) };
}

/** A wrapped hat of Dana, and Kim, who takes gifts from anyone. */
async function present() {
	const dana = await makePlayer("Dana");
	const kim = await makePlayer("Kim");
	await setGiftSetting(kim.userId, true);
	const copy = await hatAndWrap(dana);
	await wrapItem(dana, copy.id);
	return { dana, kim, ...copy };
}

const codeOf = (call: Promise<unknown>): Promise<string> =>
	call.then(
		() => "done",
		(error: { code?: string }) => error.code ?? String(error)
	);

const ownerOf = async (id: string) =>
	String((await InventoryItemModel.findById(id).lean())?.userId);

const seenBy = async (id: string, player: Player) =>
	(await inspectItem(id, { id: String(player.userId) }))?.item;

const listed = async (owner: Player, by: Player, search = "") =>
	(
		await listInventory(
			owner.userId,
			{ limit: 20, mode: "inspect", order: 3, page: 1, search } as never,
			{ id: String(by.userId) }
		)
	).items.map(({ name }) => name);

afterEach(() => registerEmailEnqueue(null));

describe("a present sent as a gift", () => {
	test("the receiver gets one gift email that does not say what is inside", async () => {
		const mails: EnqueueEmailInput[] = [];
		registerEmailEnqueue((input) => {
			mails.push(input);
			return Promise.reject(new Error("not sent in this test"));
		});
		const { dana, id, kim } = await present();
		await sendPresent(dana, id, kim.userId);
		// The second try sends nothing, so it mails nothing.
		expect(await codeOf(sendPresent(dana, id, kim.userId))).toBe(
			"ITEM_NOT_FOUND"
		);
		await settleEmailTriggers();
		const notice = await NotificationModel.findOne({
			recipientId: kim.userId,
			type: "gift.received",
		}).lean();
		expect(mails).toHaveLength(1);
		expect(mails[0]).toMatchObject({
			data: { fromName: "Dana", items: [PRESENT_NAME] },
			idempotencyKey: `gift-received:${String(notice?._id)}`,
			kind: "gift-received",
			userId: String(kim.userId),
		});
		expect(JSON.stringify(mails)).not.toContain("Party Hat");
	});

	test("is theirs at once, and they are told who it is from", async () => {
		const { dana, id, kim, serial } = await present();
		expect(await sendCheck(dana, id, kim.userId)).toEqual({ blocked: null });
		await sendPresent(dana, id, kim.userId);
		expect(await ownerOf(id)).toBe(String(kim.userId));

		const notices = await NotificationModel.find({
			recipientId: kim.userId,
			type: "gift.received",
		}).lean();
		expect(notices).toHaveLength(1);
		expect(notices[0]).toMatchObject({
			payload: { href: `/inventory/me?inspect=${id}` },
			title: "You have a present from Dana",
		});
		expect(JSON.stringify(notices)).not.toContain("Party Hat");

		const moves = await ItemHistoryModel.find({
			serial,
			via: "giftwrap",
		}).lean();
		expect(moves).toHaveLength(1);
		expect(String(moves[0]?.fromUserId)).toBe(String(dana.userId));
		expect(String(moves[0]?.toUserId)).toBe(String(kim.userId));

		await unwrapItem(kim, id);
		expect(await seenBy(id, kim)).toMatchObject({
			gift: { giver: { name: "Dana" }, via: "gift_wrap" },
			name: "Party Hat",
		});
	});

	test("sent twice at the same moment, it goes to one player once", async () => {
		const { dana, id, kim } = await present();
		const lee = await makePlayer("Lee");
		await setGiftSetting(lee.userId, true);
		const codes = await Promise.all([
			codeOf(sendPresent(dana, id, kim.userId)),
			codeOf(sendPresent(dana, id, lee.userId)),
		]);
		expect(codes.filter((code) => code === "done")).toHaveLength(1);
		expect(
			await NotificationModel.countDocuments({ type: "gift.received" })
		).toBe(1);
		expect(await codeOf(sendPresent(dana, id, kim.userId))).toBe(
			"ITEM_NOT_FOUND"
		);
	});

	test("what is inside is the wrapper's to see only while they have it", async () => {
		const { dana, id, kim } = await present();
		expect((await seenBy(id, dana))?.name).toBe("Party Hat");
		expect((await seenBy(id, kim))?.name).toBe(PRESENT_NAME);
		expect(await listed(dana, dana, "party")).toEqual(["Party Hat"]);

		await sendPresent(dana, id, kim.userId);
		for (const player of [dana, kim]) {
			// biome-ignore lint/performance/noAwaitInLoops: one viewer after the other
			const seen = await inspectItem(id, { id: String(player.userId) });
			expect(seen?.item.name).toBe(PRESENT_NAME);
			expect(seen?.item.wrap?.self).toBe(false);
			expect(JSON.stringify(seen)).not.toContain("Party Hat");
			expect(await listed(kim, player)).toEqual([PRESENT_NAME]);
			expect(await listed(kim, player, "party")).toEqual([]);
		}
	});
});

describe("who can get one", () => {
	test("only friends, unless they take gifts from anyone", async () => {
		const { dana, id, kim } = await present();
		await setGiftSetting(kim.userId, false);
		expect((await sendCheck(dana, id, kim.userId)).blocked).toBe(
			"Kim only takes gifts from friends."
		);
		expect(await codeOf(sendPresent(dana, id, kim.userId))).toBe(
			"GIFTS_CLOSED"
		);
		await FollowModel.create([
			{ followeeId: kim.userId, followerId: dana.userId },
			{ followeeId: dana.userId, followerId: kim.userId },
		]);
		expect(await codeOf(sendPresent(dana, id, kim.userId))).toBe("done");
	});

	test("nobody while the item is on hold (#483), then the same present goes", async () => {
		const { dana, id, kim } = await present();
		const until = (heldUntil: Date) =>
			InventoryItemModel.updateOne({ _id: id }, { $set: { heldUntil } });
		await until(new Date(Date.now() + 60_000));
		expect((await sendCheck(dana, id, kim.userId)).blocked).toContain(
			"On hold until"
		);
		expect(await codeOf(sendPresent(dana, id, kim.userId))).toBe(
			"ITEM_ON_HOLD"
		);
		expect(await ownerOf(id)).toBe(String(dana.userId));
		await until(new Date());
		expect(await codeOf(sendPresent(dana, id, kim.userId))).toBe("done");
	});

	test("not a favourited one, and who got it learns how to send it on", async () => {
		const { dana, hat, id, kim } = await present();
		await setGiftSetting(dana.userId, true);
		await sendPresent(dana, id, kim.userId);
		const favourite = (on: boolean) =>
			InventoryItemModel.updateOne({ _id: id }, { $set: { favourite: on } });
		const reason = async () => (await sendCheck(kim, id, dana.userId)).blocked;
		await favourite(true);
		expect(await reason()).toContain("Unfavourite it first");
		// A reason that is about the item inside stays the wrapper's.
		const giftable = (isGiftable: boolean) =>
			StoreItemModel.updateOne({ _id: hat._id }, { $set: { isGiftable } });
		await giftable(false);
		expect(await reason()).toBe(
			"This present cannot be given to another player."
		);
		await giftable(true);
		await favourite(false);
		expect(await codeOf(sendPresent(kim, id, dana.userId))).toBe("done");
	});

	test("not a blocked player, not yourself, and only a present", async () => {
		const { dana, id, kim } = await present();
		expect(await codeOf(sendPresent(dana, id, dana.userId))).toBe("SELF");
		expect(await codeOf(sendPresent(kim, id, dana.userId))).toBe(
			"ITEM_NOT_FOUND"
		);
		await BlockModel.create({ blockedId: dana.userId, blockerId: kim.userId });
		expect(await codeOf(sendPresent(dana, id, kim.userId))).toBe("BLOCKED");
		expect(await ownerOf(id)).toBe(String(dana.userId));
		await BlockModel.deleteMany({});
		await unwrapItem(dana, id);
		expect(await codeOf(sendPresent(dana, id, kim.userId))).toBe("NOT_WRAPPED");
		expect(await NotificationModel.countDocuments({})).toBe(0);
	});
});

test("a worn item is unequipped before it is wrapped, another copy of it is free (#1899)", async () => {
	const dana = await makePlayer("Dana");
	const { hat, id } = await hatAndWrap(dana);
	const blocked = async (copy: string) =>
		(await giftWrapState(dana, copy, null)).blocked;
	expect(await blocked(id)).toBeNull();
	await LoadoutSlotModel.create({
		itemId: hat._id,
		preset: 0,
		slot: 5,
		steamId: dana.steamId,
		userId: dana.userId,
	});
	expect(await blocked(id)).toContain("Unequip it first");
	expect(await codeOf(wrapItem(dana, id))).toBe("NOT_WRAPPABLE");
	const another = await giveCopy(dana, hat._id);
	expect(await blocked(another.id)).toBeNull();
	expect(await blocked(id)).toContain("Unequip it first");
	await LoadoutSlotModel.deleteMany({ userId: dana.userId });
	expect(await codeOf(wrapItem(dana, id))).toBe("done");
});
