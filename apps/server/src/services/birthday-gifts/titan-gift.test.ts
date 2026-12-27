// The yearly birthday gift from titan.tf (#222): one voucher per player and
// year, whatever is repeated or changed, and only that player can use it.
import { beforeEach, describe, expect, spyOn, test } from "bun:test";

import type { BirthdayVoucherInput } from "@hype/contracts/birthday-voucher";
import {
	BIRTHDAY_VOUCHER_DEFAULT,
	BIRTHDAY_VOUCHER_WAIT_DAYS,
} from "@hype/contracts/birthday-voucher-limits";
import {
	BirthdayVoucherClaimModel,
	NotificationModel,
	ProfileModel,
	ServerLogModel,
	UserModel,
	VoucherModel,
} from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { warnedBy } from "../../testing/warned";
import {
	getBirthdayVoucher,
	saveBirthdayVoucher,
} from "../commerce/birthday-voucher";
import { addToCart, checkoutCart, getCart } from "../commerce/cart";
import { makeItem } from "../commerce/test-helpers";
import { myVouchers, setCartVoucher } from "../commerce/vouchers";
import { listVouchers } from "../commerce/vouchers-admin";
import {
	ban,
	makePlayer,
	oid,
	setupGiftDb,
	type TestPlayer,
} from "./test-helpers";
import { giveTitanGift, runTitanGifts } from "./titan-gift";

setupGiftDb();
beforeEach(() => clearTestDatabase());

const DAY_MS = 86_400_000;
const LONG_AGO = new Date("2020-02-01T00:00:00Z");
const staff = { id: "a".repeat(24), name: "Staff" };

const utc = (y: number, m: number, d: number, h = 0, min = 0) =>
	new Date(Date.UTC(y, m - 1, d, h, min));
const daysBefore = (now: Date, days: number) =>
	new Date(now.getTime() - days * DAY_MS);

const setBirthday = (
	player: TestPlayer,
	month: number,
	day: number,
	setAt = LONG_AGO
) =>
	ProfileModel.updateOne(
		{ userId: player.userId },
		{ $set: { birthday: { day, month, setAt } } }
	);

/** A player with an old account who saved this birthday long ago. */
async function celebrant(month: number, day: number, timezone?: string) {
	const player = await makePlayer({ timezone });
	await setBirthday(player, month, day);
	return player;
}

const vouchersOf = (player: TestPlayer) =>
	VoucherModel.find({ userId: player.userId }).sort({ _id: 1 }).lean();
const noticesOf = (player: TestPlayer) =>
	NotificationModel.find({
		recipientId: player.userId,
		type: "birthday.titan_gift",
	}).lean();

const save = (fields: Partial<BirthdayVoucherInput>) =>
	saveBirthdayVoucher(
		{ ...BIRTHDAY_VOUCHER_DEFAULT, reason: "Test", ...fields },
		staff
	);

