// biome-ignore-all lint/style/noExcessiveClassesPerFile: the fake client and fake manager are one test fixture for the Steam adapter
// Steam adapter: mapping from fake steam-tradeoffer-manager objects, and the
// SteamBot event wiring driven by fake steam-user / steamcommunity /
// TradeOfferManager emitters (no Steam login anywhere).
import { describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";

import { loadConfig } from "../src/config";
import type { SecurityEvent, SteamFactories } from "../src/steam";
import { mapItem, SteamBot, sessionSecrets, snapshotOffer } from "../src/steam";
import { isKeyItem, OfferState, precheckOffer } from "../src/validator";
import { captureLogger } from "./fixtures";

const KEY_ITEM = {
	amount: 1,
	app_data: { def_index: "5021", quality: "6" },
	appid: 440,
	assetid: "111",
	contextid: "2",
	descriptions: [{ value: "Used to open locked supply crates." }],
	market_hash_name: "Mann Co. Supply Crate Key",
	marketable: true,
	name: "Mann Co. Supply Crate Key",
	tradable: true,
};

const fakeTradeOffer = (overrides: Record<string, unknown> = {}) =>
	({
		created: new Date(1_700_000_000_000),
		fromRealTimeTrade: false,
		id: "5555",
		isGlitched: () => false,
		isOurOffer: false,
		itemsToGive: [],
		itemsToReceive: [KEY_ITEM],
		message: "HYPE-K7Q2-M9XA",
		partner: { getSteamID64: () => "76561198012345678" },
		state: 2,
		...overrides,
	}) as unknown as Parameters<typeof snapshotOffer>[0];

describe("steam adapter mapping", () => {
	test("maps TradeOffer objects to validator snapshots", () => {
		const snap = snapshotOffer(fakeTradeOffer());
		expect(snap).toEqual({
			createdAt: 1_700_000_000_000,
			fromRealTimeTrade: false,
			glitched: false,
			id: "5555",
			isOurOffer: false,
			itemsToGive: [],
			itemsToReceive: [
				{
					amount: 1,
					appid: 440,
					assetid: "111",
					contextid: "2",
					craftable: true,
					defIndex: "5021",
					market_hash_name: "Mann Co. Supply Crate Key",
					marketable: true,
					quality: "6",
					tradable: true,
				},
			],
			message: "HYPE-K7Q2-M9XA",
			partner: "76561198012345678",
			state: 2,
		});
		expect(precheckOffer(snap).ok).toBe(true);
	});

	test("an uncraftable key with the same name is not a key (offer-3)", () => {
		const uncraftable = mapItem({
			...KEY_ITEM,
			descriptions: [{ value: "( Not Usable in Crafting )" }],
			marketable: false,
		});
		expect(uncraftable.craftable).toBe(false);
		expect(isKeyItem(uncraftable)).toBe(false);
		expect(isKeyItem(mapItem(KEY_ITEM))).toBe(true);
	});

	test("missing descriptions stay missing (validator then retries, never accepts)", () => {
		const snap = snapshotOffer(
			fakeTradeOffer({
				created: new Date(),
				itemsToReceive: [{ appid: 440, assetid: "1", contextid: 2 }],
			})
		);
		expect(snap.itemsToReceive[0]?.market_hash_name).toBeUndefined();
		expect(snap.itemsToReceive[0]?.marketable).toBeUndefined();
		const pre = precheckOffer(snap);
		expect(!pre.ok && pre.decision.action).toBe("retry");
	});

	test("web session cookies and the access token are registered as secrets", () => {
		const jwt = "eyJhbGciOiJFZERTQSJ9.payload.signature";
		const secrets = sessionSecrets([
			"sessionid=abcdef0123456789",
			`steamLoginSecure=76561198000000000%7C%7C${jwt}`,
		]);
		expect(secrets).toContain("abcdef0123456789");
		expect(secrets).toContain(jwt);
	});
});

/* ------------------------------ SteamBot wiring --------------------------- */

class FakeClient extends EventEmitter {
	steamID: { getSteamID64: () => string } | null = null;
	logOns: unknown[] = [];
	webLogOns = 0;
	loggedOff = false;
	logOn(details: unknown) {
		this.logOns.push(details);
	}
	logOff() {
		this.loggedOff = true;
	}
	webLogOn() {
		if (!this.steamID) {
			// what steam-user does while disconnected
			throw new Error(
				"Cannot log onto steamcommunity.com without first being connected to Steam network"
			);
		}
		this.webLogOns += 1;
	}
}

class FakeManager extends EventEmitter {
	pollInterval = 30_000;
	cookies: string[][] = [];
	shut = false;
	setCookies(cookies: string[], cb: (err: Error | null) => void) {
		this.cookies.push(cookies);
		cb(null);
	}
	shutdown() {
		this.shut = true;
	}
}

const BOT = "76561198000000001";

function makeBot(
	env: Record<string, string> = {},
	token: string | null = "refresh-token-value"
) {
	const { config } = loadConfig({
		BACKEND_URL: "https://hype.example.com",
		BOT_API_TOKEN: "tok_0123456789abcdef0123456789abcdef",
		BOT_HMAC_SECRET: "hmac_0123456789abcdef0123456789abcdef",
		BOT_STEAM_ID: BOT,
		DATA_DIR: "none",
		STEAM_ACCOUNT_NAME: "hypebot",
		...env,
	});
	const client = new FakeClient();
	const community = new EventEmitter();
	const manager = new FakeManager();
	const events = {
		fatal: [] as { fields?: Record<string, unknown>; reason: string }[],
		ready: 0,
		secrets: [] as string[],
		security: [] as SecurityEvent[],
	};
	let stored = token;
	const factories: SteamFactories = {
		client: () => client as never,
		community: () => community as never,
		manager: () => manager as never,
		totp: () => "ABCDE",
	};
	const bot = new SteamBot({
		config,
		factories,
		handlers: {
			onFatal: (reason, fields) => events.fatal.push({ fields, reason }),
			onNewOffer: () => undefined,
			onPollOffers: () => undefined,
			onReady: () => {
				events.ready += 1;
			},
			onSecret: (v) => events.secrets.push(v),
			onSecurityEvent: (e) => events.security.push(e),
		},
		logger: captureLogger().logger,
		tokens: {
			clear: () => {
				stored = null;
			},
			read: () => stored,
			write: (t) => {
				stored = t;
			},
		},
	});
	return { bot, client, community, events, manager, token: () => stored };
}

describe("SteamBot fail-closed wiring (secrets-ops-fatal-paths)", () => {
	test("wrong account: fatal, polling disabled, a late webSession does nothing", () => {
		const { bot, client, events, manager } = makeBot();
		bot.start();
		client.steamID = { getSteamID64: () => "76561198999999999" };
		client.emit("loggedOn");
		expect(events.fatal.map((f) => f.reason)).toEqual(["wrong-steam-account"]);
		expect(manager.pollInterval).toBe(-1);
		expect(manager.shut).toBe(true);
		expect(client.loggedOff).toBe(true);
		// steam-user still emits webSession after logOff
		client.emit("webSession", "sid", ["sessionid=abcdef0123456789"]);
		expect(manager.cookies).toHaveLength(0);
		expect(events.ready).toBe(0);
		manager.emit("newOffer", {});
	});

	test("sessionExpired while disconnected does not throw (no crash loop)", () => {
		const { bot, client, community, manager } = makeBot();
		bot.start();
		client.steamID = { getSteamID64: () => BOT };
		client.emit("loggedOn");
		client.steamID = null; // CM disconnect
		client.emit("disconnected", 0, "gone");
		expect(() =>
			manager.emit("sessionExpired", new Error("401"))
		).not.toThrow();
		expect(() =>
			community.emit("sessionExpired", new Error("401"))
		).not.toThrow();
		expect(client.webLogOns).toBe(0);
		bot.shutdown();
	});

	test("webSession registers cookie secrets and starts polling", () => {
		const { bot, client, events, manager } = makeBot();
		bot.start();
		client.steamID = { getSteamID64: () => BOT };
		client.emit("loggedOn");
		client.emit("webSession", "sid", ["sessionid=abcdef0123456789"]);
		expect(manager.cookies).toHaveLength(1);
		expect(events.secrets).toContain("abcdef0123456789");
		expect(events.ready).toBe(1);
		bot.shutdown();
	});

	test("a live offer sent from the bot account is a compromise signal", () => {
		const { bot, events, manager } = makeBot();
		bot.start();
		manager.emit("offerList", {}, [{ id: "77", state: OfferState.Active }], []);
		manager.emit("sentOfferChanged", { id: "78", state: OfferState.Accepted });
		expect(events.security).toEqual([
			{ kind: "sent-offer", offerId: "77", state: OfferState.Active },
		]);
		bot.shutdown();
	});

	test("token-only mode: a rejected refresh token stops the bot (no password fallback)", () => {
		const { bot, client, events, token } = makeBot();
		bot.start();
		client.emit("error", Object.assign(new Error("Expired"), { eresult: 27 }));
		expect(events.fatal.map((f) => f.reason)).toEqual([
			"refresh-token-rejected",
		]);
		expect(token()).toBeNull();
		expect(client.logOns).toHaveLength(1);
	});

	test("no refresh token and no password: stop with a hint", () => {
		const { bot, client, events } = makeBot({}, null);
		bot.start();
		expect(events.fatal.map((f) => f.reason)).toEqual(["no-refresh-token"]);
		expect(client.logOns).toHaveLength(0);
	});

	test("kicked off by another login repeatedly → stop instead of flapping (single instance)", () => {
		const { bot, client, events } = makeBot();
		bot.start();
		for (let i = 0; i < 3; i += 1) {
			client.emit(
				"error",
				Object.assign(new Error("LoggedInElsewhere"), { eresult: 6 })
			);
		}
		expect(events.fatal.map((f) => f.reason)).toEqual([
			"logged-in-elsewhere-repeatedly",
		]);
	});
});
