// Offers with an order code, and gifts, when something breaks in the middle: a
// restart, Steam away, a lost answer, the same offer twice, an offer that ended
// while the bot was off. Every order is paid once or not at all.
import { describe, expect, test } from "bun:test";

import { BackendError } from "../src/backend";
import { OfferProcessor } from "../src/processor";
import { OfferState } from "../src/validator";
import { FakeBackend } from "./fake-backend";
import { captureLogger, FakeSteam, key, offer, PARTNER } from "./fixtures";

type Call = "claim" | "completeDonation" | "fulfil" | "release";

/** Does its work, but the answer to these calls is lost on the way (once each). */
class LossyBackend extends FakeBackend {
	readonly lost = new Set<Call>();

	private async answer<T>(name: Call, done: Promise<T>): Promise<T> {
		const result = await done;
		if (this.lost.delete(name)) {
			throw new BackendError(503, "UNAVAILABLE", "no answer");
		}
		return result;
	}

	override claim(input: Parameters<FakeBackend["claim"]>[0]) {
		return this.answer("claim", super.claim(input));
	}

	override completeDonation(
		input: Parameters<FakeBackend["completeDonation"]>[0]
	) {
		return this.answer("completeDonation", super.completeDonation(input));
	}

	override fulfil(input: Parameters<FakeBackend["fulfil"]>[0]) {
		return this.answer("fulfil", super.fulfil(input));
	}

	override release(input: Parameters<FakeBackend["release"]>[0]) {
		return this.answer("release", super.release(input));
	}
}

/** The connection to Steam can drop, also right after an accept went through. */
class DroppingSteam extends FakeSteam {
	down = false;
	dropAfterAccept = false;

	private ask<T>(fn: () => Promise<T>): Promise<T> {
		return this.down ? Promise.reject(new Error("no connection")) : fn();
	}

	override accept(id: string) {
		return this.ask(() => {
			this.down = this.dropAfterAccept;
			return super.accept(id);
		});
	}

	override getExchange(id: string) {
		return this.ask(() => super.getExchange(id));
	}

	override getOffer(id: string) {
		return this.ask(() => super.getOffer(id));
	}
}

function setup() {
	const backend = new LossyBackend();
	const steam = new DroppingSteam();
	const { logger } = captureLogger();
	const alerts: string[] = [];
	const clock = { now: Date.now() };
	backend.now = () => clock.now;
	/** A new processor knows nothing of the last one: the bot after a restart. */
	const start = () =>
		new OfferProcessor({
			acceptWaitMs: 10_000,
			alert: (event) => alerts.push(event),
			backend,
			escrowPolicy: "decline",
			logger,
			now: () => clock.now,
			retryBaseMs: 1,
			retryMaxMs: 5,
			sleep: (ms) => {
				clock.now += ms;
				return Promise.resolve();
			},
			steam,
		});
	return { alerts, backend, clock, processor: start(), start, steam };
}

/** The bot stopped after the order was claimed and before the offer was accepted. */
async function claimed() {
	const made = setup();
	const order = made.backend.addOrder();
	const sent = made.steam.add(offer());
	await made.backend.claim({
		orderId: order.id,
		partner: PARTNER,
		tradeOfferId: sent.id,
	});
	return { ...made, order, sent };
}

/** Offer states in which the items never moved, with the reason the player reads. */
const ENDED: [string, number, string][] = [
	["cancelled", OfferState.Canceled, "STEAM_CANCELED"],
	["countered", OfferState.Countered, "STEAM_COUNTERED"],
	["declined", OfferState.Declined, "STEAM_DECLINED"],
	["expired", OfferState.Expired, "STEAM_EXPIRED"],
	["items gone", OfferState.InvalidItems, "STEAM_INVALID_ITEMS"],
	["not confirmed", OfferState.CanceledBySecondFactor, "STEAM_CANCELED_GUARD"],
];

describe("a restart in the middle of a payment", () => {
	test("the event, the sweep and the check of open orders at once: accepted and paid once", async () => {
		const { alerts, backend, order, sent, start, steam } = await claimed();
		const bot = start();
		await Promise.all([
			bot.handle(sent),
			bot.reconcile(),
			bot.handle(sent),
			bot.sweep([sent]),
			bot.reconcile(),
		]);
		await bot.reconcile();
		expect(steam.callsOf("accept")).toHaveLength(1);
		expect(backend.callsOf("fulfil")).toHaveLength(1);
		expect(backend.fulfilled).toHaveLength(1);
		expect(order.status).toBe("fulfilled");
		expect(alerts).toEqual([]);
	});

	test("Steam had accepted already, and the old event comes again: paid once", async () => {
		const { alerts, backend, order, sent, start, steam } = await claimed();
		steam.staffAccept(sent.id);
		steam.acceptMode = "error-but-accepted";
		const bot = start();
		await Promise.all([bot.reconcile(), bot.handle(sent)]);
		await bot.handle(sent);
		await start().reconcile();
		expect(backend.fulfilled).toHaveLength(1);
		expect(order.status).toBe("fulfilled");
		expect(alerts).toEqual([]);
	});

	test.each(ENDED)(
		"the offer ended while the bot was off (%s): nothing is paid, the next offer pays",
		async (_name, state, reason) => {
			const { alerts, backend, order, sent, start, steam } = await claimed();
			steam.add({ ...sent, state });
			const bot = start();
			await bot.reconcile();
			await bot.reconcile();
			expect(backend.callsOf("release").map((c) => c.args)).toEqual([
				{ orderId: order.id, reason, tradeOfferId: sent.id },
			]);
			expect(backend.fulfilled).toHaveLength(0);
			expect(order.status).toBe("pending");

			// A late event of the old offer changes nothing.
			await bot.handle(sent);
			expect(steam.callsOf("accept")).toHaveLength(0);
			const next = steam.add(offer());
			expect(await bot.handle(next)).toBe("fulfilled");
			expect(backend.fulfilled.map((f) => f.tradeOfferId)).toEqual([next.id]);
			expect(alerts).toEqual([]);
		}
	);
});