describe("the birthday gift from titan.tf", () => {
	test("one voucher and one notification, from the player's own midnight", async () => {
		// 15 June in Tokyo (UTC+9) starts at 14 June 15:00 UTC.
		const player = await celebrant(6, 15, "Asia/Tokyo");
		await celebrant(6, 20);
		expect(await runTitanGifts(utc(2026, 6, 14, 14, 59))).toEqual({
			failed: 0,
			given: 0,
		});
		const now = utc(2026, 6, 14, 15);
		expect(await runTitanGifts(now)).toEqual({ failed: 0, given: 1 });
		const [voucher] = await vouchersOf(player);
		expect(voucher).toMatchObject({
			code: "",
			itemId: null,
			kind: "fixed",
			used: 0,
			uses: 1,
			value: 100,
		});
		expect(voucher?.expiresAt).toEqual(utc(2026, 7, 14, 15));
		const [notice] = await noticesOf(player);
		expect(notice).toMatchObject({
			category: "items",
			payload: { href: "/cart" },
			title: "Happy birthday from titan.tf",
		});
		expect(notice?.message).toContain("$1.00 off");
		// The other runs of the day find nothing to do.
		expect((await runTitanGifts(utc(2026, 6, 15, 9))).given).toBe(0);
		expect(await VoucherModel.countDocuments()).toBe(1);
		expect(await noticesOf(player)).toHaveLength(1);
	});

	test("again the next year", async () => {
		const player = await celebrant(6, 15);
		for (const year of [2026, 2027, 2028]) {
			// biome-ignore lint/performance/noAwaitInLoops: one year after the other
			expect((await runTitanGifts(utc(year, 6, 15, 8))).given).toBe(1);
		}
		expect(await vouchersOf(player)).toHaveLength(3);
		expect(await BirthdayVoucherClaimModel.countDocuments()).toBe(1);
	});

	test("two servers at once give one", async () => {
		const player = await celebrant(6, 15);
		const now = utc(2026, 6, 15, 8);
		const runs = await Promise.all(
			Array.from({ length: 4 }, () => runTitanGifts(now))
		);
		expect(runs.reduce((sum, { given }) => sum + given, 0)).toBe(1);
		expect(runs.every(({ failed }) => failed === 0)).toBe(true);
		expect(await vouchersOf(player)).toHaveLength(1);
		expect(await noticesOf(player)).toHaveLength(1);
	});

	test("a retry after the gift was saved adds nothing", async () => {
		const player = await celebrant(6, 15);
		const due = { userId: oid(player), year: 2026 };
		const now = utc(2026, 6, 15, 8);
		expect(await giveTitanGift(due, BIRTHDAY_VOUCHER_DEFAULT, now)).toBe(true);
		expect(await giveTitanGift(due, BIRTHDAY_VOUCHER_DEFAULT, now)).toBe(false);
		expect(await vouchersOf(player)).toHaveLength(1);
		expect(await noticesOf(player)).toHaveLength(1);
	});

	test("a gift that failed leaves nothing behind, and the next run gives it", async () => {
		const player = await celebrant(6, 15);
		const due = { userId: oid(player), year: 2026 };
		const now = utc(2026, 6, 15, 8);
		await expect(
			// The voucher is refused after the claim was written.
			giveTitanGift(due, { ...BIRTHDAY_VOUCHER_DEFAULT, value: 0 }, now)
		).rejects.toThrow();
		expect(await BirthdayVoucherClaimModel.countDocuments()).toBe(0);
		expect(await noticesOf(player)).toHaveLength(0);
		expect((await runTitanGifts(now)).given).toBe(1);
	});

	test("a gift that fails in a run is counted and logged with its reason", async () => {
		const player = await celebrant(6, 15);
		const now = utc(2026, 6, 15, 8);
		const create = spyOn(VoucherModel, "create").mockImplementationOnce((() =>
			Promise.reject(new Error("no primary"))) as never);
		const { events, result } = await warnedBy(
			"birthday.titan_gift_failed",
			() => runTitanGifts(now)
		);
		create.mockRestore();
		expect(result).toEqual({ failed: 1, given: 0 });
		expect(events).toMatchObject([
			{ error: { message: "no primary" }, userId: player.userId },
		]);
		expect(await runTitanGifts(now)).toEqual({ failed: 0, given: 1 });
	});

	test("a changed birthday gives no second one that year", async () => {
		const player = await celebrant(6, 15);
		expect((await runTitanGifts(utc(2026, 6, 15, 8))).given).toBe(1);
		await setBirthday(player, 9, 1);
		expect((await runTitanGifts(utc(2026, 9, 1, 8))).given).toBe(0);
		// The new date counts from the year after.
		expect((await runTitanGifts(utc(2027, 9, 1, 8))).given).toBe(1);
	});

	test("moving it across New Year does not bring the next one forward", async () => {
		const player = await celebrant(12, 31);
		expect((await runTitanGifts(utc(2026, 12, 31, 8))).given).toBe(1);
		await setBirthday(player, 2, 10);
		expect((await runTitanGifts(utc(2027, 2, 10, 8))).given).toBe(0);
		expect((await runTitanGifts(utc(2028, 2, 10, 8))).given).toBe(1);
	});

	test("29 February counts on the 28th in other years, once", async () => {
		const player = await celebrant(2, 29);
		expect((await runTitanGifts(utc(2027, 2, 28, 8))).given).toBe(1);
		expect((await runTitanGifts(utc(2027, 3, 1, 8))).given).toBe(0);
		// A leap year: only on the 29th.
		expect((await runTitanGifts(utc(2028, 2, 28, 8))).given).toBe(0);
		expect((await runTitanGifts(utc(2028, 2, 29, 8))).given).toBe(1);
		expect((await runTitanGifts(utc(2029, 2, 28, 8))).given).toBe(1);
		expect(await vouchersOf(player)).toHaveLength(3);
	});
});

