// Shop vouchers (#202): one per cart, off the total, and used up once, only
// when the purchase succeeds.
import { describe, expect, test } from "bun:test";

import type { VoucherCreate } from "@hype/contracts/vouchers-admin";
import {
	InventoryItemModel,
	ProfileModel,
	ShopPurchaseModel,
	TradeItemModel,
	TradeOfferModel,
	VoucherModel,
	VoucherUseModel,
} from "@hype/db";

import { sellItem } from "../inventory";
import { grantItems } from "../inventory/testing";
import { addToCart, checkoutCart, getCart } from "./cart";
import {
	makeItem,
	makeUser,
	type Oid,
	profileOf,
	race,
	setupTestDb,
} from "./test-helpers";
import { myVouchers, setCartVoucher } from "./vouchers";
import { createVoucher, endVoucher } from "./vouchers-admin";

setupTestDb("vouchers");

const staff = { id: "a".repeat(24), name: "Staff" };
const key = () => crypto.randomUUID();
const creditsOf = async (user: Oid) => (await profileOf(user))?.credits;
const copiesOf = (user: Oid, itemId: string) =>
	InventoryItemModel.countDocuments({ itemId, userId: user });

let seq = 0;
/** A new code: 10% off everything for a week, unless `fields` say more. */
function makeCode(fields: Partial<VoucherCreate> = {}) {
	seq += 1;
	return createVoucher(
		{
			code: `CODE-${seq}`,
			itemIds: [],
			kind: "percent",
			name: "Ten off",
			uses: 0,
			validSeconds: 604_800,
			value: 10,
			...fields,
		},
		staff
	);
}

async function makeItemVoucher(fields: Partial<VoucherCreate> = {}) {
	const itemId = await makeItem({ name: "Paper slip" });
	const voucher = await makeCode({ code: undefined, itemId, ...fields });
	return { itemId, voucher };
}

async function ownerOf(user: Oid) {
	const profile = await profileOf(user);
	return { steamId: profile?.steamId ?? "", userId: user };
}

/** A player with `credits` and one 1000-cent item in the cart. */
async function shopper(credits = 10_000, item?: string) {
	const user = await makeUser({ credits });
	await addToCart(user, item ?? (await makeItem({ price: 1000 })));
	return user;
}

const useCode = (user: Oid, code: string | null) =>
	setCartVoucher(user, { code: code ?? "" });
const codesOf = (errors: unknown[]) =>
	errors.map((error) => (error as { code: string }).code);
const usesOf = async (id: string) =>
	(await VoucherModel.findById(id).lean())?.used;

describe("the voucher in the cart", () => {
	test("a code in any letter case shows its discount and the new total", async () => {
		const voucher = await makeCode();
		const user = await shopper();
		await useCode(user, (voucher.code ?? "").toLowerCase());
		expect(await getCart(user)).toMatchObject({
			total: 900,
			voucher: { code: voucher.code, discount: 100, problem: null },
		});
		expect(await usesOf(voucher.id)).toBe(0);
	});

	test("a second voucher takes the place of the first", async () => {
		const [ten, half] = await Promise.all([
			makeCode(),
			makeCode({ value: 50 }),
		]);
		const user = await shopper();
		await useCode(user, ten.code);
		await useCode(user, half.code);
		const cart = await getCart(user);
		expect(cart.voucher?.id).toBe(half.id);
		expect(cart.total).toBe(500);
		await checkoutCart(user, key());
		expect(await creditsOf(user)).toBe(9500);
		expect(await usesOf(ten.id)).toBe(0);
	});

	test("it can be taken out again", async () => {
		const voucher = await makeCode();
		const user = await shopper();
		await useCode(user, voucher.code);
		await setCartVoucher(user, { remove: true });
		const cart = await getCart(user);
		expect(cart.voucher).toBeUndefined();
		expect(cart.total).toBe(1000);
	});

	test("unknown, expired, ended and foreign ones are refused", async () => {
		const user = await shopper();
		await expect(useCode(user, "NOT-A-CODE")).rejects.toMatchObject({
			code: "VOUCHER_NOT_FOUND",
		});
		const [expired, ended] = await Promise.all([makeCode(), makeCode()]);
		await VoucherModel.updateOne(
			{ _id: expired.id },
			{ expiresAt: new Date(Date.now() - 1000) }
		);
		await endVoucher(ended.id, "Test", staff);
		await expect(useCode(user, expired.code)).rejects.toMatchObject({
			code: "VOUCHER_EXPIRED",
		});
		await expect(useCode(user, ended.code)).rejects.toMatchObject({
			code: "VOUCHER_ENDED",
		});
		const { voucher } = await makeItemVoucher();
		await expect(
			setCartVoucher(user, { voucherId: voucher.id })
		).rejects.toMatchObject({ code: "VOUCHER_NO_COPY" });
		// The id of a code is not the code.
		const secret = await makeCode();
		await expect(
			setCartVoucher(user, { voucherId: secret.id })
		).rejects.toMatchObject({ code: "VOUCHER_NOT_FOUND" });
	});

	test("one for other items takes nothing off and is not used up", async () => {
		const other = await makeItem({ price: 1000 });
		const voucher = await makeCode({ itemIds: [other] });
		const user = await shopper();
		await useCode(user, voucher.code);
		expect(await getCart(user)).toMatchObject({
			total: 1000,
			voucher: { discount: 0, problem: "no-match" },
		});
		await checkoutCart(user, key(), null, false, 1000);
		expect(await creditsOf(user)).toBe(9000);
		expect(await usesOf(voucher.id)).toBe(0);
		// It waits in the cart for an item it counts for.
		await addToCart(user, other);
		expect((await getCart(user)).total).toBe(900);
	});
});

