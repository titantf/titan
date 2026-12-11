// Shared setup of the /api/market route suites (market-*.routes.test.ts):
// the app, a client prefixed with /api/market, traders with balances and
// the listing, mystery box and trade offer each spend path starts from.
// A suite awaits `loadMarketRoutesSuite()` at its top level (it adds hooks).
import { afterAll, beforeAll, expect } from "bun:test";
import { mongoose, ProfileModel } from "@hype/db";

import {
	giveItem,
	giveStakeItems,
	makeItem,
} from "../../services/market/market.fixtures";
import { clearTestDatabase, resetTestDatabase } from "../../testing/db";
import type { SessionUser } from "../../testing/session-users";
import { sessionUserFactory } from "../../testing/session-users";
import { loadTestApp } from "../../testing/test-app";
import { createTestClient } from "../../testing/test-client";

/** The suites' steamId block: user n is `MARKET_STEAM_BASE + n`. */
export const MARKET_STEAM_BASE = 76_561_198_200_000_000n;

/** The store item the route suites list, box and trade. */
export const makeRouteItem = (price = 1000) => makeItem(price, "Route Hat");

/** An inventory row owner for a signed-in user. */
export const ownerOf = (u: SessionUser) => ({
	steamId: u.steamId,
	userId: u.id,
});

export const credits = async (u: SessionUser) =>
	(await ProfileModel.findOne({ userId: u.id }).lean())?.credits ?? 0;

export async function loadMarketRoutesSuite() {
	const { app, authEnv } = await loadTestApp();
	const call = createTestClient(app, {
		origin: authEnv.origin,
		prefix: "/api/market",
	});
	const newUser = sessionUserFactory(authEnv, {
		steamIdBase: MARKET_STEAM_BASE,
	});
	/** A signed-in trader (`trader-<n>`) with the given balances. */
	const makeUser = (
		balances: { credits?: number; gems?: number } = {}
	): Promise<SessionUser> =>
		newUser("user", {
			name: (n) => `trader-${n}`,
			profile: { credits: balances.credits ?? 0, gems: balances.gems ?? 0 },
		});

	/** A listing of a fresh item by `seller` at `price` cents, created over HTTP. */
	async function makeListing(seller: SessionUser, price = 500) {
		const item = await makeRouteItem();
		const inv = await giveItem(ownerOf(seller), item._id);
		const res = await call("POST", "/listings", {
			body: { inventoryItemId: String(inv._id), price: price / 100 },
			user: seller,
		});
		expect(res.status).toBe(201);
		const { id } = (await res.json()) as { id: string };
		return { id, item };
	}

	/** A two-item mystery box by `seller`, created over HTTP; returns its id. */
	async function makeBox(seller: SessionUser, priceDollars = 25) {
		const item = await makeRouteItem();
		const itemIds = await giveStakeItems(ownerOf(seller), item._id, 2);
		const res = await call("POST", "/mysteryboxes", {
			body: { itemIds, name: "Route Box", price: priceDollars },
			user: seller,
		});
		expect(res.status).toBe(201);
		return ((await res.json()) as { id: string }).id;
	}

	/** An offer of 2 credits (nothing asked back) from `sender` to `partner`'s trade URL. */
	async function makeOffer(sender: SessionUser, partner: SessionUser) {
		const urlRes = await call("GET", "/trades/url", { user: partner });
		const url = (await urlRes.json()) as { partner: string; secret: string };
		const res = await call("POST", "/trades", {
			body: { ...url, myCredits: 2 },
			user: sender,
		});
		expect(res.status).toBe(201);
		return { id: ((await res.json()) as { id: string }).id, url };
	}

	beforeAll(async () => {
		await resetTestDatabase();
		await Promise.all(
			Object.values(mongoose.models).map((m) => m.createCollection())
		);
		await Promise.all(
			Object.values(mongoose.models).map((m) => m.syncIndexes())
		);
	}, 60_000);
	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	}, 60_000);

	return { call, makeBox, makeListing, makeOffer, makeUser };
}