describe("who gets no gift", () => {
	const now = utc(2026, 6, 15, 8);

	test("a new account", async () => {
		const player = await celebrant(6, 15);
		const joined = async (days: number) => {
			const date = daysBefore(now, days);
			await UserModel.collection.updateOne(
				{ _id: oid(player) },
				{ $set: { createdAt: date } }
			);
			await ProfileModel.updateOne(
				{ userId: player.userId },
				{ $set: { joinedAt: date } }
			);
		};
		await joined(BIRTHDAY_VOUCHER_WAIT_DAYS - 1);
		expect((await runTitanGifts(now)).given).toBe(0);
		await joined(BIRTHDAY_VOUCHER_WAIT_DAYS);
		expect((await runTitanGifts(now)).given).toBe(1);
	});

	test("a birthday that was only just saved", async () => {
		const player = await makePlayer();
		const wait = BIRTHDAY_VOUCHER_WAIT_DAYS;
		await setBirthday(player, 6, 15, daysBefore(now, wait - 1));
		expect((await runTitanGifts(now)).given).toBe(0);
		await setBirthday(player, 6, 15, daysBefore(now, wait));
		expect((await runTitanGifts(now)).given).toBe(1);
	});

	test("a banned player", async () => {
		const player = await celebrant(6, 15);
		await ban(player);
		expect(await runTitanGifts(now)).toEqual({ failed: 0, given: 0 });
	});

	test("anyone while staff have it off", async () => {
		const player = await celebrant(6, 15);
		await save({ enabled: false });
		expect(await runTitanGifts(now)).toEqual({ failed: 0, given: 0 });
		expect(await noticesOf(player)).toHaveLength(0);
		// Back on the same day: the next run gives it.
		await save({ enabled: true });
		expect((await runTitanGifts(now)).given).toBe(1);
	});
});

describe("the staff setting", () => {
	test("starts at the default, and a change is logged and used", async () => {
		expect(await getBirthdayVoucher()).toEqual({
			...BIRTHDAY_VOUCHER_DEFAULT,
			updatedAt: null,
		});
		await save({ kind: "percent", reason: "Party", validDays: 7, value: 20 });
		const log = await ServerLogModel.findOne().sort({ _id: -1 }).lean();
		expect(JSON.stringify(log)).toContain(
			"($1.00 off for 30 days -> 20% off for 7 days): Party"
		);
		const player = await celebrant(6, 15);
		await runTitanGifts(utc(2026, 6, 15, 8));
		const [voucher] = await vouchersOf(player);
		expect(voucher).toMatchObject({ kind: "percent", value: 20 });
		expect(voucher?.expiresAt).toEqual(utc(2026, 6, 22, 8));
	});
});

describe("the voucher in the shop", () => {
	/** A player who got the gift just now, with a 1000-cent item in the cart. */
	async function gifted() {
		const now = new Date();
		const player = await celebrant(now.getUTCMonth() + 1, now.getUTCDate());
		expect((await runTitanGifts(now)).given).toBe(1);
		await ProfileModel.updateOne(
			{ userId: player.userId },
			{ $set: { credits: 5000 } }
		);
		await addToCart(oid(player), await makeItem({ price: 1000 }));
		const { items } = await myVouchers(player.userId);
		return { items, player, voucherId: items[0]?.id ?? "" };
	}

	test("is in the player's list and works for one purchase", async () => {
		const { items, player, voucherId } = await gifted();
		expect(items).toMatchObject([
			{ count: 1, gift: true, kind: "fixed", value: 100 },
		]);
		await setCartVoucher(oid(player), { voucherId });
		expect(await getCart(oid(player))).toMatchObject({
			total: 900,
			voucher: { code: null, discount: 100, problem: null },
		});
		await checkoutCart(oid(player), crypto.randomUUID());
		const profile = await ProfileModel.findOne({
			userId: player.userId,
		}).lean();
		expect(profile?.credits).toBe(4100);
		expect((await myVouchers(player.userId)).items).toEqual([]);
		await expect(
			setCartVoucher(oid(player), { voucherId })
		).rejects.toMatchObject({ code: "VOUCHER_USED" });
	});

	test("used from the profile before anything is in the cart, it counts later", async () => {
		const now = new Date();
		const player = await celebrant(now.getUTCMonth() + 1, now.getUTCDate());
		expect((await runTitanGifts(now)).given).toBe(1);
		const { items } = await myVouchers(player.userId);
		await setCartVoucher(oid(player), { voucherId: items[0]?.id ?? "" });
		await addToCart(oid(player), await makeItem({ price: 1000 }));
		expect(await getCart(oid(player))).toMatchObject({
			total: 900,
			voucher: { discount: 100, problem: null },
		});
	});

	test("nobody else sees it or can use it", async () => {
		const { voucherId } = await gifted();
		const other = await makePlayer();
		expect((await myVouchers(other.userId)).items).toEqual([]);
		await expect(
			setCartVoucher(oid(other), { voucherId })
		).rejects.toMatchObject({ code: "VOUCHER_NOT_FOUND" });
	});

	test("the staff list of vouchers leaves it out", async () => {
		await gifted();
		const { total } = await listVouchers({
			limit: 25,
			page: 1,
			q: "",
			show: "all",
		});
		expect(total).toBe(0);
	});
});
