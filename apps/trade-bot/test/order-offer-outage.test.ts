// Offers the bot sends for orders: every way one can end, Steam away while one
// is open, and lost answers. No order is paid twice and no offer is sent twice.
import { describe, expect, test } from "bun:test";

import { BackendError } from "../src/backend";
import { OfferState } from "../src/validator";
import { type Row, setup } from "./fake-order-offers";

/** An offer that waits for the player. */
async function sent() {
	const made = setup();
	const row: Row = made.backend.add();
	await made.sender.tick();
	const offerId = row.tradeOfferId as string;
	expect(row.state).toBe("sent");
	return { ...made, offerId, row };
}

const ENDED: [string, number, string][] = [
	["cancelled", OfferState.Canceled, "STEAM_CANCELED"],
	["countered", OfferState.Countered, "STEAM_COUNTERED"],
	["declined", OfferState.Declined, "STEAM_DECLINED"],
	["expired", OfferState.Expired, "STEAM_EXPIRED"],
	["items gone", OfferState.InvalidItems, "STEAM_INVALID_ITEMS"],
	["not confirmed", OfferState.CanceledBySecondFactor, "STEAM_CANCELED_GUARD"],
];

describe("an offer that ends without a trade", () => {
	test.each(ENDED)(
		"%s: closed with the reason, not paid and not sent again",
		async (_name, state, reason) => {
			const { alerts, offerId, paid, row, sender, start, steam } = await sent();
			steam.set(offerId, state);
			await sender.tick();
			await sender.tick();
			await start().tick();
			expect(row).toMatchObject({ paidWith: null, reason, state: "closed" });
			expect(steam.asked).toHaveLength(1);
			expect(paid).toHaveLength(0);
			expect(alerts).toEqual([]);
		}
	);
});

describe("the connection to Steam drops", () => {
	test("an open offer waits, nothing new is sent, and a payment made meanwhile counts once", async () => {
		const { alerts, backend, offerId, paid, row, sender, steam } = await sent();
		const next = backend.add();
		steam.listError = new Error("no connection");
		steam.set(offerId, OfferState.Accepted);
		await sender.tick();
		await sender.tick();
		expect(row).toMatchObject({ state: "sent", tradeOfferId: offerId });
		expect(next.state).toBe("wanted");
		expect(backend.calls).not.toContain("release");
		expect(steam.asked).toHaveLength(1);

		steam.listError = null;
		await sender.tick();
		await sender.tick();
		expect(paid.map((p) => p.tradeOfferId)).toEqual([offerId]);
		expect(row).toMatchObject({ paidWith: offerId, state: "closed" });
		expect(next.state).toBe("sent");
		expect(steam.asked).toHaveLength(2);
		expect(alerts).toEqual([]);
	});
});

describe("an accepted offer", () => {
	test("Steam tells it more than once, and the bot restarts: paid once", async () => {
		const { alerts, offerId, paid, sender, start, steam } = await sent();
		steam.set(offerId, OfferState.Accepted);
		await Promise.all([sender.tick(), sender.owns(offerId), sender.tick()]);
		await sender.tick();
		await start().tick();
		expect(paid.map((p) => p.tradeOfferId)).toEqual([offerId]);
		expect(alerts).toEqual([]);
	});

	test("the server's answer to the payment is lost: asked again, paid once", async () => {
		const { alerts, backend, offerId, paid, row, sender, steam } = await sent();
		const answer = backend.orderOfferAccepted.bind(backend);
		let losses = 1;
		backend.orderOfferAccepted = async (input) => {
			const result = await answer(input);
			if (losses > 0) {
				losses -= 1;
				throw new BackendError(503, "DOWN", "no answer");
			}
			return result;
		};
		steam.set(offerId, OfferState.Accepted);
		await sender.tick();
		await sender.tick();
		expect(losses).toBe(0);
		expect(paid.map((p) => p.tradeOfferId)).toEqual([offerId]);
		expect(row).toMatchObject({ paidWith: offerId, state: "closed" });
		expect(alerts).toEqual([]);
	});
});
