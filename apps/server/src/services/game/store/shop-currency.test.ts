// Items priced in gems in the in-game store and cart (#233).
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_currency?replicaSet=rs0 bun test src/services/game/store/shop-currency.test.ts
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	GameServerBudgetModel,
	GameServerModel,
	ProfileModel,
	ShopPurchaseModel,
	StoreItemModel,
} from "@hype/db";
import {
	type CatalogPage,
	type GameCart,
	StoreCartCheckoutPayload,
	StorePurchasePayload,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { addToCart } from "../../commerce/cart";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import {
	A,
	CONSUMABLE,
	join,
	only,
	profileOf,
	resetStore,
	SHOP_ITEM,
	STORE_MODELS,
	seedCatalog,
} from "./test-kit";

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([...STORE_MODELS, "CartVoucher"]);
}, 120_000);

beforeEach(resetStore);

/** A with $50 and `gems`, on a server whose Fancy Trail costs 20 gems. */
async function player(gems: number, gemsSpent?: number) {
	await seedCatalog();
	await StoreItemModel.updateOne(
		{ legacyId: SHOP_ITEM },
		{ currency: "gems", currencyPrice: 20, price: 0, sale: 0 }
	);
	const sim = await createSimServer(app);
	if (gemsSpent !== undefined) {
		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ $set: { "budgets.gemsSpent": gemsSpent } }
		);
	}
	const userId = await join(sim, A, 5000);
	if (!userId) {
		throw new Error("the player has no profile");
	}
	await ProfileModel.updateOne({ userId }, { $set: { gems } });
	return { sim, userId };
}

async function walletOf() {
	const profile = await profileOf(A);
	return [profile?.credits, profile?.gems];
}

describe("buying in the in-game store", () => {
	const buy = (payload: Record<string, unknown>) =>
		({ itemRef: String(SHOP_ITEM), quantity: 5, ...payload }) as const;

	test("5 copies cost 5 times the gems, without a bulk discount, once", async () => {
		const { sim } = await player(150);
		const row = sim.emit(
			"store.purchase",
			A,
			buy({ currency: "gems", expectedUnitPriceCents: 20 }),
			{ immediate: true }
		);
		const { responses, results } = await sim.flush({ duplicate: true });
		expect(only(results, sim, row.seq).result).toMatchObject({
			balanceCents: 50,
			currency: "gems",
			totalCents: 100,
		});
		expect(await walletOf()).toEqual([5000, 50]);
		expect(await ShopPurchaseModel.countDocuments()).toBe(1);
		expect(responses[0]?.body?.hot?.[A]?.["wallet.gems"]).toBe("50");
	});

	test("a server that shows the price as credits is refused", async () => {
		const { sim } = await player(150);
		const row = sim.emit(
			"store.purchase",
			A,
			buy({ expectedUnitPriceCents: 20 }),
			{ immediate: true }
		);
		const { results } = await sim.flush();
		expect(only(results, sim, row.seq).code).toBe("PRICE_CHANGED");
		expect(await walletOf()).toEqual([5000, 150]);
	});

	test("gems without the price that was shown are refused", async () => {
		const { sim } = await player(150);
		const row = sim.emit("store.purchase", A, buy({ currency: "gems" }), {
			immediate: true,
		});
		const { results } = await sim.flush();
		expect(only(results, sim, row.seq).code).toBe("PRICE_CHANGED");
		expect(await walletOf()).toEqual([5000, 150]);
	});

	test("lucky coins are no currency of the store (#1770)", () => {
		const currency = "luckycoins";
		expect(StorePurchasePayload.safeParse(buy({ currency })).success).toBe(
			false
		);
		expect(
			StoreCartCheckoutPayload.safeParse({
				expectedOther: [{ amount: 1, currency }],
				expectedTotalCents: "0",
			}).success
		).toBe(false);
	});
});

