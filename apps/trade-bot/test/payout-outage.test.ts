// Withdrawals whose offer is out while Steam or the server is away, or the bot
// restarts: the offer is never sent again, and the withdrawal ends once.
import { describe, expect, test } from "bun:test";

import { BackendError } from "../src/backend";
import { PayoutSender } from "../src/payouts";
import { OfferState } from "../src/validator";
import { FakePayoutBackend, FakePayoutSteam } from "./fake-payouts";
import { captureLogger } from "./fixtures";

const END = /^(settle|release)/;

/** A withdrawal whose offer is on Steam. */
async function sent() {
	const backend = new FakePayoutBackend();
	const steam = new FakePayoutSteam();
	const { logger } = captureLogger();
	const alerts: string[] = [];
	/** A new sender knows nothing of the last one: the bot after a restart. */
	const start = () =>
		new PayoutSender({
			alert: (event) => alerts.push(event),
			backend,
			enabled: true,
			logger,
			now: () => Date.now(),
			retryBaseMs: 1,
			sleep: () => Promise.resolve(),
			steam,
		});
	const row = backend.add();
	const sender = start();
	await sender.tick();
	const [offer] = steam.offers.values();
	if (!offer) {
		throw new Error("nothing was sent");
	}
	expect(row).toMatchObject({ state: "sent", tradeOfferId: offer.id });
	expect(alerts).toEqual(["payout.needs_confirmation"]);
	alerts.length = 0;
	/** What the bot told the server about the end of the withdrawal. */
	const ends = () => backend.calls.filter((c) => END.test(c));
	return { alerts, backend, ends, offer, row, sender, start, steam };
}

const ENDS = [
	["accepted", OfferState.Accepted, "settle:delivered", "done"],
	["cancelled", OfferState.Canceled, "settle:failed", "returned"],
	["countered", OfferState.Countered, "settle:failed", "returned"],
	["declined", OfferState.Declined, "settle:failed", "returned"],
	["expired", OfferState.Expired, "settle:failed", "returned"],
] as const;

describe.each(ENDS)("the offer is %s", (_name, state, call, end) => {
	test("while Steam is away: nothing is given back or sent, then it ends once", async () => {
		const { alerts, ends, offer, row, sender, start, steam } = await sent();
		offer.state = state;
		const read = steam.sentOffer.bind(steam);
		steam.sentOffer = () => Promise.reject(new Error("no connection"));
		await sender.tick();
		const bot = start();
		await bot.tick();
		expect(row.state).toBe("sent");
		expect(ends()).toEqual([]);

		steam.sentOffer = read;
		await bot.tick();
		await bot.tick();
		expect(row.state).toBe(end);
		expect(ends()).toEqual([call]);
		expect(steam.sends).toBe(1);
		expect(alerts).toEqual([]);
	});

	test("while the server is away: it ends once when the server is back", async () => {
		const { alerts, backend, ends, offer, row, sender, start, steam } =
			await sent();
		offer.state = state;
		backend.outage = new BackendError(503, "UNAVAILABLE", "down");
		await sender.tick();
		const bot = start();
		await bot.tick();
		expect(row.state).toBe("sent");

		backend.outage = null;
		await bot.tick();
		await bot.tick();
		expect(row.state).toBe(end);
		expect(ends()).toEqual([call]);
		expect(steam.sends).toBe(1);
		expect(alerts).toEqual([]);
	});

	test("the server's answer is lost: it still ends once", async () => {
		const { alerts, backend, ends, offer, row, sender, start, steam } =
			await sent();
		offer.state = state;
		const settle = backend.settlePayout.bind(backend);
		backend.settlePayout = async (input) => {
			await settle(input);
			throw new BackendError(503, "UNAVAILABLE", "no answer");
		};
		await Promise.all([sender.tick(), sender.tick()]);
		await start().tick();
		expect(row.state).toBe(end);
		expect(ends()).toEqual([call]);
		expect(steam.sends).toBe(1);
		expect(alerts).toEqual([]);
	});
});

describe("the server is away right after a restart", () => {
	const DOWN = new BackendError(503, "UNAVAILABLE", "down");

	test("the bot's own offer is no intruder's: it was named before Steam", async () => {
		const { backend, offer, start } = await sent();
		const bot = start();
		await bot.load();
		backend.outage = DOWN;
		expect(await bot.owns(offer.id)).toBe(true);
		expect(await bot.owns("123")).toBe(false);
	});

	test("nor is one the last run sent and could not record", async () => {
		const { backend, offer, row, start } = await sent();
		row.state = "sending";
		row.tradeOfferId = null;
		const bot = start();
		await bot.load();
		backend.outage = DOWN;
		expect(await bot.owns(offer.id)).toBe(true);
		offer.message = "something else";
		expect(await bot.owns(offer.id)).toBe(false);
	});

	test("an offer nobody could name is still not ours", async () => {
		const { backend, offer, start } = await sent();
		backend.outage = DOWN;
		const bot = start();
		await bot.load();
		expect(await bot.owns(offer.id)).toBe(false);
	});
});
