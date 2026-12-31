// Gem withdrawals as Refined Metal: off by default, never sent twice, and the
// gems only go back when Steam shows that the metal never left.
import { describe, expect, test } from "bun:test";

import { BackendError } from "../src/backend";
import { loadConfig } from "../src/config";
import { PayoutSender } from "../src/payouts";
import { OfferState, TradeStatus } from "../src/validator";
import { FakePayoutBackend, FakePayoutSteam } from "./fake-payouts";
import { captureLogger, metal, metals, OTHER, PARTNER } from "./fixtures";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

function setup(enabled = true) {
	const backend = new FakePayoutBackend();
	const steam = new FakePayoutSteam();
	const { logger } = captureLogger();
	const alerts: string[] = [];
	let now = Date.now();
	backend.now = () => now;
	steam.now = () => now;
	const start = (on = enabled) =>
		new PayoutSender({
			alert: (event) => alerts.push(event),
			backend,
			enabled: on,
			logger,
			now: () => now,
			retryBaseMs: 1,
			sleep: () => Promise.resolve(),
			steam,
		});
	return {
		advance: (ms: number) => {
			now += ms;
		},
		alerts,
		backend,
		only: () => {
			const [offer] = steam.offers.values();
			if (!offer) {
				throw new Error("nothing was sent");
			}
			return offer;
		},
		sender: start(),
		start,
		steam,
	};
}

describe("the switch", () => {
	test("is off with no env value set: nothing is claimed, nothing is sent", async () => {
		const { config } = loadConfig({
			BACKEND_URL: "https://titan.example.com",
			BOT_API_TOKEN: "tok_0123456789abcdef0123456789abcdef",
			BOT_HMAC_SECRET: "hmac_0123456789abcdef0123456789abcdef",
			BOT_STEAM_ID: "76561198000000001",
			STEAM_ACCOUNT_NAME: "titanbot",
		});
		expect(config.PAYOUTS_ENABLED).toBe(false);

		const { backend, sender, steam } = setup(config.PAYOUTS_ENABLED);
		const row = backend.add();
		await sender.tick();
		await sender.tick();
		expect(backend.calls).not.toContain("claim");
		expect(steam.sends).toBe(0);
		expect(row.state).toBe("approved");
	});

	test("off: an offer sent from the account is never taken for a withdrawal", async () => {
		const { backend, sender, start, steam } = setup(false);
		backend.add();
		await start(true).tick();
		const [offerId] = steam.offers.keys();
		expect(await sender.owns(offerId as string)).toBe(false);
		expect(await start(true).owns(offerId as string)).toBe(true);
	});

	test("switched off with an offer out: it is followed to the end, nothing new starts", async () => {
		const { backend, only, sender, start, steam } = setup();
		const first = backend.add();
		const second = backend.add();
		await sender.tick();
		only().state = OfferState.Accepted;
		await start(false).tick();
		expect(first.state).toBe("done");
		expect(second.state).toBe("approved");
		expect(steam.sends).toBe(1);
	});
});

