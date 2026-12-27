// The birthday job and returns: "It's X's birthday" reaches each settled
// friend once at the start of the birthday (time zones, 29 February, repeat
// runs), and a wrapped gift goes back to its sender when the receiver's
// account is gone or staff return it. The year's hat is the birthday email
// job's (../email/birthdays.ts), never given twice from here.
import { beforeEach, describe, expect, spyOn, test } from "bun:test";

import {
	BirthdayAlertModel,
	BirthdayGiftModel,
	FlairUnlockModel,
	FollowModel,
	ItemHistoryModel,
	NotificationModel,
	ServerLogModel,
	UserModel,
} from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { warnedBy } from "../../testing/warned";
import { runBirthdayAlerts } from "./alerts";
import { openGift } from "./open";
import { returnOrphanedGifts, staffReturnGift } from "./returns";
import { sendGift } from "./send";
import {
	ban,
	befriend,
	birthdayPair,
	codeOf,
	give,
	inventoryOf,
	makeItem,
	makePlayer,
	oid,
	setupGiftDb,
} from "./test-helpers";

setupGiftDb();
beforeEach(() => clearTestDatabase());

const utc = (y: number, m: number, d: number, h = 0, min = 0) =>
	new Date(Date.UTC(y, m - 1, d, h, min));

const alertsFor = (player: { userId: string }) =>
	NotificationModel.find({
		recipientId: player.userId,
		type: "birthday.alert",
	}).lean();

describe("birthday alerts", () => {
	test("each settled friend once, at the birthday's own midnight", async () => {
		const now = utc(2026, 6, 14, 15);
		// 15 June in Tokyo (UTC+9) starts at 14 June 15:00 UTC.
		const kid = await makePlayer({
			birthday: { day: 15, month: 6 },
			name: "Kid",
			timezone: "Asia/Tokyo",
		});
		const friend = await makePlayer();
		const fresh = await makePlayer();
		const fan = await makePlayer();
		await befriend(kid, friend, 10, now);
		await befriend(kid, fresh, 1, now);
		await befriend(fan, kid, 10, now);
		// One-way follow back removed: a fan is not a friend.
		await FollowModel.deleteOne({
			followeeId: oid(fan),
			followerId: oid(kid),
		});

		const before = await runBirthdayAlerts(utc(2026, 6, 14, 14, 59));
		expect(before.told).toBe(0);
		const first = await runBirthdayAlerts(now);
		expect(first).toMatchObject({ birthdays: 1, failed: 0, told: 1 });
		const [alert] = await alertsFor(friend);
		const payload = (alert?.payload ?? {}) as { href?: string };
		expect(alert?.title).toBe("It's Kid's birthday");
		expect(payload.href).toBe(`/inventory/gift?to=${kid.steamId}`);
		expect(await alertsFor(fresh)).toHaveLength(0);
		expect(await alertsFor(fan)).toHaveLength(0);
		// Later runs the same birthday tell nobody again.
		expect((await runBirthdayAlerts(utc(2026, 6, 15, 3))).told).toBe(0);
		expect(await alertsFor(friend)).toHaveLength(1);
		// The hat is the email job's: this run gives none.
		expect(
			await FlairUnlockModel.countDocuments({ steamId: kid.steamId })
		).toBe(0);
	});

	test("a birthday that fails is counted, logged with its reason, and tried again", async () => {
		const now = utc(2026, 6, 15, 1);
		const kid = await makePlayer({ birthday: { day: 15, month: 6 } });
		const friend = await makePlayer();
		await befriend(kid, friend, 10, now);
		const spy = spyOn(BirthdayAlertModel, "insertMany").mockImplementationOnce(
			(() => Promise.reject(new Error("no primary"))) as never
		);
		const { events, result } = await warnedBy("birthday.alert_failed", () =>
			runBirthdayAlerts(now)
		);
		spy.mockRestore();
		expect(result).toMatchObject({ failed: 1, told: 0 });
		expect(events).toMatchObject([
			{ error: { message: "no primary" }, userId: kid.userId },
		]);
		expect(await alertsFor(friend)).toHaveLength(0);
		expect(await runBirthdayAlerts(now)).toMatchObject({ failed: 0, told: 1 });
	});

	test("29 February is celebrated on 28 February in common years", async () => {
		const now = utc(2027, 2, 28, 1);
		const leap = await makePlayer({ birthday: { day: 29, month: 2 } });
		const friend = await makePlayer();
		await befriend(leap, friend, 10, now);
		expect((await runBirthdayAlerts(utc(2027, 2, 27, 23))).told).toBe(0);
		expect((await runBirthdayAlerts(now)).told).toBe(1);
		expect((await runBirthdayAlerts(utc(2027, 3, 1, 1))).told).toBe(0);
	});

	test("no alert for a private profile, a banned player or no birthday", async () => {
		const now = utc(2026, 6, 15, 1);
		const hidden = await makePlayer({
			birthday: { day: 15, month: 6 },
			privateProfile: true,
		});
		const banned = await makePlayer({ birthday: { day: 15, month: 6 } });
		const none = await makePlayer();
		const friend = await makePlayer();
		for (const p of [hidden, banned, none]) {
			// biome-ignore lint/performance/noAwaitInLoops: fixtures one after another
			await befriend(p, friend, 10, now);
		}
		await ban(banned);
		const result = await runBirthdayAlerts(now);
		expect(result.told).toBe(0);
		expect(await alertsFor(friend)).toHaveLength(0);
		// The private birthday counts (nobody is told); the banned one cannot
		// receive a gift, so it is not a birthday to celebrate here.
		expect(result.birthdays).toBe(1);
	});
});

