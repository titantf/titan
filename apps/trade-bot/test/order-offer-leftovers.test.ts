// Offers for orders when something went wrong before: a slow start, two offers
// for one order, one that no order knows, a restart while the server is away.
import { describe, expect, test } from "bun:test";

import { BackendError } from "../src/backend";
import { OfferState } from "../src/validator";
import { MINUTE, type Row, setup } from "./fake-order-offers";
import { keys } from "./fixtures";

/** Steam did not answer the send and the bot gave up on it. */
async function gaveUp(over: Partial<Row> = {}) {
	const made = setup();
	const { backend, clock, sender, steam } = made;
	steam.sendMode = "failed";
	const row = backend.add();
	await sender.tick();
	clock.now += 11 * MINUTE;
	await sender.tick();
	expect(row.state).toBe("failed");
	Object.assign(row, over);
	/** The bot looks for accepted offers every ten minutes. */
	const looks = async (times: number) => {
		for (let look = 0; look < times; look += 1) {
			clock.now += 11 * MINUTE;
			// biome-ignore lint/performance/noAwaitInLoops: one look after the other
			await sender.tick();
		}
	};
	return { ...made, looks, row };
}

describe("a send Steam did not answer", () => {
	test("the ten minutes start at the send, however long it took to get there", async () => {
		const { backend, clock, sender, steam } = setup();
		steam.sendMode = "failed";
		backend.onReady = () => {
			clock.now += 9 * MINUTE;
		};
		const row = backend.add();
		await sender.tick();
		clock.now += 9 * MINUTE;
		await sender.tick();
		expect(row.state).toBe("sending");
		clock.now += 2 * MINUTE;
		await sender.tick();
		expect(row).toMatchObject({ reason: "STEAM_UNAVAILABLE", state: "failed" });
	});
});

describe("an offer Steam shows after the bot gave up on it", () => {
	test("still open: it is ours, and taken back when the order needs it no more", async () => {
		const { alerts, looks, open, row, sender, steam } = await gaveUp();
		const late = steam.put({ message: row.message });
		expect(await sender.owns(late.id)).toBe(true);
		expect(row).toMatchObject({ state: "sent", tradeOfferId: late.id });
		await looks(1);
		expect(open().map((o) => o.id)).toEqual([late.id]);
		row.cancel = true;
		await looks(1);
		expect(row).toMatchObject({ reason: "NOT_NEEDED", state: "closed" });
		expect(open()).toHaveLength(0);
		expect(alerts).toEqual([]);
	});

	test("still open, and the order has another offer: taken back at once", async () => {
		const { alerts, open, row, sender, steam } = await gaveUp({
			offerIds: ["1"],
			state: "sent",
			tradeOfferId: "1",
		});
		const late = steam.put({ message: row.message });
		expect(await sender.owns(late.id)).toBe(true);
		expect(row.tradeOfferId).toBe("1");
		expect(open()).toHaveLength(0);
		expect(alerts).toEqual([]);
	});

	test("accepted: it pays the order, once", async () => {
		const { alerts, looks, paid, row, steam } = await gaveUp();
		const late = steam.put({
			message: row.message,
			state: OfferState.Accepted,
		});
		await looks(3);
		expect(paid.map((p) => p.tradeOfferId)).toEqual([late.id]);
		expect(row).toMatchObject({ paidWith: late.id, state: "closed" });
		expect(alerts).toEqual([]);
	});

	test.each(["failed", "extra"] as const)(
		"accepted, but the order is paid already (%s): held for staff, told once",
		async (state) => {
			const { alerts, looks, paid, row, steam } = await gaveUp({
				paidWith: "1",
				state,
			});
			steam.put({ message: row.message, state: OfferState.Accepted });
			await looks(3);
			expect(paid).toHaveLength(0);
			expect(row).toMatchObject({ paidWith: "1", state: "extra" });
			expect(alerts).toEqual(["order_offer.extra_payment"]);
		}
	);

	test("the same text, but it gives an item: not ours", async () => {
		const { backend, row, sender, steam } = await gaveUp();
		const theft = steam.put({ itemsToGive: keys(1), message: row.message });
		expect(await sender.owns(theft.id)).toBe(false);
		expect(backend.calls).not.toContain("match");
		expect(row).toMatchObject({ offerIds: [], state: "failed" });
	});

	test("the same text for another account: not ours", async () => {
		const { row, sender, steam } = await gaveUp();
		const other = steam.put({
			message: row.message,
			partner: "76561198000000099",
		});
		expect(await sender.owns(other.id)).toBe(false);
		expect(row.offerIds).toEqual([]);
	});

	test.each(["match", "sent"])(
		"no answer from the server (%s): not ours, an accepted one is asked for again",
		async (call) => {
			const { alerts, backend, looks, paid, row, sender, steam } =
				await gaveUp();
			backend.down.add(call);
			const late = steam.put({ message: row.message });
			expect(await sender.owns(late.id)).toBe(false);
			steam.set(late.id, OfferState.Accepted);
			await looks(1);
			expect(paid).toHaveLength(0);
			backend.down.clear();
			await looks(2);
			expect(paid.map((p) => p.tradeOfferId)).toEqual([late.id]);
			expect(alerts).toEqual([]);
		}
	);

	test("the server refuses it for the order: not ours, staff are told once", async () => {
		const { alerts, backend, looks, paid, row, sender, steam } = await gaveUp();
		backend.refusal = new BackendError(404, "ORDER_NOT_FOUND", "no");
		const late = steam.put({ message: row.message });
		expect(await sender.owns(late.id)).toBe(false);
		steam.set(late.id, OfferState.Accepted);
		await looks(3);
		expect(paid).toHaveLength(0);
		expect(alerts).toEqual(["order_offer.unknown_accepted"]);
	});
});