describe("sending a withdrawal", () => {
	test("sends exactly the approved metal to the approved player, one at a time", async () => {
		const { alerts, backend, only, sender, steam } = setup();
		const first = backend.add();
		const second = backend.add({ refined: 2, steamId: OTHER });
		await sender.tick();
		expect(first).toMatchObject({ state: "sent", tradeOfferId: only().id });
		expect(only()).toMatchObject({
			itemsToReceive: 0,
			message: first.message,
			partner: PARTNER,
		});
		expect(only().itemsToGive).toHaveLength(3);
		expect(second.state).toBe("approved");
		expect(alerts).toEqual(["payout.needs_confirmation"]);
		expect(await sender.owns(only().id)).toBe(true);
		expect(await sender.owns("123")).toBe(false);

		await sender.tick();
		expect(second.state).toBe("sent");
		expect(steam.sends).toBe(2);
	});

	test("the player is told only after staff confirmed the offer, and once", async () => {
		const { backend, only, sender } = setup();
		const row = backend.add();
		await sender.tick();
		await sender.tick();
		expect(row.active).toBe(false);
		only().state = OfferState.Active;
		await sender.tick();
		await sender.tick();
		expect(row.active).toBe(true);
		expect(backend.calls.filter((c) => c === "active")).toHaveLength(1);
	});

	test("paid only when the exchange is complete", async () => {
		const { backend, only, sender, steam } = setup();
		const row = backend.add();
		await sender.tick();
		only().state = OfferState.InEscrow;
		await sender.tick();
		only().state = OfferState.Accepted;
		steam.tradeStatus = TradeStatus.Committed;
		await sender.tick();
		expect(row.state).toBe("sent");
		steam.tradeStatus = TradeStatus.Complete;
		await sender.tick();
		await sender.tick();
		expect(row.state).toBe("done");
		expect(backend.calls.filter((c) => c.startsWith("settle"))).toEqual([
			"settle:delivered",
		]);
	});

	test("an accepted trade without an end is reported once, and not while Steam holds it", async () => {
		const { backend, only, sender, steam } = setup();
		const row = backend.add();
		const reports = () => backend.calls.filter((c) => c.startsWith("accepted"));
		await sender.tick();
		only().state = OfferState.InEscrow;
		await sender.tick();
		only().state = OfferState.Accepted;
		steam.tradeStatus = TradeStatus.InEscrow;
		await sender.tick();
		expect(reports()).toEqual([]);

		steam.tradeStatus = TradeStatus.Committed;
		await sender.tick();
		await sender.tick();
		expect(reports()).toEqual(["accepted:open"]);
		expect(row).toMatchObject({ accepted: true, state: "sent" });

		steam.tradeStatus = TradeStatus.InEscrow;
		await sender.tick();
		await sender.tick();
		expect(reports()).toEqual(["accepted:open", "accepted:held"]);
		expect(row.accepted).toBe(false);
	});

	test("an accepted offer for which Steam shows no trade is reported too", async () => {
		const { backend, only, sender, steam } = setup();
		const row = backend.add();
		await sender.tick();
		only().state = OfferState.Accepted;
		steam.exchangeError = new Error("no trade id yet");
		await sender.tick();
		expect(row).toMatchObject({ accepted: true, state: "sent" });
		steam.exchangeError = null;
		await sender.tick();
		expect(row.state).toBe("done");
	});

	test("an offer that ends without a trade gives the gems back with the reason", async () => {
		for (const [state, reason] of [
			[OfferState.Declined, "DECLINED"],
			[OfferState.Expired, "EXPIRED"],
			[OfferState.Countered, "COUNTERED"],
			[OfferState.CanceledBySecondFactor, "NOT_CONFIRMED"],
			[OfferState.InvalidItems, "ITEMS_GONE"],
		] as const) {
			const { backend, only, sender } = setup();
			const row = backend.add();
			// biome-ignore lint/performance/noAwaitInLoops: one case after the other
			await sender.tick();
			only().state = state;
			await sender.tick();
			expect(row).toMatchObject({ reason, state: "returned" });
		}
	});

	test("a trade Steam rolled back goes to staff, the gems do not go back by themselves", async () => {
		const { backend, only, sender, steam } = setup();
		const row = backend.add();
		await sender.tick();
		only().state = OfferState.Accepted;
		steam.tradeStatus = TradeStatus.Failed;
		await sender.tick();
		expect(row).toMatchObject({ reason: "TRADE_FAILED", state: "review" });
	});

	test("an old offer is cancelled first and settled once Steam shows it", async () => {
		const { advance, backend, only, sender } = setup();
		const row = backend.add();
		await sender.tick();
		only().state = OfferState.Active;
		advance(3 * DAY + MINUTE);
		await sender.tick();
		expect(only().state).toBe(OfferState.Canceled);
		expect(row.state).toBe("sent");
		await sender.tick();
		expect(row).toMatchObject({ reason: "CANCELED", state: "returned" });
	});
});

