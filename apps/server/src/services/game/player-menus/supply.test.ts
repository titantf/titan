// `!supply` (titantf/titan#1954): what is on sale, one offer with its price,
// and ordering it at the website's price, stock and limits, charged once.
//
// Run: bun test src/services/game/player-menus/supply.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	LedgerEntryModel,
	ProfileModel,
	RateLimitModel,
	SupplyOfferModel,
	UserModel,
} from "@hype/db";
import { PlayerMenuActResponse, PlayerMenuScreen } from "@hype/game-contract";

import type { App } from "../../../app";
import {
	HOUR,
	makeOffer,
	offerOf,
	ordersOf,
} from "../../commerce/supply/supply-fixtures";
import { makeItem } from "../../commerce/test-helpers";
import {
	A,
	B,
	getJson,
	PLAYERS_CHAT_MODELS,
	resetPlayersChat,
} from "../players-chat/testing";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const NOBODY = "0".repeat(24);
const BUY_ID = /^buy:[0-9a-f]{24}:[cg]\d+:[0-9a-f]{16}$/;

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([
		...PLAYERS_CHAT_MODELS,
		"IdempotencyRecord",
		"RateLimit",
		"ShopPurchase",
		"SupplyBuyerCount",
		"SupplyOffer",
		"SupplyOrder",
	]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	sim = await createSimServer(app);
	sim.connect(A);
	sim.connect(B);
	await sim.flush();
	await Promise.all([give(1200, 5), give(0, 0, B)]);
});

const give = (credits: number, gems = 0, steamId = A) =>
	ProfileModel.updateOne(
		{ steamId },
		{ $set: { credits, gems, gemsWithdrawable: gems } }
	);

async function profileOf() {
	const profile = await ProfileModel.findOne({ steamId: A }).lean();
	if (!profile?.userId) {
		throw new Error(`no profile for ${A}`);
	}
	return {
		credits: profile.credits ?? 0,
		gems: profile.gems ?? 0,
		userId: profile.userId,
	};
}

const pathOf = (page: string, steamId = A) =>
	`/players/${steamId}/menus/supply?page=${encodeURIComponent(page)}`;

async function read(page = "", steamId = A): Promise<PlayerMenuScreen> {
	const { body, status } = await getJson(sim, pathOf(page, steamId));
	expect(status).toBe(200);
	return PlayerMenuScreen.parse(body);
}

const bodyOf = (action: string, more: Record<string, unknown> = {}) => ({
	action,
	key: crypto.randomUUID(),
	menu: "supply",
	page: "",
	steamId: A,
	...more,
});

const pick = (action: string, more: Record<string, unknown> = {}) =>
	sim.request("POST", "/player-menu", bodyOf(action, more));

async function codeOf(answer: Response): Promise<string> {
	const body = (await answer.json()) as { error: { code: string } };
	return `${answer.status} ${body.error.code}`;
}

/** The order row of an offer's page: what a player would confirm. */
async function buyRowOf(offerId: string) {
	const { rows } = await read(`o:${offerId}`);
	const row = rows.find(({ kind }) => kind === "act");
	if (!row) {
		throw new Error("no order row");
	}
	return row;
}

const buyActionOf = async (offerId: string) => (await buyRowOf(offerId)).id;

const sellOut = (offerId: string) =>
	SupplyOfferModel.updateOne(
		{ _id: offerId },
		{ $set: { soldOutAt: new Date(), stockRemaining: 0 } }
	);

const debits = () =>
	LedgerEntryModel.countDocuments({ reason: "supply.order" });

async function ordersOfA() {
	const { userId } = await profileOf();
	return ordersOf(userId);
}

/** Nothing was ordered and nothing was paid. */
async function expectUntouched(credits = 1200) {
	expect(await ordersOfA()).toHaveLength(0);
	expect(await debits()).toBe(0);
	expect((await profileOf()).credits).toBe(credits);
}

