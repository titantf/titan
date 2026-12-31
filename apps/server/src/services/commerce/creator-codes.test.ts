// Creator codes (#538): which purchases count, once each, and a payout that
// stops at the month limit and never pays a sale twice.
import { describe, expect, test } from "bun:test";

import {
	CreatorCodeModel,
	CreatorCodeSaleModel,
	CreatorCodeSupportModel,
	ServerLogModel,
	UserModel,
	WelcomeBoostModel,
} from "@hype/db";

import { myCreatorCode, supportCreator } from "./creator-codes";
import {
	createCreatorCode,
	editCreatorCode,
	listCreatorCodes,
	setCreatorCodeDisabled,
} from "./creator-codes-admin";
import { payCreatorCredits } from "./creator-credits";
import { saleCents } from "./creator-sales";
import { buyGiftCard, buyItem } from "./shop";
import {
	ledgerOf,
	makeItem,
	makeUser,
	type Oid,
	profileOf,
	race,
	setupTestDb,
} from "./test-helpers";

setupTestDb("creatorcodes");

const key = () => crypto.randomUUID();
const creditsOf = async (user: Oid) => (await profileOf(user))?.credits;
const salesOf = (creator: Oid) =>
	CreatorCodeSaleModel.find({ userId: creator }).sort({ createdAt: 1 }).lean();

/** A player with an account (the payout skips banned and deleted ones). */
async function account(user: Record<string, unknown> = {}): Promise<Oid> {
	const userId = await makeUser();
	const steamId = (await profileOf(userId))?.steamId;
	await UserModel.collection.insertOne({
		_id: userId,
		createdAt: new Date(),
		email: `${steamId}@steam.invalid`,
		emailVerified: false,
		name: "Creator",
		steamId,
		updatedAt: new Date(),
		...user,
	});
	return userId;
}

let seq = 0;
async function creatorCode({
	monthMaxCents = 100_000,
	percent = 5,
	user,
}: {
	monthMaxCents?: number;
	percent?: number;
	user?: Record<string, unknown>;
} = {}) {
	seq += 1;
	const creator = await account(user);
	const staff = { id: String(await makeUser()), name: "staff" };
	const row = await createCreatorCode(
		{
			code: `Maker-${seq}`,
			monthMaxCents,
			percent,
			steamId: (await profileOf(creator))?.steamId ?? "",
		},
		staff
	);
	return { code: row.code, creator, id: row.id, staff };
}

async function supporter(code: string, credits = 100_000): Promise<Oid> {
	const buyer = await makeUser({ credits });
	await supportCreator(buyer, code);
	return buyer;
}

describe("naming a creator", () => {
	test("any letter case, one at a time, and nobody again", async () => {
		const first = await creatorCode();
		const second = await creatorCode();
		const buyer = await makeUser();
		const named = await supportCreator(buyer, first.code.toUpperCase());
		expect(named.supported?.code).toBe(first.code);
		expect(named.supported?.active).toBe(true);
		await supportCreator(buyer, second.code);
		expect(
			await CreatorCodeSupportModel.countDocuments({ userId: buyer })
		).toBe(1);
		expect((await myCreatorCode(buyer)).supported?.code).toBe(second.code);
		expect((await supportCreator(buyer, null)).supported).toBeNull();
	});

	test("not my own code, an unknown one or one that is off", async () => {
		const { code, creator, id, staff } = await creatorCode();
		await expect(supportCreator(creator, code)).rejects.toMatchObject({
			code: "OWN_CREATOR_CODE",
		});
		const buyer = await makeUser();
		await expect(supportCreator(buyer, "nobody")).rejects.toMatchObject({
			code: "CREATOR_CODE_NOT_FOUND",
		});
		await setCreatorCodeDisabled(id, true, "Left the program", staff);
		await expect(supportCreator(buyer, code)).rejects.toMatchObject({
			code: "CREATOR_CODE_NOT_FOUND",
		});
	});
});