describe("before anything is sent", () => {
	test("a trade hold sends nothing: the player's gives the gems back, the bot's goes to staff", async () => {
		for (const [escrow, reason, state] of [
			[{ me: 0, them: 15 }, "ESCROW", "returned"],
			[{ me: 15, them: 0 }, "BOT_ESCROW", "review"],
		] as const) {
			const { backend, sender, steam } = setup();
			steam.escrow = escrow;
			const row = backend.add();
			// biome-ignore lint/performance/noAwaitInLoops: one case after the other
			await sender.tick();
			expect(row).toMatchObject({ reason, state });
			expect(steam.sends).toBe(0);
		}
	});

	test("not enough metal: staff, not a smaller offer", async () => {
		const { backend, sender, steam } = setup();
		steam.metal = [metal(), metal()];
		const row = backend.add({ refined: 3 });
		await sender.tick();
		expect(row).toMatchObject({ reason: "NO_METAL", state: "review" });
		expect(steam.sends).toBe(0);
	});

	test("the metal cannot be read: nothing is claimed", async () => {
		const { backend, sender, steam } = setup();
		steam.inventoryError = new Error("inventory down");
		const row = backend.add();
		await sender.tick();
		expect(row.state).toBe("approved");
		steam.inventoryError = null;
		await sender.tick();
		expect(row.state).toBe("sent");
	});
});

describe("never sent twice", () => {
	test("Steam's answer was lost: the offer is found by its text, not sent again", async () => {
		const { alerts, backend, only, sender, steam } = setup();
		const row = backend.add();
		steam.sendMode = "lost";
		await sender.tick();
		expect(row.state).toBe("sending");
		expect(alerts).toEqual(["payout.send_unclear"]);
		await sender.tick();
		await sender.tick();
		expect(row).toMatchObject({ state: "sent", tradeOfferId: only().id });
		expect(steam.sends).toBe(1);
		// Staff still have to confirm it on the phone, and hear it once.
		expect(alerts).toEqual([
			"payout.send_unclear",
			"payout.needs_confirmation",
		]);
	});

	test("the send failed: staff after ten minutes, no second try, no refund", async () => {
		const { advance, backend, sender, steam } = setup();
		const row = backend.add();
		const waiting = backend.add();
		steam.sendMode = "failed";
		await sender.tick();
		await sender.tick();
		expect(row.state).toBe("sending");
		expect(waiting.state).toBe("approved");
		advance(11 * MINUTE);
		await sender.tick();
		expect(row).toMatchObject({ reason: "SEND_UNCLEAR", state: "review" });
		expect(steam.sends).toBe(1);
	});

	test("the bot stopped between the send and the record: the next one records it", async () => {
		const { alerts, backend, only, sender, start, steam } = setup();
		const row = backend.add();
		const sent = backend.payoutSent.bind(backend);
		backend.payoutSent = () =>
			Promise.reject(new BackendError(503, "UNAVAILABLE", "down"));
		await sender.tick();
		expect(row.state).toBe("sending");
		backend.payoutSent = sent;
		const next = start();
		expect(await next.owns(only().id)).toBe(true);
		expect(alerts).toEqual([]);
		await next.tick();
		expect(row.state).toBe("sent");
		expect(steam.sends).toBe(1);
		expect(alerts).toEqual(["payout.needs_confirmation"]);
	});

	test("an offer found after staff confirmed it asks for no confirmation", async () => {
		const { alerts, backend, only, sender, steam } = setup();
		const row = backend.add();
		steam.sendMode = "lost";
		await sender.tick();
		only().state = OfferState.Active;
		await sender.tick();
		expect(row.state).toBe("sent");
		expect(alerts).toEqual(["payout.send_unclear"]);
	});

	test("ticks at the same time send one offer", async () => {
		const { backend, sender, steam } = setup();
		backend.add();
		backend.add();
		await Promise.all([sender.tick(), sender.tick(), sender.tick()]);
		expect(steam.sends).toBe(1);
	});

	test("an offer with the same text but other items is never taken as paid", async () => {
		const { alerts, backend, only, sender, steam } = setup();
		const row = backend.add();
		steam.sendMode = "lost";
		await sender.tick();
		only().itemsToGive = metals(9);
		await sender.tick();
		expect(row).toMatchObject({
			offerIds: [only().id],
			reason: "OFFER_MISMATCH",
			state: "review",
		});
		expect(only().state).toBe(OfferState.Canceled);
		expect(alerts).toContain("payout.offer_mismatch");
	});

	test("the backend is down: no claim, no send", async () => {
		const { backend, sender, steam } = setup();
		backend.add();
		backend.outage = new BackendError(503, "UNAVAILABLE", "down");
		await sender.tick();
		expect(steam.sends).toBe(0);
	});

	test("a stopped bot sends nothing", async () => {
		const { backend, sender, steam } = setup();
		backend.add();
		await sender.stop(1);
		await sender.tick();
		expect(steam.sends).toBe(0);
	});
});
