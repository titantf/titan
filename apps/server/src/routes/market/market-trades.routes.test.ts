// HTTP-level checks of /api/market/trades: idempotent replay and concurrency
// of the trade send and accept (spend path), retried transitions, and the
// trade partner checks (secret rotation, private inventory, legacy ids).
import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	TradeOfferModel,
} from "@hype/db";

import { giveItem } from "../../services/market/market.fixtures";
import type { SessionUser } from "../../testing/session-users";
import { errorCode } from "../../testing/test-client";
import {
	credits,
	loadMarketRoutesSuite,
	MARKET_STEAM_BASE,
	makeRouteItem,
	ownerOf,
} from "./market-routes.fixtures";

const { call, makeOffer, makeUser } = await loadMarketRoutesSuite();

describe("trade accept (spend path)", () => {
	test("replayed send creates one offer; replayed accept swaps once", async () => {
		const alice = await makeUser({ credits: 1000 });
		const bob = await makeUser({ gems: 5 });
		const urlRes = await call("GET", "/trades/url", { user: bob });
		const url = (await urlRes.json()) as { partner: string; secret: string };
		const sendKey = randomUUID();
		// Credits never buy gems: refused before anything is stored.
		const creditsForGems = await call("POST", "/trades", {
			body: { ...url, myCredits: 2, theirGems: 1 },
			key: randomUUID(),
			user: alice,
		});
		expect(creditsForGems.status).toBe(400);
		expect(await creditsForGems.json()).toMatchObject({
			error: { code: "CREDITS_FOR_GEMS" },
		});
		const body = { ...url, myCredits: 2 };
		const sent = await call("POST", "/trades", {
			body,
			key: sendKey,
			user: alice,
		});
		const resent = await call("POST", "/trades", {
			body,
			key: sendKey,
			user: alice,
		});
		expect(sent.status).toBe(201);
		expect(resent.headers.get("idempotent-replayed")).toBe("true");
		expect(await TradeOfferModel.countDocuments({ senderId: alice.id })).toBe(
			1
		);
		const { id } = (await sent.json()) as { id: string };

		const key = randomUUID();
		const first = await call("POST", `/trades/${id}/accept`, {
			key,
			user: bob,
		});
		expect(first.status).toBe(200);
		const replay = await call("POST", `/trades/${id}/accept`, {
			key,
			user: bob,
		});
		expect(replay.status).toBe(200);
		expect(replay.headers.get("idempotent-replayed")).toBe("true");
		expect(await credits(alice)).toBe(800);
		expect(await credits(bob)).toBe(200);
		const bobProfile = await ProfileModel.findOne({ userId: bob.id }).lean();
		expect(bobProfile?.gems).toBe(5);
	});

	test("double-click accept with different keys executes once", async () => {
		const alice = await makeUser({ credits: 1000 });
		const bob = await makeUser({ gems: 5 });
		const { id } = await makeOffer(alice, bob);
		const results = await Promise.all(
			[0, 1, 2].map(() => call("POST", `/trades/${id}/accept`, { user: bob }))
		);
		// Every click reports the accepted trade (natural-key replay)…
		for (const res of results) {
			expect([200, 409]).toContain(res.status);
		}
		expect(results.filter((r) => r.status === 200).length).toBeGreaterThan(0);
		expect(await credits(alice)).toBe(800);
		expect(await credits(bob)).toBe(200);
		expect(
			await LedgerEntryModel.countDocuments({
				reason: "trade.give",
				userId: alice.id,
			})
		).toBe(1);
	});

	test("a retried transition with a fresh key reports the caller's own result, not NOT_FOUND", async () => {
		// frontend-trade-accept-retry-fresh-key: the accept committed but its
		// answer was lost; the retry (new key, e.g. after a reload) used to
		// get 404 NOT_FOUND although the items had moved.
		const alice = await makeUser({ credits: 1000 });
		const bob = await makeUser({ gems: 5 });
		const { id } = await makeOffer(alice, bob);
		const first = await call("POST", `/trades/${id}/accept`, { user: bob });
		expect(first.status).toBe(200);
		const retry = await call("POST", `/trades/${id}/accept`, { user: bob });
		expect(retry.status).toBe(200);
		expect(await retry.json()).toEqual({ id, status: "accepted" });
		expect(retry.headers.get("idempotent-replayed")).toBeNull();
		expect(await credits(alice)).toBe(800);
		expect(
			await LedgerEntryModel.countDocuments({
				reason: "trade.give",
				userId: alice.id,
			})
		).toBe(1);
		// Not for another action or another user.
		const decline = await call("POST", `/trades/${id}/decline`, { user: bob });
		expect(decline.status).toBe(404);
		const stranger = await makeUser({});
		const other = await call("POST", `/trades/${id}/accept`, {
			user: stranger,
		});
		expect(other.status).toBe(404);

		const second = await makeOffer(alice, bob);
		expect(
			(await call("POST", `/trades/${second.id}/cancel`, { user: alice }))
				.status
		).toBe(200);
		const cancelAgain = await call("POST", `/trades/${second.id}/cancel`, {
			user: alice,
		});
		expect(cancelAgain.status).toBe(200);
		expect(await cancelAgain.json()).toEqual({
			id: second.id,
			status: "cancelled",
		});
	});

	test("decline and accept race: one transition wins", async () => {
		const alice = await makeUser({ credits: 1000 });
		const bob = await makeUser({ gems: 5 });
		const { id } = await makeOffer(alice, bob);
		const [accept, decline] = await Promise.all([
			call("POST", `/trades/${id}/accept`, { user: bob }),
			call("POST", `/trades/${id}/decline`, { user: bob }),
		]);
		expect(
			[accept.status, decline.status].filter((s) => s === 200)
		).toHaveLength(1);
		const status = (await TradeOfferModel.findById(id).lean())?.status;
		expect(status === "accepted" ? 800 : 1000).toBe(await credits(alice));
	});
});

