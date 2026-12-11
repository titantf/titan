// SteamBot's SteamPort methods against a fake TradeOfferManager / TradeOffer:
// the last-line accept guard, the exchange check (nothing given, received
// asset ids remapped to new_assetid), cancelSentOffer and the call timeout.
import { afterEach, describe, expect, jest, test } from "bun:test";
import { EventEmitter } from "node:events";

import { loadConfig } from "../src/config";
import type { SteamFactories } from "../src/steam";
import { SteamBot } from "../src/steam";
import { captureLogger } from "./fixtures";

const KEY = {
	amount: 1,
	app_data: { def_index: "5021", quality: "6" },
	appid: 440,
	assetid: "111",
	contextid: "2",
	market_hash_name: "Mann Co. Supply Crate Key",
	marketable: true,
	tradable: true,
};

interface FakeOffer {
	accept: ReturnType<typeof jest.fn>;
	cancel: ReturnType<typeof jest.fn>;
	getExchangeDetails: ReturnType<typeof jest.fn>;
	id: string;
	isOurOffer: boolean;
	itemsToGive: unknown[];
	itemsToReceive: unknown[];
	tradeID?: string | null;
}

function fakeOffer(overrides: Partial<FakeOffer> = {}): FakeOffer {
	return {
		accept: jest.fn((_auto: boolean, cb: (e: null, s: string) => void) =>
			cb(null, "accepted")
		),
		cancel: jest.fn((cb: (e: null) => void) => cb(null)),
		getExchangeDetails: jest.fn(),
		id: "9001",
		isOurOffer: false,
		itemsToGive: [],
		itemsToReceive: [KEY],
		tradeID: "4242",
		...overrides,
	};
}

class FakeManager extends EventEmitter {
	pollInterval = 30_000;
	offers = new Map<string, FakeOffer>();
	/** Offer ids whose getOffer never calls back (hung Steam call). */
	readonly hung = new Set<string>();
	getOffer(id: string, cb: (err: Error | null, offer?: FakeOffer) => void) {
		if (this.hung.has(id)) {
			return;
		}
		const offer = this.offers.get(id);
		if (offer) {
			cb(null, offer);
		} else {
			cb(new Error("NoMatch"));
		}
	}
	// biome-ignore lint/style/useThisInClassMethods: the fake must have every method of the client it stands in for
	setCookies(_c: string[], cb: (err: Error | null) => void) {
		cb(null);
	}
	// biome-ignore lint/style/useThisInClassMethods: the fake must have every method of the client it stands in for
	shutdown() {
		// no-op
	}
}

function makeBot() {
	const { config } = loadConfig({
		BACKEND_URL: "https://hype.example.com",
		BOT_API_TOKEN: "tok_0123456789abcdef0123456789abcdef",
		BOT_HMAC_SECRET: "hmac_0123456789abcdef0123456789abcdef",
		BOT_STEAM_ID: "76561198000000001",
		DATA_DIR: "none",
		STEAM_ACCOUNT_NAME: "hypebot",
	});
	const manager = new FakeManager();
	const factories: SteamFactories = {
		client: () => new EventEmitter() as never,
		community: () => new EventEmitter() as never,
		manager: () => manager as never,
		totp: () => "ABCDE",
	};
	const bot = new SteamBot({
		config,
		factories,
		handlers: {
			onFatal: () => undefined,
			onNewOffer: () => undefined,
			onPollOffers: () => undefined,
			onReady: () => undefined,
			onSecret: () => undefined,
			onSecurityEvent: () => undefined,
		},
		logger: captureLogger().logger,
		tokens: {
			clear: () => undefined,
			read: () => null,
			write: () => undefined,
		},
	});
	return { bot, manager };
}

afterEach(() => {
	jest.useRealTimers();
});

describe("accept()", () => {
	test("accepts a pure receive offer", async () => {
		const { bot, manager } = makeBot();
		const offer = fakeOffer();
		manager.offers.set(offer.id, offer);
		expect(await bot.accept(offer.id)).toBe("accepted");
		expect(offer.accept).toHaveBeenCalledTimes(1);
	});

	test("refuses an offer that gives items or was sent by the bot (offer.accept never called)", async () => {
		const { bot, manager } = makeBot();
		const gives = fakeOffer({ id: "1", itemsToGive: [KEY] });
		const ours = fakeOffer({ id: "2", isOurOffer: true });
		manager.offers.set("1", gives);
		manager.offers.set("2", ours);
		await expect(bot.accept("1")).rejects.toThrow(
			"refusing to accept an offer that gives items"
		);
		await expect(bot.accept("2")).rejects.toThrow("refusing to accept");
		expect(gives.accept).not.toHaveBeenCalled();
		expect(ours.accept).not.toHaveBeenCalled();
	});
});

describe("getExchange()", () => {
	const details =
		(status: number, received: unknown[], given: unknown[]) =>
		(_failed: boolean, cb: (...a: unknown[]) => void) =>
			cb(null, status, new Date(), received, given);

	test("maps received items to their new asset ids", async () => {
		const { bot, manager } = makeBot();
		const offer = fakeOffer();
		offer.getExchangeDetails.mockImplementation(
			details(
				3,
				[
					{ ...KEY, new_assetid: "999" },
					{ ...KEY, assetid: "112" },
				],
				[]
			)
		);
		manager.offers.set(offer.id, offer);
		const exchange = await bot.getExchange(offer.id);
		expect(exchange.status).toBe(3);
		expect(exchange.tradeId).toBe("4242");
		expect(exchange.received.map((i) => i.assetid)).toEqual(["999", "112"]);
	});

	test("rejects when the exchange shows items given by the bot", async () => {
		const { bot, manager } = makeBot();
		const offer = fakeOffer();
		offer.getExchangeDetails.mockImplementation(details(3, [KEY], [KEY]));
		manager.offers.set(offer.id, offer);
		await expect(bot.getExchange(offer.id)).rejects.toThrow(
			"exchange shows items given by the bot"
		);
	});

	test("rejects an offer without a trade id yet (no exchange lookup)", async () => {
		const { bot, manager } = makeBot();
		const offer = fakeOffer({ tradeID: null });
		manager.offers.set(offer.id, offer);
		await expect(bot.getExchange(offer.id)).rejects.toThrow("no trade id yet");
		expect(offer.getExchangeDetails).not.toHaveBeenCalled();
	});
});

describe("cancelSentOffer()", () => {
	test("cancels only offers sent by the bot", async () => {
		const { bot, manager } = makeBot();
		const ours = fakeOffer({ id: "1", isOurOffer: true });
		const theirs = fakeOffer({ id: "2" });
		manager.offers.set("1", ours);
		manager.offers.set("2", theirs);
		await bot.cancelSentOffer("1");
		await bot.cancelSentOffer("2");
		expect(ours.cancel).toHaveBeenCalledTimes(1);
		expect(theirs.cancel).not.toHaveBeenCalled();
	});
});

describe("Steam call timeout", () => {
	test("a getOffer callback that never fires rejects after 30 s", async () => {
		jest.useFakeTimers();
		const { bot, manager } = makeBot();
		manager.hung.add("1");
		const pending = bot.getOffer("1");
		let settled = false;
		pending
			.catch(() => undefined)
			.finally(() => {
				settled = true;
			});
		jest.advanceTimersByTime(29_000);
		await Promise.resolve();
		expect(settled).toBe(false);
		jest.advanceTimersByTime(1500);
		await expect(pending).rejects.toThrow("getOffer timed out");
	});
});
