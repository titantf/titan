// Birthday gifts: sending and opening items, every refusal of who may give
// to whom and what may be given (the trade transfer check included), and
// that no item is ever copied or lost (double and concurrent opens, racing
// sends, a refused unwrap).
import { beforeEach, describe, expect, test } from "bun:test";

import {
	BirthdayGiftModel,
	FoundEntryModel,
	ItemHistoryModel,
	NotificationModel,
} from "@hype/db";
import { clearTestDatabase } from "../../testing/db";
import { openGift } from "./open";
import { type SendGiftInput, sendGift } from "./send";
import {
	at,
	ban,
	befriend,
	birthdayPair,
	census,
	codeOf,
	give,
	inventoryOf,
	makeItem,
	makePlayer,
	setupGiftDb,
	type TestPlayer,
} from "./test-helpers";
import { listGifts } from "./views";

setupGiftDb();
beforeEach(() => clearTestDatabase());

const NOW = at(6, 15);

const itemsGift = (to: TestPlayer, items: string[]): SendGiftInput => ({
	items,
	note: "Happy birthday!",
	to: to.steamId,
	wrap: "party",
});

/** A one-item gift of a fresh copy the sender is given first. */
const oneItem = async (
	from: TestPlayer,
	to: TestPlayer
): Promise<SendGiftInput> => ({
	items: await give(from, await makeItem()),
	to: to.steamId,
	wrap: "kraft",
});

describe("items", () => {
	test("send takes the copies at once, open hands them over once", async () => {
		const { receiver, sender } = await birthdayPair(NOW);
		const ids = await give(sender, await makeItem(), 2);
		const before = await census();
		const sent = await sendGift(sender, itemsGift(receiver, ids), NOW);
		expect(sent.state).toBe("wrapped");
		expect(sent.contents?.items.map((i) => i.id).sort()).toEqual(
			[...ids].sort()
		);
		expect(await inventoryOf(sender)).toEqual([]);
		expect((await census()).size).toBe(before.size);
		const notices = await NotificationModel.find({
			recipientId: receiver.userId,
		}).lean();
		expect(notices.map((n) => n.type)).toEqual(["birthday.gift_received"]);
		expect(notices[0]?.title).toBe("You have a present from Pal");

		const opened = await openGift(receiver, sent.id, at(6, 20));
		expect(opened.state).toBe("opened");
		expect(opened.contents?.items).toHaveLength(2);
		expect(await inventoryOf(receiver)).toEqual([...ids].sort());
		expect((await census()).size).toBe(before.size);
		// Item history: locked into the gift, then traded to the receiver
		// (the fixture rows are adopted with a "created" event first).
		const events = await ItemHistoryModel.find({
			event: { $in: ["locked", "traded"] },
		}).lean();
		expect(events.map((e) => e.event).sort()).toEqual([
			"locked",
			"locked",
			"traded",
			"traded",
		]);
		// Found inbox: a gift from the sender, already seen (they watched it).
		const found = await FoundEntryModel.find({
			userId: receiver.userId,
		}).lean();
		expect(found).toHaveLength(2);
		expect(found.every((f) => f.method === "gift" && f.seenAt)).toBe(true);
		expect(found[0]?.from?.name).toBe("Pal");
		const senderNotices = await NotificationModel.find({
			recipientId: sender.userId,
		}).lean();
		expect(senderNotices.map((n) => n.type)).toEqual(["birthday.gift_opened"]);
	});

	test("opening twice, or twice at once, gives the items once", async () => {
		const { receiver, sender } = await birthdayPair(NOW);
		const ids = await give(sender, await makeItem(), 3);
		const sent = await sendGift(sender, itemsGift(receiver, ids), NOW);
		const results = await Promise.allSettled([
			openGift(receiver, sent.id, NOW),
			openGift(receiver, sent.id, NOW),
			openGift(receiver, sent.id, NOW),
		]);
		expect(results.every((r) => r.status === "fulfilled")).toBe(true);
		const again = await openGift(receiver, sent.id, NOW);
		expect(again.state).toBe("opened");
		expect(await inventoryOf(receiver)).toEqual([...ids].sort());
		expect((await census()).size).toBe(3);
		expect(await ItemHistoryModel.countDocuments({ event: "traded" })).toBe(3);
		expect(
			await NotificationModel.countDocuments({ type: "birthday.gift_opened" })
		).toBe(1);
	});

	test("only the receiver can open it", async () => {
		const { receiver, sender } = await birthdayPair(NOW);
		const ids = await give(sender, await makeItem());
		const sent = await sendGift(sender, itemsGift(receiver, ids), NOW);
		const stranger = await makePlayer();
		expect(await codeOf(() => openGift(stranger, sent.id, NOW))).toBe(
			"GIFT_NOT_FOUND"
		);
		expect(await codeOf(() => openGift(sender, sent.id, NOW))).toBe(
			"GIFT_NOT_FOUND"
		);
		expect(await inventoryOf(receiver)).toEqual([]);
	});

	test("refuses favourited, equipped, not owned and currency stand-ins", async () => {
		const { receiver, sender } = await birthdayPair(NOW);
		const trail = await makeItem();
		const [fav] = await give(sender, trail, 1, { favourite: true });
		const [equipped] = await give(sender, trail, 1, { loadoutSlot: 2 });
		const other = await makePlayer();
		const [theirs] = await give(other, trail);
		const [card] = await give(sender, await makeItem({ fn: "Item_Gift10" }));
		const [pack] = await give(sender, await makeItem({ fn: "Item_EXPPack5" }));
		const [plus] = await give(sender, await makeItem({ fn: "Item_GiftPlus" }));
		const [refund] = await give(sender, await makeItem({ fn: "Item_Refund" }));
		const [flair] = await give(sender, await makeItem({ type: "Flair" }));
		const [ok] = await give(sender, trail);
		const send = (id: string) =>
			codeOf(() =>
				sendGift(sender, itemsGift(receiver, [ok as string, id]), NOW)
			);
		expect(await send(fav as string)).toBe("ITEM_LOCKED");
		expect(await send(equipped as string)).toBe("ITEM_LOCKED");
		expect(await send(theirs as string)).toBe("ITEM_UNAVAILABLE");
		for (const id of [card, pack, plus, refund, flair]) {
			// biome-ignore lint/performance/noAwaitInLoops: one refusal after another
			expect(await send(id as string)).toBe("ITEM_NOT_GIFTABLE");
		}
		expect(await BirthdayGiftModel.countDocuments()).toBe(0);
		expect(await inventoryOf(sender)).toHaveLength(8);
	});

	test("1 to 10 items", async () => {
		const { receiver, sender } = await birthdayPair(NOW);
		const ids = await give(sender, await makeItem(), 11);
		expect(
			await codeOf(() => sendGift(sender, itemsGift(receiver, ids), NOW))
		).toBe("GIFT_SIZE");
		expect(
			await codeOf(() => sendGift(sender, itemsGift(receiver, []), NOW))
		).toBe("GIFT_SIZE");
	});
});

