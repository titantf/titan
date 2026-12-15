// Donations mode: every receive-only offer is accepted from anyone; offers that
// ask the bot for items are declined and never accepted.
import { describe, expect, test } from "bun:test";

import { DonationProcessor } from "../src/donations";
import { OfferState } from "../src/validator";
import { captureLogger, FakeSteam, key, OTHER, offer } from "./fixtures";

const hat = {
	amount: 1,
	appid: 440,
	assetid: "42",
	contextid: "2",
	craftable: true,
	market_hash_name: "Team Captain",
	marketable: true,
	tradable: true,
};

function setup() {
	const steam = new FakeSteam();
	const { lines, logger } = captureLogger();
	const alerts: { event: string; fields: Record<string, unknown> }[] = [];
	let now = 1_000_000;
	const processor = new DonationProcessor({
		alert: (event, fields) => alerts.push({ event, fields }),
		logger,
		now: () => now,
		steam,
	});
	const audits = (event: string) =>
		lines.filter((l) => l.audit && l.event === event);
	return {
		advance: (ms: number) => {
			now += ms;
		},
		alerts,
		audits,
		processor,
		steam,
	};
}

describe("donations mode", () => {
	test("any receive-only offer is accepted: no code, any items, any partner", async () => {
		const { audits, processor, steam } = setup();
		const o = steam.add(
			offer({
				itemsToReceive: [
					hat,
					key(),
					{ ...hat, assetid: "43", tradable: false },
				],
				message: "",
				partner: OTHER,
			})
		);
		expect(await processor.handle(o)).toBe("accepted");
		expect(steam.callsOf("accept")).toHaveLength(1);
		expect(steam.callsOf("decline")).toHaveLength(0);
		const [line] = audits("offer.donation_accepted");
		expect(line).toMatchObject({
			itemCount: 3,
			partner: OTHER,
			tradeOfferId: o.id,
		});
		expect(line?.items).toContain("440/2 Team Captain");
	});

	test("items from other games and items without descriptions are accepted too", async () => {
		const { processor, steam } = setup();
		const o = steam.add(
			offer({
				glitched: true,
				itemsToReceive: [
					{ appid: 730, assetid: "9", contextid: "2" },
					{ appid: 440, assetid: "10", contextid: "2" },
				],
			})
		);
		expect(await processor.handle(o)).toBe("accepted");
	});

	test("an offer that asks for any bot item is declined, never accepted", async () => {
		const { audits, processor, steam } = setup();
		const o = steam.add(offer({ itemsToGive: [key()], itemsToReceive: [hat] }));
		expect(await processor.handle(o)).toBe("declined");
		expect(steam.callsOf("accept")).toHaveLength(0);
		expect(steam.offers.get(o.id)?.state).toBe(OfferState.Declined);
		expect(audits("offer.declined")[0]).toMatchObject({
			reason: "GIVES_ITEMS",
		});
	});

	test("an empty offer is declined", async () => {
		const { processor, steam } = setup();
		const o = steam.add(offer({ itemsToReceive: [] }));
		expect(await processor.handle(o)).toBe("declined");
		expect(steam.callsOf("accept")).toHaveLength(0);
	});

	test("sent, finished and already-handled offers are left alone", async () => {
		const { processor, steam } = setup();
		const ours = steam.add(offer({ isOurOffer: true }));
		const gone = steam.add(offer({ state: OfferState.Canceled }));
		expect(await processor.handle(ours)).toBe("ignored");
		expect(await processor.handle(gone)).toBe("ignored");
		const o = steam.add(offer());
		await processor.handle(o);
		expect(await processor.handle(o)).toBe("ignored");
		expect(steam.callsOf("accept")).toHaveLength(1);
	});

	test("Steam reports an error but the accept went through → counted as accepted", async () => {
		const { audits, processor, steam } = setup();
		steam.acceptMode = "error-but-accepted";
		const o = steam.add(offer({ itemsToReceive: [hat] }));
		expect(await processor.handle(o)).toBe("accepted");
		expect(audits("offer.donation_accepted")).toHaveLength(1);
	});

	test("a failed accept is retried on a later poll (after a minute)", async () => {
		const { advance, processor, steam } = setup();
		const o = steam.add(offer({ itemsToReceive: [hat] }));
		const accept = steam.accept.bind(steam);
		let failures = 1;
		steam.accept = (id) => {
			if (failures > 0) {
				failures -= 1;
				return Promise.reject(new Error("Steam is down"));
			}
			return accept(id);
		};
		expect(await processor.handle(o)).toBe("error");
		expect(await processor.handle(o)).toBe("ignored");
		advance(61_000);
		expect(await processor.handle(o)).toBe("accepted");
	});

	test("a confirmation request is never confirmed: alert, leave it", async () => {
		const { alerts, processor, steam } = setup();
		steam.acceptMode = "pending";
		const o = steam.add(offer({ itemsToReceive: [hat] }));
		expect(await processor.handle(o)).toBe("pending");
		expect(alerts.map((a) => a.event)).toEqual([
			"offer.donation_needs_confirmation",
		]);
	});

	test("the poll sweep handles active received offers only", async () => {
		const { processor, steam } = setup();
		const a = steam.add(offer({ itemsToReceive: [hat] }));
		const b = steam.add(offer({ state: OfferState.Accepted }));
		await processor.sweep([a, b]);
		expect(steam.callsOf("accept").map((c) => c.id)).toEqual([a.id]);
	});
});