describe("the pages", () => {
	test("the first page: balances and the offers, what is on sale first", async () => {
		expect((await read()).text).toContain("Nothing is on sale right now.");
		const soon = await makeOffer({
			startsAt: new Date(Date.now() + 3 * HOUR),
			title: "Later crate",
		});
		const gone = await makeOffer({ stock: 5, title: "Gone crate" });
		await sellOut(gone);
		const live = await makeOffer({ title: "Test crate" });
		const gems = await makeOffer({ currency: "gems", price: 3, title: "Gem" });

		const screen = await read();
		expect(screen).toMatchObject({ site: "/supply", title: "Supply Store" });
		expect(screen.text).toContain("You have $12.00 and 5 gems.");
		expect(screen.rows.map(({ id, text }) => [id, text])).toEqual([
			[`o:${live}`, "$5.00: Test crate"],
			[`o:${gems}`, "3 gems: Gem"],
			[`o:${gone}`, "Sold out: Gone crate"],
			[`o:${soon}`, "Soon: Later crate"],
		]);
		expect((await read("", B)).text).toContain("You have $0.00 and 0 gems.");
	});

	test("one offer: price, stock, time left, limit, and the exact confirm", async () => {
		const itemId = await makeItem({ name: "Wonder Trail", price: 2000 });
		const id = await makeOffer({
			endsAt: new Date(Date.now() + 3 * HOUR + 30_000),
			items: [{ itemId, quantity: 2 }],
			perPlayerLimit: 2,
			stock: 40,
		});
		await SupplyOfferModel.updateOne(
			{ _id: id },
			{ $set: { compareAtPrice: 1000 } }
		);
		const { rows, text, title } = await read(`o:${id}`);
		expect(title).toBe("Supply Store -> Test crate");
		for (const part of [
			"Price: $5.00 instead of $10.00 (50% off)",
			"You have $12.00.",
			"40 of 40 left. Ends in 3 h",
			"2 x Wonder Trail",
			"2 per player, you have 0.",
			"Arrives in 1 day.",
		]) {
			expect(text).toContain(part);
		}
		expect(rows[0]).toMatchObject({
			confirm:
				"You pay $5.00 now. Your balance after that: $7.00. Arrives in 1 day. Order Test crate?",
			kind: "act",
			off: false,
			text: "Order for $5.00",
			yes: "Pay $5.00",
		});
		expect(rows[0]?.id).toMatch(BUY_ID);
		expect((await read(`i:${id}`)).rows.map((row) => row.text)).toEqual([
			"2 x Wonder Trail, Rare",
		]);
	});

	test("an item for MvM servers only says so", async () => {
		const itemId = await makeItem({ legacyId: 4004, name: "MvM Cash Pack" });
		const id = await makeOffer({ items: [{ itemId, quantity: 1 }] });
		expect((await read(`o:${id}`)).text).toContain(
			"1 x MvM Cash Pack (Rare Consumable, MvM only)"
		);
		expect((await read(`i:${id}`)).rows.map((row) => row.text)).toEqual([
			"1 x MvM Cash Pack, MvM only",
		]);
		const long = await makeItem({ legacyId: 4021, name: "W".repeat(40) });
		const second = await makeOffer({ items: [{ itemId: long, quantity: 1 }] });
		expect((await read(`i:${second}`)).rows[0]?.text).toBe(
			`1 x ${"W".repeat(16)}.., MvM only`
		);
	});

	test("the longest title never cuts the money out of the confirm", async () => {
		const id = await makeOffer({ price: 100_000_000, title: "W".repeat(80) });
		await give(900_000_000);
		const { confirm, id: action } = await buyRowOf(id);
		expect(confirm).toStartWith(
			"You pay $1,000,000.00 now. Your balance after that: $8,000,000.00."
		);
		expect(action.length).toBeLessThanOrEqual(63);
	});

	test("the order row is off with the reason: money, not open, sold out", async () => {
		const dear = await makeOffer({ price: 1500 });
		const soon = await makeOffer({
			startsAt: new Date(Date.now() + 3 * HOUR + 30_000),
		});
		const gone = await makeOffer({ stock: 1 });
		await sellOut(gone);
		const pages = await Promise.all(
			[dear, soon, gone].map((id) => read(`o:${id}`))
		);
		expect(pages.map(({ rows }) => rows[0]?.off)).toEqual([true, true, true]);
		expect(pages[0]?.text).toContain("You need $3.00 more.");
		expect(pages[1]?.text).toContain("Not on sale yet. Opens in 3 h");
		expect(pages[2]?.text).toContain("Sold out.");
	});

	test("an offer for Titan+ players is off without Titan+ (#5185)", async () => {
		const itemId = await makeItem({ plusOnly: true });
		const id = await makeOffer({ items: [{ itemId, quantity: 1 }] });
		const without = await read(`o:${id}`);
		expect(without.rows[0]?.off).toBe(true);
		expect(without.text).toContain("Only Titan+ players can buy it.");
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { plusUntil: new Date(Date.now() + HOUR) } }
		);
		expect((await read(`o:${id}`)).rows[0]?.off).toBeFalsy();
	});

	test.each(["nope", "o:1", `o:${NOBODY}`, `i:${NOBODY}`])(
		"page %p is not there",
		async (page) => {
			expect(await codeOf(await sim.request("GET", pathOf(page)))).toBe(
				"404 NOT_FOUND"
			);
		}
	);
});