describe("what the receiver sees", () => {
	test("no contents while wrapped, the items once unwrapped", async () => {
		const { receiver, sender } = await birthdayPair(NOW);
		const sent = await sendGift(sender, await oneItem(sender, receiver), NOW);
		const received = await listGifts(receiver.userId, "received", {
			limit: 10,
		});
		expect(received.items[0]?.id).toBe(sent.id);
		expect(received.items[0]?.state).toBe("wrapped");
		expect(received.items[0]?.contents).toBeNull();
		const mine = await listGifts(sender.userId, "sent", { limit: 10 });
		expect(mine.items[0]?.contents?.items).toHaveLength(1);
		await openGift(receiver, sent.id, NOW);
		const after = await listGifts(receiver.userId, "received", { limit: 10 });
		expect(after.items[0]?.contents?.items).toHaveLength(1);
	});
});

describe("who may give to whom", () => {
	test("not friends, friends under 3 days, yourself", async () => {
		const receiver = await makePlayer({ birthday: { day: 15, month: 6 } });
		const sender = await makePlayer();
		const gift = async (now = NOW) => {
			const input = await oneItem(sender, receiver);
			return codeOf(() => sendGift(sender, input, now));
		};
		expect(await gift()).toBe("NOT_FRIENDS");
		await befriend(sender, receiver, 2.9, NOW);
		expect(await gift()).toBe("FRIEND_TOO_NEW");
		const self = await oneItem(receiver, receiver);
		expect(await codeOf(() => sendGift(receiver, self, NOW))).toBe("SELF");
		expect(await gift(at(6, 16, 12))).toBe("OK");
	});

	test("no birthday on file, private profile, outside the window", async () => {
		const sender = await makePlayer();
		const none = await makePlayer();
		const hidden = await makePlayer({
			birthday: { day: 15, month: 6 },
			privateProfile: true,
		});
		const later = await makePlayer({ birthday: { day: 1, month: 6 } });
		for (const p of [none, hidden, later]) {
			// biome-ignore lint/performance/noAwaitInLoops: fixtures one after another
			await befriend(sender, p, 30, NOW);
		}
		const to = async (p: TestPlayer, now = NOW) => {
			const input = await oneItem(sender, p);
			return codeOf(() => sendGift(sender, input, now));
		};
		expect(await to(none)).toBe("NO_BIRTHDAY");
		expect(await to(hidden)).toBe("PRIVATE_PROFILE");
		// 1 June + 7 days = 8 June is the last day.
		expect(await to(later)).toBe("NOT_BIRTHDAY");
		expect(await to(later, at(5, 31, 23, 59))).toBe("NOT_BIRTHDAY");
		expect(await to(later, at(6, 8, 23, 59))).toBe("OK");
	});

	test("the window opens at the receiver's own midnight", async () => {
		const sender = await makePlayer();
		// Tokyo is UTC+9: 15 June starts at 14 June 15:00 UTC.
		const tokyo = await makePlayer({
			birthday: { day: 15, month: 6 },
			timezone: "Asia/Tokyo",
		});
		await befriend(sender, tokyo, 10, NOW);
		const to = async (now: Date) => {
			const input = await oneItem(sender, tokyo);
			return codeOf(() => sendGift(sender, input, now));
		};
		expect(await to(at(6, 14, 14, 59))).toBe("NOT_BIRTHDAY");
		expect(await to(at(6, 14, 15, 0))).toBe("OK");
	});

	test("one gift per friend per birthday, also when two race", async () => {
		const { receiver, sender } = await birthdayPair(NOW);
		const [a, b, c] = await Promise.all([
			oneItem(sender, receiver),
			oneItem(sender, receiver),
			oneItem(sender, receiver),
		]);
		const results = await Promise.allSettled([
			sendGift(sender, a, NOW),
			sendGift(sender, b, NOW),
		]);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await codeOf(() => sendGift(sender, c, NOW))).toBe("ALREADY_SENT");
		expect(await BirthdayGiftModel.countDocuments()).toBe(1);
		// The refused sends took nothing: two of the three copies stay.
		expect(await inventoryOf(sender)).toHaveLength(2);
		expect((await census()).size).toBe(3);
	});
});