describe("accepted offers no order knows", () => {
	test("one of an order is no alarm, also after a restart", async () => {
		const { alerts, backend, clock, sender, start, steam } = setup();
		const row = backend.add();
		await sender.tick();
		steam.set(row.tradeOfferId, OfferState.Accepted);
		await sender.tick();
		clock.now += 11 * MINUTE;
		await start().tick();
		expect(backend.calls).toContain("known");
		expect(alerts).toEqual([]);
	});

	test("no answer from the server: asked again at the next look", async () => {
		const { alerts, backend, clock, sender, steam } = setup();
		steam.put({ message: "hello", state: OfferState.Accepted });
		backend.down.add("known");
		await sender.tick();
		expect(alerts).toEqual([]);
		backend.down.clear();
		clock.now += 11 * MINUTE;
		await sender.tick();
		expect(alerts).toEqual(["order_offer.unknown_accepted"]);
	});

	test("switched off and never used: Steam is not asked", async () => {
		const { alerts, backend, start, steam } = setup();
		steam.put({ message: "hello", state: OfferState.Accepted });
		await start(false).tick();
		expect(backend.calls).toEqual(["open"]);
		expect(alerts).toEqual([]);
	});
});

describe("two offers for one order", () => {
	test("both open and none recorded: one is kept, the other taken back", async () => {
		const { backend, open, start, steam } = setup();
		const row = backend.add({ state: "sending" });
		const first = steam.put({ message: row.message });
		steam.put({ message: row.message });
		await start().tick();
		expect(row).toMatchObject({ state: "sent", tradeOfferId: first.id });
		expect(open().map((o) => o.id)).toEqual([first.id]);
	});

	test("the second one is accepted: it pays, the open one is taken back", async () => {
		const { alerts, backend, open, paid, start, steam } = setup();
		const row = backend.add({ state: "sending" });
		steam.put({ message: row.message });
		const second = steam.put({
			message: row.message,
			state: OfferState.Accepted,
		});
		await start().tick();
		expect(paid.map((p) => p.tradeOfferId)).toEqual([second.id]);
		expect(open()).toHaveLength(0);
		expect(alerts).toEqual([]);
	});

	test("one the server never heard of is accepted: it pays the order", async () => {
		const { alerts, backend, open, paid, sender, steam } = setup();
		const row = backend.add();
		await sender.tick();
		const second = steam.put({
			message: row.message,
			state: OfferState.Accepted,
		});
		await sender.tick();
		expect(row.offerIds).toContain(second.id);
		expect(paid.map((p) => p.tradeOfferId)).toEqual([second.id]);
		expect(open()).toHaveLength(0);
		expect(alerts).toEqual([]);
	});

	test("both accepted: one pays, staff are told of the other", async () => {
		const { alerts, backend, paid, sender, steam } = setup();
		const row = backend.add();
		await sender.tick();
		const first = row.tradeOfferId;
		steam.set(first, OfferState.Accepted);
		steam.put({ message: row.message, state: OfferState.Accepted });
		await sender.tick();
		expect(paid.map((p) => p.tradeOfferId)).toEqual([first as string]);
		expect(alerts).toEqual(["order_offer.extra_payment"]);
	});

	test("the other cannot be taken back: staff are told", async () => {
		const { alerts, backend, paid, sender, steam } = setup();
		const row = backend.add();
		await sender.tick();
		steam.put({ message: row.message });
		steam.set(row.tradeOfferId, OfferState.Accepted);
		steam.cancelError = new Error("Offer is not active");
		await sender.tick();
		expect(paid).toHaveLength(1);
		expect(alerts).toEqual(["order_offer.extra_payment"]);
	});

	test("an accepted one with the same text that gives an item pays nothing", async () => {
		const { alerts, backend, paid, sender, steam } = setup();
		const row = backend.add();
		await sender.tick();
		const theft = steam.put({
			itemsToGive: keys(1),
			message: row.message,
			state: OfferState.Accepted,
		});
		await sender.tick();
		expect(paid).toHaveLength(0);
		expect(alerts).toEqual(["order_offer.mismatch"]);
		expect(row).toMatchObject({ state: "sent" });
		expect(await sender.owns(theft.id)).toBe(false);
	});
});