describe("returns", () => {
	const NOW = utc(2026, 6, 15, 12);

	test("receiver's account gone: the items go back to the sender", async () => {
		const { receiver, sender } = await birthdayPair(NOW);
		const ids = await give(sender, await makeItem(), 2);
		const items = await sendGift(
			sender,
			{ items: ids, to: receiver.steamId, wrap: "stripes" },
			NOW
		);
		const other = await makePlayer({ birthday: { day: 15, month: 6 } });
		await befriend(sender, other, 10, NOW);
		const more = await give(sender, await makeItem());
		await sendGift(
			sender,
			{ items: more, to: other.steamId, wrap: "confetti" },
			NOW
		);
		expect(await inventoryOf(sender)).toEqual([]);
		// Nothing to return while both accounts exist.
		expect(await returnOrphanedGifts(NOW)).toEqual({ failed: 0, returned: 0 });
		await UserModel.deleteMany({ _id: { $in: [oid(receiver), oid(other)] } });
		expect(await returnOrphanedGifts(NOW)).toEqual({ failed: 0, returned: 2 });
		expect(await inventoryOf(sender)).toEqual([...ids, ...more].sort());
		const gift = await BirthdayGiftModel.findById(items.id).lean();
		expect(gift?.state).toBe("returned");
		expect(gift?.returnedReason).toBe("account_gone");
		expect(await ItemHistoryModel.countDocuments({ event: "unlocked" })).toBe(
			3
		);
		// A second sweep finds nothing.
		expect(await returnOrphanedGifts(NOW)).toEqual({ failed: 0, returned: 0 });
	});

	test("staff return a wrapped gift, never an opened one", async () => {
		const { receiver, sender } = await birthdayPair(NOW);
		const staff = await makePlayer({ name: "Mod" });
		const actor = { id: staff.userId, name: "Mod", steamId: staff.steamId };
		const ids = await give(sender, await makeItem());
		const sent = await sendGift(
			sender,
			{ items: ids, to: receiver.steamId, wrap: "kraft" },
			NOW
		);
		await staffReturnGift(actor, sent.id, "sent by mistake", NOW);
		expect(await inventoryOf(sender)).toEqual(ids);
		expect(await codeOf(() => openGift(receiver, sent.id, NOW))).toBe(
			"GIFT_RETURNED"
		);
		expect(
			await codeOf(() => staffReturnGift(actor, sent.id, "again", NOW))
		).toBe("NOT_WRAPPED");
		expect(await ServerLogModel.countDocuments()).toBe(1);
		const other = await makePlayer({ birthday: { day: 15, month: 6 } });
		await befriend(sender, other, 10, NOW);
		const kept = await give(sender, await makeItem());
		const second = await sendGift(
			sender,
			{ items: kept, to: other.steamId, wrap: "party" },
			NOW
		);
		await openGift(other, second.id, NOW);
		expect(
			await codeOf(() => staffReturnGift(actor, second.id, "too late", NOW))
		).toBe("NOT_WRAPPED");
		expect(await inventoryOf(other)).toEqual(kept);
	});
});