describe("the trade transfer check", () => {
	test("a banned receiver is refused on send; the items stay", async () => {
		const { receiver, sender } = await birthdayPair(NOW);
		await ban(receiver);
		const input = await oneItem(sender, receiver);
		expect(await codeOf(() => sendGift(sender, input, NOW))).toBe(
			"PARTNER_BANNED"
		);
		expect(await inventoryOf(sender)).toEqual([...input.items].sort());
		expect(await BirthdayGiftModel.countDocuments()).toBe(0);
		expect(
			await NotificationModel.countDocuments({ recipientId: receiver.userId })
		).toBe(0);
	});

	test("a banned sender cannot send", async () => {
		const { receiver, sender } = await birthdayPair(NOW);
		await ban(sender);
		const input = await oneItem(sender, receiver);
		expect(await codeOf(() => sendGift(sender, input, NOW))).toBe("BANNED");
		expect(await inventoryOf(sender)).toEqual([...input.items].sort());
	});

	test("a ban after the send keeps the present wrapped; nothing moves", async () => {
		const { receiver, sender } = await birthdayPair(NOW);
		const input = await oneItem(sender, receiver);
		const sent = await sendGift(sender, input, NOW);
		const before = await census();

		await ban(sender);
		expect(await codeOf(() => openGift(receiver, sent.id, NOW))).toBe(
			"PARTNER_BANNED"
		);
		expect((await BirthdayGiftModel.findById(sent.id).lean())?.state).toBe(
			"wrapped"
		);
		expect(await inventoryOf(receiver)).toEqual([]);
		expect(await census()).toEqual(before);
		expect(await ItemHistoryModel.countDocuments({ event: "traded" })).toBe(0);

		const { receiver: kid, sender: pal } = await birthdayPair(NOW);
		const second = await sendGift(pal, await oneItem(pal, kid), NOW);
		await ban(kid);
		expect(await codeOf(() => openGift(kid, second.id, NOW))).toBe("BANNED");
		expect(await inventoryOf(kid)).toEqual([]);
		expect(
			await NotificationModel.countDocuments({ type: "birthday.gift_opened" })
		).toBe(0);
	});
});