describe("paying with a voucher", () => {
	test("charges the shown total and uses the voucher once", async () => {
		const voucher = await makeCode();
		const user = await shopper();
		await useCode(user, voucher.code);
		const res = await checkoutCart(user, key(), null, false, 900);
		expect(res.total).toBe(900);
		expect(await creditsOf(user)).toBe(9100);
		expect(await VoucherModel.findById(voucher.id).lean()).toMatchObject({
			givenCents: 100,
			used: 1,
		});
		const uses = await VoucherUseModel.find({ voucherId: voucher.id }).lean();
		expect(uses).toHaveLength(1);
		const purchase = await ShopPurchaseModel.findById(
			uses[0]?.purchaseId
		).lean();
		expect(purchase?.total).toBe(900);
		expect((await getCart(user)).voucher).toBeUndefined();
	});

	test("the same request again uses nothing more", async () => {
		const voucher = await makeCode();
		const user = await shopper();
		await useCode(user, voucher.code);
		const requestId = key();
		const { ok } = await race(4, () => checkoutCart(user, requestId));
		expect(ok.length).toBeGreaterThan(0);
		await checkoutCart(user, requestId);
		expect(await creditsOf(user)).toBe(9100);
		expect(await usesOf(voucher.id)).toBe(1);
		expect(
			await VoucherUseModel.countDocuments({ voucherId: voucher.id })
		).toBe(1);
	});

	test("a purchase that fails keeps the voucher, its copy and the cart", async () => {
		const { itemId, voucher } = await makeItemVoucher();
		const user = await shopper(899);
		await grantItems(await ownerOf(user), itemId);
		await setCartVoucher(user, { voucherId: voucher.id });
		await expect(checkoutCart(user, key())).rejects.toMatchObject({
			code: "INSUFFICIENT_FUNDS",
		});
		expect(await copiesOf(user, itemId)).toBe(1);
		expect(await usesOf(voucher.id)).toBe(0);
		expect((await getCart(user)).voucher?.discount).toBe(100);
		// One more cent and the same cart goes through.
		await ProfileModel.updateOne({ userId: user }, { credits: 900 });
		await checkoutCart(user, key());
		expect(await creditsOf(user)).toBe(0);
		expect(await copiesOf(user, itemId)).toBe(0);
	});

	test("an item voucher uses up one copy per purchase", async () => {
		const { itemId, voucher } = await makeItemVoucher();
		const user = await shopper();
		await grantItems(await ownerOf(user), itemId, 2);
		expect((await myVouchers(String(user))).items).toMatchObject([
			{ count: 2, gift: false, id: voucher.id },
		]);
		await setCartVoucher(user, { voucherId: voucher.id });
		await checkoutCart(user, key());
		expect(await copiesOf(user, itemId)).toBe(1);
		await addToCart(user, await makeItem({ price: 1000 }));
		await setCartVoucher(user, { voucherId: voucher.id });
		await checkoutCart(user, key());
		expect(await copiesOf(user, itemId)).toBe(0);
		expect(await usesOf(voucher.id)).toBe(2);
		expect((await myVouchers(String(user))).items).toEqual([]);
	});

	test("a copy in a trade is used after a free one, a favourite last", async () => {
		const { itemId, voucher } = await makeItemVoucher();
		const user = await shopper();
		const partner = await ownerOf(await makeUser());
		const owner = await ownerOf(user);
		await grantItems(owner, itemId, 3);
		const [heart = "", offered = "", free = ""] = (
			await InventoryItemModel.find({ itemId, userId: user })
				.sort({ _id: 1 })
				.lean()
		).map(({ _id }) => String(_id));
		await InventoryItemModel.updateOne({ _id: heart }, { favourite: true });
		const trade = await TradeOfferModel.create({
			partnerId: partner.userId,
			partnerSteamId: partner.steamId,
			senderId: user,
			senderSteamId: owner.steamId,
			status: "pending",
		});
		await TradeItemModel.create({
			inventoryItemId: offered,
			itemId,
			ownerId: user,
			tradeId: trade._id,
		});
		const payWithVoucher = async () => {
			await setCartVoucher(user, { voucherId: voucher.id });
			await checkoutCart(user, key());
			const left = await InventoryItemModel.find({ itemId, userId: user })
				.sort({ _id: 1 })
				.lean();
			return left.map(({ _id }) => String(_id));
		};
		expect(free).not.toBe("");
		expect(await payWithVoucher()).toEqual([heart, offered]);
		await addToCart(user, await makeItem({ price: 1000 }));
		expect(await payWithVoucher()).toEqual([heart]);
	});

	test("a player uses a code once", async () => {
		const voucher = await makeCode();
		const user = await shopper();
		await useCode(user, voucher.code);
		await checkoutCart(user, key());
		await expect(useCode(user, voucher.code)).rejects.toMatchObject({
			code: "VOUCHER_USED",
		});
	});

	test("the last use of a code goes to one of two buyers", async () => {
		const voucher = await makeCode({ uses: 1 });
		const users = await Promise.all([shopper(), shopper()]);
		await Promise.all(users.map((user) => useCode(user, voucher.code)));
		const { failed, ok } = await race(2, (i) =>
			checkoutCart(users[i] as Oid, key())
		);
		expect(ok).toHaveLength(1);
		expect(codesOf(failed)).toEqual(["VOUCHER_USED_UP"]);
		expect(await usesOf(voucher.id)).toBe(1);
		const credits = await Promise.all(users.map(creditsOf));
		expect(credits).toContain(9100);
		expect(credits).toContain(10_000);
	});

	test("one that ended refuses the lower total, and lets the full price through", async () => {
		const voucher = await makeCode();
		const user = await shopper();
		await useCode(user, voucher.code);
		await endVoucher(voucher.id, "Test", staff);
		await expect(
			checkoutCart(user, key(), null, false, 900)
		).rejects.toMatchObject({ code: "VOUCHER_ENDED" });
		expect(await creditsOf(user)).toBe(10_000);
		// The cart says so and shows the full price: paying that works.
		const cart = await getCart(user);
		expect(cart).toMatchObject({
			total: 1000,
			voucher: { discount: 0, problem: "ended" },
		});
		await checkoutCart(user, key(), null, false, cart.total);
		expect(await creditsOf(user)).toBe(9000);
		expect(await usesOf(voucher.id)).toBe(0);
	});

	test("a price that went up is still refused", async () => {
		const voucher = await makeCode();
		const user = await shopper();
		await useCode(user, voucher.code);
		await expect(
			checkoutCart(user, key(), null, false, 899)
		).rejects.toMatchObject({ code: "PRICE_CHANGED" });
		expect(await usesOf(voucher.id)).toBe(0);
	});

	test("a total never goes below nothing", async () => {
		const voucher = await makeCode({ kind: "fixed", value: 99_999 });
		const user = await shopper(0);
		await useCode(user, voucher.code);
		expect((await getCart(user)).total).toBe(0);
		const res = await checkoutCart(user, key(), null, false, 0);
		expect(res.total).toBe(0);
		expect(await creditsOf(user)).toBe(0);
		expect((await VoucherModel.findById(voucher.id).lean())?.givenCents).toBe(
			1000
		);
	});

	test("selling back returns a part of what was really paid", async () => {
		const item = await makeItem({ price: 1000 });
		const voucher = await makeCode({ value: 50 });
		const user = await shopper(10_000, item);
		await useCode(user, voucher.code);
		await checkoutCart(user, key());
		const copy = await InventoryItemModel.findOne({
			itemId: item,
			userId: user,
		}).lean();
		expect(copy?.paidPrice).toBe(500);
		await sellItem(await ownerOf(user), String(copy?._id));
		expect(await creditsOf(user)).toBe(9500 + 300);
	});

	test("a copy a voucher paid for in full sells for nothing", async () => {
		const item = await makeItem({ price: 1000 });
		const voucher = await makeCode({ value: 100 });
		const user = await shopper(0, item);
		await useCode(user, voucher.code);
		await checkoutCart(user, key());
		const copy = await InventoryItemModel.findOne({
			itemId: item,
			userId: user,
		}).lean();
		expect(copy?.paidPrice).toBe(0);
		await expect(
			sellItem(await ownerOf(user), String(copy?._id))
		).rejects.toMatchObject({ code: "NOT_SELLABLE" });
		expect(await copiesOf(user, item)).toBe(1);
	});
});