describe("ordering", () => {
	test("charges the price once and shows the order on the way", async () => {
		const id = await makeOffer({ stock: 3 });
		const answer = await pick(await buyActionOf(id));
		expect(answer.status).toBe(200);
		const { message, screen } = PlayerMenuActResponse.parse(
			await answer.json()
		);
		expect(message).toBe(
			"Ordered for $5.00, you have $7.00 left. Arrives in 1 day: Test crate"
		);
		expect(screen.page).toBe("");
		expect(screen.text).toContain("1 order on the way");
		expect(await ordersOfA()).toMatchObject([
			{ currency: "credits", price: 500, status: "queued" },
		]);
		expect((await profileOf()).credits).toBe(700);
		expect((await offerOf(id))?.stockRemaining).toBe(2);
		expect(await debits()).toBe(1);
	});

	test("a gem offer takes gems, not credits", async () => {
		const id = await makeOffer({ currency: "gems", price: 3 });
		const row = await buyRowOf(id);
		expect(row.confirm).toContain(
			"You pay 3 gems now. Your balance after that: 2 gems."
		);
		expect((await pick(row.id)).status).toBe(200);
		expect(await profileOf()).toMatchObject({ credits: 1200, gems: 2 });
	});

	test("the same confirm sent again, with its key or a new one, is one order", async () => {
		const action = await buyActionOf(await makeOffer({ stock: 5 }));
		const key = crypto.randomUUID();
		expect((await pick(action, { key })).status).toBe(200);
		expect((await pick(action, { key })).status).toBe(200);
		const again = await pick(action);
		expect(again.status).toBe(200);
		expect(PlayerMenuActResponse.parse(await again.json()).message).toContain(
			"Nothing more was charged"
		);
		expect(await ordersOfA()).toHaveLength(1);
		expect((await profileOf()).credits).toBe(700);
		expect(await debits()).toBe(1);
	});

	test("the same confirm in two requests at once is one order", async () => {
		const action = await buyActionOf(await makeOffer({ stock: 5 }));
		const answers = await Promise.all([pick(action), pick(action)]);
		expect(answers.map(({ status }) => status)).toContain(200);
		expect(await ordersOfA()).toHaveLength(1);
		expect((await profileOf()).credits).toBe(700);
		expect(await debits()).toBe(1);
	});

	test("a new page is a new order", async () => {
		const id = await makeOffer();
		expect((await pick(await buyActionOf(id))).status).toBe(200);
		expect((await pick(await buyActionOf(id))).status).toBe(200);
		expect(await ordersOfA()).toHaveLength(2);
		expect((await profileOf()).credits).toBe(200);
	});

	test.each([{ price: 600 }, { price: 400 }, { currency: "gems" as const }])(
		"changed to %p after the confirm: not charged",
		async (change) => {
			const id = await makeOffer();
			await give(1200, 1000);
			const action = await buyActionOf(id);
			await SupplyOfferModel.updateOne({ _id: id }, { $set: change });
			expect(await codeOf(await pick(action))).toBe("409 PRICE_CHANGED");
			await expectUntouched();
			expect((await profileOf()).gems).toBe(1000);
		}
	);

	test("sold out or ended after the confirm", async () => {
		const last = await makeOffer({ stock: 1 });
		const ending = await makeOffer();
		const [first, second] = [
			await buyActionOf(last),
			await buyActionOf(ending),
		];
		await sellOut(last);
		await SupplyOfferModel.updateOne(
			{ _id: ending },
			{ $set: { endsAt: new Date(Date.now() - 1000) } }
		);
		expect(await codeOf(await pick(first))).toBe("409 SOLD_OUT");
		expect(await codeOf(await pick(second))).toBe("409 SALE_ENDED");
		await expectUntouched();
	});

	test("the limit per player holds, also for an older confirm", async () => {
		const id = await makeOffer({ limitPeriod: "day", perPlayerLimit: 1 });
		const [first, second] = [await buyActionOf(id), await buyActionOf(id)];
		expect((await pick(first)).status).toBe(200);
		expect(await codeOf(await pick(second))).toBe("409 LIMIT_REACHED");
		expect((await profileOf()).credits).toBe(700);
		const { rows, text } = await read(`o:${id}`);
		expect(rows[0]?.off).toBe(true);
		expect(text).toContain("You reached the limit for today.");
	});

	test("the money was spent after the confirm", async () => {
		const id = await makeOffer({ stock: 2 });
		const action = await buyActionOf(id);
		await give(499);
		const answer = await pick(action);
		expect(answer.status).toBe(400);
		expect(await answer.text()).toContain(
			"You do not have $5.00. Nothing was charged."
		);
		await expectUntouched(499);
		expect((await offerOf(id))?.stockRemaining).toBe(2);
	});

	test("made up actions buy nothing", async () => {
		const id = await makeOffer();
		const nonce = "a".repeat(16);
		const codes = [
			["buy:everything", "404 NOT_FOUND"],
			[`buy:${id}:c0:${nonce}`, "404 NOT_FOUND"],
			[`buy:${id}:c500`, "404 NOT_FOUND"],
			[`buy:${id}:c1:${nonce}`, "409 PRICE_CHANGED"],
			[`buy:${NOBODY}:c500:${nonce}`, "404 OFFER_NOT_FOUND"],
		] as const;
		const answers = await Promise.all(
			codes.map(async ([action]) => codeOf(await pick(action)))
		);
		expect(answers).toEqual(codes.map(([, code]) => code));
		await expectUntouched();
	});

	test("purchases on the website count for the same limit", async () => {
		const action = await buyActionOf(await makeOffer());
		const { userId } = await profileOf();
		await RateLimitModel.create({
			count: 30,
			key: `commerce.purchase:u:${String(userId)}`,
			resetAt: new Date(Date.now() + 60_000),
		});
		expect(await codeOf(await pick(action))).toBe("429 RATE_LIMITED");
		await expectUntouched();
	});
});

describe("who may order", () => {
	test("not for a player who is elsewhere, a community server or a banned account", async () => {
		const action = await buyActionOf(await makeOffer());
		const body = bodyOf(action);
		const elsewhere = await createSimServer(app);
		const refused = [
			await elsewhere.request("GET", pathOf("")),
			await elsewhere.request("POST", "/player-menu", body),
		];
		expect(await Promise.all(refused.map(codeOf))).toEqual([
			"403 NOT_PRESENT",
			"403 NOT_PRESENT",
		]);
		const community = await createSimServer(app, { trust: "community" });
		const answer = await community.request("POST", "/player-menu", body);
		expect(answer.status).toBe(403);
		await UserModel.updateOne({ steamId: A }, { $set: { banned: true } });
		expect(await codeOf(await pick(action))).toBe("403 FORBIDDEN");
		await expectUntouched();
	});
});