describe("trade partner checks", () => {
	const urlOf = async (u: SessionUser) =>
		(await (await call("GET", "/trades/url", { user: u })).json()) as {
			partner: string;
			secret: string;
		};
	const partnerInv = (viewer: SessionUser, partner: string, secret: string) =>
		call(
			"GET",
			`/trades/partner/inventory?partner=${partner}&secret=${secret}`,
			{ user: viewer }
		);

	test("valid trade URL → partner inventory; the pre-rotation secret is then rejected", async () => {
		const [viewer, partner] = [await makeUser(), await makeUser()];
		const item = await makeRouteItem();
		await giveItem(ownerOf(partner), item._id);
		const url = await urlOf(partner);
		const ok = await partnerInv(viewer, url.partner, url.secret);
		expect(ok.status).toBe(200);
		const body = (await ok.json()) as {
			canRequestCredits: boolean;
			items: unknown[];
			partner: { steamId: string };
		};
		expect(body.items).toHaveLength(1);
		expect(body.canRequestCredits).toBe(false);
		expect(JSON.stringify(body)).not.toContain(url.secret);

		const rotated = await call("POST", "/trades/url/regenerate", {
			user: partner,
		});
		expect(rotated.status).toBe(200);
		const { secret } = (await rotated.json()) as { secret: string };
		expect(secret).not.toBe(url.secret);
		const old = await partnerInv(viewer, url.partner, url.secret);
		expect(old.status).toBe(403);
		expect(await errorCode(old)).toBe("SECRET_MISMATCH");
		const check = await call(
			"GET",
			`/trades/partner?partner=${url.partner}&secret=${url.secret}`,
			{ user: viewer }
		);
		expect(((await check.json()) as { status: string }).status).toBe(
			"mismatch"
		);
		expect((await partnerInv(viewer, url.partner, secret)).status).toBe(200);
	});

	test("a private inventory → 403 PRIVATE_INVENTORY (status private)", async () => {
		const [viewer, partner] = [await makeUser(), await makeUser()];
		const url = await urlOf(partner);
		await ProfileModel.updateOne(
			{ userId: partner.id },
			{ $set: { "settings.privateInventory": true } }
		);
		const res = await partnerInv(viewer, url.partner, url.secret);
		expect(res.status).toBe(403);
		expect(await errorCode(res)).toBe("PRIVATE_INVENTORY");
		const check = await call(
			"GET",
			`/trades/partner?partner=${url.partner}&secret=${url.secret}`,
			{ user: viewer }
		);
		expect(((await check.json()) as { status: string }).status).toBe("private");
	});

	test("unknown partner → 404; a legacy numeric partner id resolves; an empty stored secret never matches", async () => {
		const [viewer, partner] = [await makeUser(), await makeUser()];
		const unknown = await partnerInv(
			viewer,
			String(new mongoose.Types.ObjectId()),
			"whatever"
		);
		expect(unknown.status).toBe(404);
		expect(await errorCode(unknown)).toBe("PARTNER_NOT_FOUND");

		const url = await urlOf(partner);
		// 777000 plus the partner's running number: unique per suite user.
		const legacyId =
			777_000 + Number(BigInt(partner.steamId) - MARKET_STEAM_BASE);
		await ProfileModel.updateOne(
			{ userId: partner.id },
			{ $set: { legacyId } }
		);
		const legacy = await partnerInv(viewer, String(legacyId), url.secret);
		expect(legacy.status).toBe(200);

		await ProfileModel.updateOne(
			{ userId: partner.id },
			{ $set: { secretKey: "" } }
		);
		const empty = await partnerInv(viewer, url.partner, "x");
		expect(empty.status).toBe(403);
		expect(await errorCode(empty)).toBe("SECRET_MISMATCH");
	});
});