describe("sales that count", () => {
	test("the buyer pays the usual price and the sale is noted once", async () => {
		const { code, creator } = await creatorCode({ percent: 5 });
		const buyer = await supporter(code, 5000);
		const itemId = await makeItem({ price: 1000 });
		const request = key();
		const bought = await buyItem(buyer, itemId, request);
		await buyItem(buyer, itemId, request);
		expect(await creditsOf(buyer)).toBe(4000);
		const sales = await salesOf(creator);
		expect(sales).toHaveLength(1);
		expect(String(sales[0]?.purchaseId)).toBe(bought.purchaseId);
		expect(sales[0]?.creditCents).toBe(50);
		expect(sales[0]?.status).toBe("waiting");
		// Nothing is paid before the job runs.
		expect(await creditsOf(creator)).toBe(0);
	});

	test("gift cards, a code that is off and a failed purchase do not count", async () => {
		const { code, creator, id, staff } = await creatorCode();
		const buyer = await supporter(code, 5000);
		const card = await makeItem({ function: "Item_Gift10", price: 1000 });
		await buyGiftCard(buyer, card, String(await makeUser()), key());
		expect(await creditsOf(buyer)).toBe(4000);
		const dear = await makeItem({ price: 900_000 });
		await expect(buyItem(buyer, dear, key())).rejects.toMatchObject({
			code: "INSUFFICIENT_FUNDS",
		});
		await setCreatorCodeDisabled(id, true, "Under review", staff);
		await buyItem(buyer, await makeItem({ price: 100 }), key());
		expect(await salesOf(creator)).toHaveLength(0);
	});

	test("a new account that cannot send credits yet counts for nobody", async () => {
		const { code, creator } = await creatorCode();
		const buyer = await supporter(code, 5000);
		const day = 86_400_000;
		await WelcomeBoostModel.create({
			endsAt: new Date(Date.now() + 3 * day),
			kind: "new",
			pct: 50,
			startCents: 500,
			startsAt: new Date(Date.now() - day),
			steamId: (await profileOf(buyer))?.steamId,
			userId: buyer,
		});
		const itemId = await makeItem({ price: 1000 });
		await buyItem(buyer, itemId, key());
		// The purchase itself is as usual.
		expect(await creditsOf(buyer)).toBe(4000);
		expect(await salesOf(creator)).toHaveLength(0);
		// The hold is over: the next purchase counts.
		await WelcomeBoostModel.updateOne(
			{ userId: buyer },
			{ $set: { endsAt: new Date(Date.now() - 1000) } }
		);
		await buyItem(buyer, itemId, key());
		expect(await salesOf(creator)).toHaveLength(1);
	});

	test("gems count at the sell rate", () => {
		expect(saleCents({ currency: "gems", total: 10 })).toBe(300);
		expect(saleCents({ currency: "credits", total: 10 })).toBe(10);
	});
});