describe("an offer its order does not need cannot be taken back", () => {
	/** While it was being sent, the order was paid with another offer. */
	async function unneeded() {
		const made = setup();
		const { backend, sender, steam } = made;
		const row = backend.add();
		const ask = steam.askForItems.bind(steam);
		steam.askForItems = async (input) => {
			const sent = await ask(input);
			Object.assign(row, { paidWith: "1", state: "extra", tradeOfferId: "1" });
			return sent;
		};
		steam.cancelError = new Error("no connection");
		await sender.tick();
		const [offerId = ""] = row.offerIds;
		expect(steam.offers.get(offerId)?.state).toBe(OfferState.Active);
		return { ...made, offerId, row };
	}

	test("Steam is away for a while: it is closed as soon as Steam answers", async () => {
		const { alerts, open, paid, sender, steam } = await unneeded();
		await sender.tick();
		await sender.tick();
		expect(open()).toHaveLength(1);
		steam.cancelError = null;
		await sender.tick();
		expect(open()).toHaveLength(0);
		expect(steam.asked).toHaveLength(1);
		expect(paid).toHaveLength(0);
		expect(alerts).toEqual([]);
	});

	test.each([false, true])(
		"the player accepted it first (bot restarts: %p): staff are told once",
		async (restarts) => {
			const { alerts, clock, offerId, paid, row, sender, start, steam } =
				await unneeded();
			steam.set(offerId, OfferState.Accepted);
			const bot = restarts ? start() : sender;
			for (let look = 0; look < 3; look += 1) {
				clock.now += 11 * MINUTE;
				// biome-ignore lint/performance/noAwaitInLoops: one look after the other
				await bot.tick();
			}
			expect(paid).toHaveLength(0);
			expect(row).toMatchObject({ paidWith: "1", state: "extra" });
			expect(alerts).toEqual(["order_offer.extra_payment"]);
		}
	);
});

describe("a restart while the server is away", () => {
	test("an open offer is still ours; anything else is not", async () => {
		const { backend, sender, start, steam } = setup();
		const row = backend.add();
		await sender.tick();
		const sending = backend.add({ state: "sending" });
		const unrecorded = steam.put({ message: sending.message });
		const restarted = start();
		await restarted.load();
		backend.down.add("all");
		expect(await restarted.owns(row.tradeOfferId as string)).toBe(true);
		expect(await restarted.owns(unrecorded.id)).toBe(true);
		const foreign = steam.put({ message: "hello" });
		expect(await restarted.owns(foreign.id)).toBe(false);
		const theft = steam.put({ itemsToGive: keys(1), message: row.message });
		expect(await restarted.owns(theft.id)).toBe(false);
	});

	test("a start without an answer goes on: the next look asks again", async () => {
		const { backend, sender, start } = setup();
		const row = backend.add();
		await sender.tick();
		const restarted = start();
		backend.down.add("open");
		await restarted.load();
		backend.down.clear();
		expect(await restarted.owns(row.tradeOfferId as string)).toBe(true);
	});
});