describe("an answer of the server is lost", () => {
	test("claim: the offer is accepted later, and only once", async () => {
		const { alerts, backend, clock, processor, steam } = setup();
		const order = backend.addOrder();
		const sent = steam.add(offer());
		backend.lost.add("claim");
		expect(await processor.handle(sent)).toBe("error");
		expect(order.status).toBe("accepted");
		expect(steam.callsOf("accept")).toHaveLength(0);
		clock.now += 61_000;
		expect(await processor.handle(sent)).toBe("fulfilled");
		expect(steam.callsOf("accept")).toHaveLength(1);
		expect(backend.callsOf("claim")).toHaveLength(1);
		expect(backend.fulfilled).toHaveLength(1);
		expect(alerts).toEqual([]);
	});

	test("payment: asked again, paid once, no alarm", async () => {
		const { alerts, backend, processor, start, steam } = setup();
		const order = backend.addOrder();
		const sent = steam.add(offer());
		backend.lost.add("fulfil");
		expect(await processor.handle(sent)).toBe("fulfilled");
		expect(backend.callsOf("fulfil")).toHaveLength(2);
		const bot = start();
		await bot.reconcile();
		expect(await bot.handle(sent)).toBe("ignored");
		expect(backend.fulfilled).toHaveLength(1);
		expect(order.status).toBe("fulfilled");
		expect(alerts).toEqual([]);
	});

	test("release: the order is open once more and the next offer pays it", async () => {
		const { alerts, backend, order, sent, start, steam } = await claimed();
		steam.add({ ...sent, state: OfferState.Expired });
		backend.lost.add("release");
		const bot = start();
		await bot.reconcile();
		await bot.reconcile();
		expect(backend.callsOf("release")).toHaveLength(1);
		expect(order.status).toBe("pending");
		const next = steam.add(offer());
		expect(await bot.handle(next)).toBe("fulfilled");
		expect(backend.fulfilled.map((f) => f.tradeOfferId)).toEqual([next.id]);
		expect(alerts).toEqual([]);
	});
});

describe("the connection to Steam drops", () => {
	test.each([
		["before the accept", false],
		["right after the accept", true],
	] as const)(
		"%s: the order waits for Steam and is paid once",
		async (_name, accepted) => {
			const { alerts, backend, processor, start, steam } = setup();
			const order = backend.addOrder();
			const sent = steam.add(offer());
			steam.down = !accepted;
			steam.dropAfterAccept = accepted;
			expect(await processor.handle(sent)).toBe("pending");
			await processor.reconcile();
			const bot = start();
			await bot.reconcile();
			expect(order).toMatchObject({
				status: "accepted",
				tradeOfferId: sent.id,
			});
			expect(backend.callsOf("release")).toHaveLength(0);
			expect(backend.callsOf("fulfil")).toHaveLength(0);

			steam.down = false;
			steam.dropAfterAccept = false;
			await bot.reconcile();
			await bot.reconcile();
			expect(steam.callsOf("accept")).toHaveLength(1);
			expect(backend.fulfilled).toHaveLength(1);
			expect(order.status).toBe("fulfilled");
			expect(alerts).toEqual([]);
		}
	);
});

describe("gifts", () => {
	const gift = () =>
		offer({
			itemsToReceive: [key({ market_hash_name: "Team Captain" })],
			message: "for the servers",
		});

	test.each(ENDED)(
		"the offer ended before the bot could accept it (%s): no gift is recorded",
		async (_name, state) => {
			const { alerts, backend, processor, start, steam } = setup();
			const sent = steam.add(gift());
			steam.down = true;
			expect(await processor.handle(sent)).toBe("error");
			expect(backend.donations.get(sent.id)?.state).toBe("accepting");
			steam.add({ ...sent, state });
			steam.down = false;
			const bot = start();
			await bot.reconcile();
			await bot.reconcile();
			expect(backend.donations.get(sent.id)?.state).toBe("released");
			expect(backend.callsOf("releaseDonation")).toHaveLength(1);
			expect(backend.callsOf("completeDonation")).toHaveLength(0);
			expect(alerts).toEqual([]);
		}
	);

	test("the answer to the record is lost: recorded once, no alarm", async () => {
		const { alerts, backend, processor, start, steam } = setup();
		const sent = steam.add(gift());
		backend.lost.add("completeDonation");
		expect(await processor.handle(sent)).toBe("donated");
		await start().reconcile();
		expect(steam.callsOf("accept")).toHaveLength(1);
		expect(backend.callsOf("completeDonation")).toHaveLength(2);
		expect(backend.donations.get(sent.id)?.state).toBe("received");
		expect(alerts).toEqual([]);
	});
});