describe("the payout", () => {
	test("pays each sale once, also when two runs start together", async () => {
		const { code, creator } = await creatorCode({ percent: 10 });
		const buyer = await supporter(code);
		const itemId = await makeItem({ price: 1000 });
		await buyItem(buyer, itemId, key());
		await buyItem(buyer, itemId, key());
		await race(3, () => payCreatorCredits());
		await payCreatorCredits();
		expect(await creditsOf(creator)).toBe(200);
		const rows = await ledgerOf(creator, "creator.code");
		expect(rows.map((r) => r.delta)).toEqual([200]);
		const { mine } = await myCreatorCode(creator);
		expect(mine).toMatchObject({
			earnedCents: 200,
			monthCents: 200,
			sales: 2,
			waitingCents: 0,
		});
	});

	test("stops at the month limit and starts again the next month", async () => {
		const { code, creator } = await creatorCode({
			monthMaxCents: 150,
			percent: 10,
		});
		const buyer = await supporter(code);
		const itemId = await makeItem({ price: 1000 });
		await buyItem(buyer, itemId, key());
		await buyItem(buyer, itemId, key());
		await payCreatorCredits(new Date("2030-01-10T00:00:00.000Z"));
		expect(await creditsOf(creator)).toBe(150);
		await buyItem(buyer, itemId, key());
		await payCreatorCredits(new Date("2030-01-11T00:00:00.000Z"));
		expect(await creditsOf(creator)).toBe(150);
		await buyItem(buyer, itemId, key());
		await payCreatorCredits(new Date("2030-02-01T00:00:00.000Z"));
		expect(await creditsOf(creator)).toBe(250);
		expect((await salesOf(creator)).map((s) => s.paidCents)).toEqual([
			100, 50, 0, 100,
		]);
	});

	test("a banned creator and a code that is off are not paid", async () => {
		const banned = await creatorCode({ user: { banned: true } });
		const off = await creatorCode();
		const itemId = await makeItem({ price: 1000 });
		await buyItem(await supporter(banned.code), itemId, key());
		await buyItem(await supporter(off.code), itemId, key());
		await setCreatorCodeDisabled(off.id, true, "Under review", off.staff);
		await payCreatorCredits();
		expect(await creditsOf(banned.creator)).toBe(0);
		expect(await creditsOf(off.creator)).toBe(0);
		// Switched on again: the sale from before is paid.
		await setCreatorCodeDisabled(off.id, false, "All fine", off.staff);
		await payCreatorCredits();
		expect(await creditsOf(off.creator)).toBe(50);
	});
});

describe("staff", () => {
	test("one code per creator, unique in any letter case", async () => {
		const { code, creator, staff } = await creatorCode();
		const other = await account();
		const steamOf = async (user: Oid) => (await profileOf(user))?.steamId ?? "";
		const numbers = { monthMaxCents: 500, percent: 1 };
		await expect(
			createCreatorCode(
				{ ...numbers, code: code.toLowerCase(), steamId: await steamOf(other) },
				staff
			)
		).rejects.toMatchObject({ code: "CREATOR_CODE_EXISTS" });
		await expect(
			createCreatorCode(
				{ ...numbers, code: "Second-One", steamId: await steamOf(creator) },
				staff
			)
		).rejects.toMatchObject({ code: "CREATOR_CODE_EXISTS" });
		expect(await CreatorCodeModel.countDocuments({ userId: creator })).toBe(1);
	});

	test("an edit of one number keeps the other (#5052)", async () => {
		const { id, staff } = await creatorCode({ percent: 5 });
		await editCreatorCode(id, { percent: 10, reason: "New deal" }, staff);
		const edit = { monthMaxCents: 9000, reason: "Smaller limit" };
		expect(await editCreatorCode(id, edit, staff)).toMatchObject({
			monthMaxCents: 9000,
			percent: 10,
		});
		const log = await ServerLogModel.findOne({ actorId: staff.id })
			.sort({ _id: -1 })
			.lean();
		expect(log?.message).toContain("$1000.00 → $90.00 a month");
		expect(log?.message).not.toContain("%");
	});

	test("an edit is logged and earlier sales keep their percent", async () => {
		const { code, creator, id, staff } = await creatorCode({ percent: 5 });
		const buyer = await supporter(code);
		const itemId = await makeItem({ price: 1000 });
		await buyItem(buyer, itemId, key());
		const edit = { monthMaxCents: 9000, percent: 10, reason: "New deal" };
		await editCreatorCode(id, edit, staff);
		await editCreatorCode(id, edit, staff);
		await buyItem(buyer, itemId, key());
		expect((await salesOf(creator)).map((s) => s.creditCents)).toEqual([
			50, 100,
		]);
		const logs = await ServerLogModel.find({ actorId: staff.id }).lean();
		expect(logs.filter((l) => l.message.includes("5% → 10%"))).toHaveLength(1);

		const page = await listCreatorCodes({
			limit: 10,
			page: 1,
			q: code.toLowerCase(),
		});
		expect(page.items.find((c) => c.id === id)).toMatchObject({
			monthMaxCents: 9000,
			percent: 10,
			sales: 2,
			supporters: 1,
			waitingCents: 150,
		});
	});
});