describe("the gems a server may spend in an hour", () => {
	const buyOne = async (sim: SimServer) => {
		const row = sim.emit(
			"store.purchase",
			A,
			{
				currency: "gems",
				expectedUnitPriceCents: 20,
				itemRef: String(SHOP_ITEM),
				quantity: 1,
			},
			{ immediate: true }
		);
		const { results } = await sim.flush();
		return only(results, sim, row.seq);
	};
	const spent = async (sim: SimServer) => {
		const row = await GameServerBudgetModel.findOne({
			serverId: sim.serverId,
		}).lean<{ gemsSpent?: number; storeSpentCents?: number }>();
		return [row?.gemsSpent ?? 0, row?.storeSpentCents ?? 0];
	};

	test("a purchase counts, and one over the limit takes nothing", async () => {
		const { sim } = await player(150, 30);
		expect((await buyOne(sim)).status).toBe("applied");
		expect(await buyOne(sim)).toMatchObject({
			code: "BUDGET_EXCEEDED",
			status: "rejected",
		});
		expect(await walletOf()).toEqual([5000, 130]);
		expect(await spent(sim)).toEqual([20, 0]);
	});

	test("a limit of 0 allows no gems at all", async () => {
		const { sim } = await player(150, 0);
		expect((await buyOne(sim)).code).toBe("BUDGET_EXCEEDED");
		expect(await walletOf()).toEqual([5000, 150]);
	});

	test("the gems of a cart count too, and a refused cart takes nothing", async () => {
		const { sim, userId } = await player(150, 50);
		const pay = async () => {
			await addToCart(userId, String(SHOP_ITEM), 2);
			await addToCart(userId, String(CONSUMABLE));
			const row = sim.emit(
				"store.cart.checkout",
				A,
				{
					expectedOther: [{ amount: 40, currency: "gems" }],
					expectedTotalCents: "500",
				},
				{ immediate: true }
			);
			const { results } = await sim.flush();
			return only(results, sim, row.seq);
		};
		expect((await pay()).status).toBe("applied");
		expect((await pay()).code).toBe("BUDGET_EXCEEDED");
		expect(await walletOf()).toEqual([4500, 110]);
		expect(await spent(sim)).toEqual([40, 500]);
	});
});

describe("a plugin that does not know prices in gems", () => {
	async function read<T>(sim: SimServer, path: string): Promise<T> {
		const res = await sim.request("GET", path);
		expect(res.status).toBe(200);
		return (await res.json()) as T;
	}
	const trail = (page: CatalogPage) =>
		page.items.find(({ id }) => id === String(SHOP_ITEM));

	test("gets no item that costs gems, and is told when one is gone", async () => {
		const { sim } = await player(0);
		const old = await read<CatalogPage>(sim, "/catalog?limit=60");
		const now = await read<CatalogPage>(sim, "/catalog?limit=60&gems=1");
		expect(trail(old)).toBeUndefined();
		expect(old.total).toBe(now.total - 1);
		expect(trail(now)).toMatchObject({ cur: "gems", p: 20, s: 0 });

		const since = Math.floor(Date.now() / 1000) - 600;
		const path = `/catalog?limit=60&since=${since}`;
		const gone = trail(await read<CatalogPage>(sim, path));
		expect(gone).toMatchObject({ gone: true, p: 0 });
		expect(gone).not.toHaveProperty("cur");
		expect(trail(await read<CatalogPage>(sim, `${path}&gems=1`))).toMatchObject(
			{ cur: "gems", p: 20 }
		);
	});

	test("shows the credits part of a cart and can not pay the gems", async () => {
		const { sim, userId } = await player(100);
		await addToCart(userId, String(SHOP_ITEM), 2);
		await addToCart(userId, String(CONSUMABLE));
		const path = `/players/${A}/cart`;
		const old = await read<GameCart>(sim, path);
		expect(old).toMatchObject({ count: 1, totalCents: "500" });
		expect(old.lines.map(({ ref }) => ref)).toEqual([String(CONSUMABLE)]);
		expect(old).not.toHaveProperty("other");
		expect(await read<GameCart>(sim, `${path}?gems=1`)).toMatchObject({
			count: 3,
			other: [{ amount: 40, balance: 100, currency: "gems", left: 60 }],
			totalCents: "500",
		});
		const row = sim.emit(
			"store.cart.checkout",
			A,
			{ expectedTotalCents: "500" },
			{ immediate: true }
		);
		const { results } = await sim.flush();
		expect(only(results, sim, row.seq).code).toBe("PRICE_CHANGED");
		expect(await walletOf()).toEqual([5000, 100]);
	});
});

describe("paying the cart in the game", () => {
	async function checkout(gems: number, payload: Record<string, unknown>) {
		const { sim, userId } = await player(gems);
		await addToCart(userId, String(SHOP_ITEM), 2);
		await addToCart(userId, String(CONSUMABLE));
		const row = sim.emit(
			"store.cart.checkout",
			A,
			{ expectedTotalCents: "500", ...payload },
			{ immediate: true }
		);
		const { results } = await sim.flush();
		return only(results, sim, row.seq);
	}
	const seen = { expectedOther: [{ amount: 40, currency: "gems" }] };

	test("credits and gems are paid together", async () => {
		expect((await checkout(100, seen)).result).toMatchObject({
			balanceCents: "4500",
			count: 3,
			other: [{ amount: 40, balance: 60, currency: "gems" }],
			totalCents: "500",
		});
		expect(await walletOf()).toEqual([4500, 60]);
	});

	test("too few gems: the credits stay too", async () => {
		expect((await checkout(39, seen)).code).toBe("INSUFFICIENT_FUNDS");
		expect(await walletOf()).toEqual([5000, 39]);
	});

	test("gems the player was not shown are not taken", async () => {
		expect((await checkout(100, {})).code).toBe("PRICE_CHANGED");
		expect(await walletOf()).toEqual([5000, 100]);
	});
});
