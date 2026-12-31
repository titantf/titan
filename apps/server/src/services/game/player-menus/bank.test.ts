// `!bank` and `!keys` (titantf/titan#1954): the player's balances, what each
// currency is for, keys counted on Steam, and no way to pay from this menu.
//
// Run: bun test src/services/game/player-menus/bank.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { LedgerEntryModel, ProfileModel, RateLimitModel } from "@hype/db";
import { PlayerMenuScreen } from "@hype/game-contract";

import type { App } from "../../../app";
import {
	createFakeSteam,
	fakeSteamReader,
	steamItem,
} from "../../tf2/steam/testing/fake-steam";
import {
	A,
	getJson,
	PLAYERS_CHAT_MODELS,
	resetPlayersChat,
} from "../players-chat/testing";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const TF2_KEY = 5021;
const REFINED_METAL = 5002;
const CAN_NOT_COUNT =
	"Steam does not answer, so we can not count your keys now.";

const steam = createFakeSteam();

let app: App;
let sim: SimServer;
let keyUses: typeof import("./bank").keyUses;
let setDefaultSteamReader: typeof import("../../tf2/steam/default-reader").setDefaultSteamReader;

beforeAll(async () => {
	app = await setupGameTests([
		...PLAYERS_CHAT_MODELS,
		"IdempotencyRecord",
		"LedgerEntry",
		"RateLimit",
		"Stock",
	]);
	// They read the server's settings, which the setup above makes first.
	({ keyUses } = await import("./bank"));
	({ setDefaultSteamReader } = await import("../../tf2/steam/default-reader"));
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	await RateLimitModel.deleteMany({});
	steam.reset();
	// A new reader for every test: the last one remembers backpacks.
	setDefaultSteamReader(fakeSteamReader(steam));
	sim = await createSimServer(app);
	sim.connect(A);
	await sim.flush();
	await ProfileModel.updateOne(
		{ steamId: A },
		{ $set: { credits: 123_456, gems: 1200 } }
	);
});

afterAll(() => setDefaultSteamReader(null));

async function profileOf() {
	const profile = await ProfileModel.findOne({ steamId: A }).lean();
	if (!profile?.userId) {
		throw new Error(`no profile for ${A}`);
	}
	return {
		credits: profile.credits,
		gems: profile.gems,
		id: String(profile.userId),
	};
}

const pathOf = (page: string) =>
	`/players/${A}/menus/bank?page=${encodeURIComponent(page)}`;

async function read(page = ""): Promise<PlayerMenuScreen> {
	const { body, status } = await getJson(sim, pathOf(page));
	expect(status).toBe(200);
	return PlayerMenuScreen.parse(body);
}

const partsOf = ({ text }: PlayerMenuScreen) => text.split("\n\n");

async function codeOf(answer: Response): Promise<string> {
	const body = (await answer.json()) as { error: { code: string } };
	return `${answer.status} ${body.error.code}`;
}

describe("the pages", () => {
	test("the first page: balances, and Steam is not asked", async () => {
		const screen = await read();
		expect(screen).toMatchObject({ site: "/bank", title: "Bank" });
		expect(partsOf(screen)).toEqual([
			"Credits: $1,234.56",
			"Gems: 1,200",
			"TF2 keys: in your Steam backpack",
		]);
		expect(screen.rows.map(({ id, kind, text }) => [kind, id, text])).toEqual([
			["page", "credits", "What credits are for"],
			["page", "gems", "What gems are for"],
			["page", "keys", "Your TF2 keys"],
			["cmd", "exchange", "Exchange: gems to credits"],
		]);
		expect(steam.calls).toHaveLength(0);
	});

	test("credits and gems: the balance, the uses and the website's rate", async () => {
		const credits = await read("credits");
		expect(credits.title).toBe("Bank -> Credits");
		expect(partsOf(credits)[0]).toBe("You have $1,234.56.");

		const gems = await read("gems");
		expect(gems.title).toBe("Bank -> Gems");
		expect(partsOf(gems)[0]).toBe("You have 1,200 gems.");
		expect(gems.text).toEndWith(
			"1 gem is $0.30 in credits, so yours are $360.00."
		);
		expect(gems.rows).toMatchObject([{ id: "exchange", kind: "cmd" }]);
	});

	test("every page fits whole", async () => {
		steam.setPrivate(A);
		const screens = await Promise.all(
			["", "credits", "gems", "keys"].map((page) => read(page))
		);
		for (const { rows, text } of screens) {
			expect(text).not.toEndWith("..");
			expect(rows.some((row) => row.text.endsWith(".."))).toBe(false);
		}
	});

	test("an unknown page is not there", async () => {
		expect(await codeOf(await sim.request("GET", pathOf("nope")))).toStartWith(
			"404 "
		);
	});

	test("not for a player who is elsewhere", async () => {
		const elsewhere = await createSimServer(app);
		expect(await codeOf(await elsewhere.request("GET", pathOf("")))).toBe(
			"403 NOT_PRESENT"
		);
	});
});

describe("TF2 keys", () => {
	const gems = { gemsPerKey: 38_025, maxKeys: 20 };
	const open = {
		botOnline: true,
		enabled: true,
		exchange: { gemsPerKey: 0, maxKeys: 0 },
		keysPerMonth: 1,
		ordersPaused: false,
	};

	test("counts the keys the player can trade", async () => {
		steam.setBackpack(A, [
			steamItem({ defindex: TF2_KEY, id: 1 }),
			steamItem({ defindex: TF2_KEY, id: 2 }),
			{ ...steamItem({ defindex: TF2_KEY, id: 3 }), flag_cannot_trade: true },
			steamItem({ defindex: REFINED_METAL, id: 4 }),
		]);
		const screen = await read("keys");
		expect(screen).toMatchObject({
			site: "/bank/exchange",
			title: "Bank -> TF2 keys",
		});
		expect(partsOf(screen)[0]).toBe("You have 2 TF2 keys you can trade.");
	});

	test("a private inventory is not shown as no keys", async () => {
		steam.setPrivate(A);
		expect(partsOf(await read("keys"))[0]).toBe(
			"Your Steam inventory is private, so we can not count your keys."
		);
	});

	test("the page still opens when Steam does not answer", async () => {
		steam.failNext("network", "network", "network", "network");
		expect(partsOf(await read("keys"))[0]).toBe(CAN_NOT_COUNT);
	});

	test("shares the website's limit, and then does not ask Steam", async () => {
		const { id } = await profileOf();
		await RateLimitModel.create({
			count: 30,
			key: `tradebot.backpack:u:${id}`,
			resetAt: new Date(Date.now() + 60_000),
		});
		expect(partsOf(await read("keys"))[0]).toStartWith("You looked very often");
		expect(steam.calls).toHaveLength(0);
	});

	test("says only what keys can buy now", () => {
		expect(keyUses({ ...open, enabled: false })).toBe(
			"Our trade bot takes no keys right now."
		);
		expect(keyUses(open)).toBe("Titan+ is 1 key a month.");
		expect(keyUses({ ...open, exchange: gems, keysPerMonth: 2 })).toBe(
			"Titan+ is 2 keys a month. Or trade 1 key for 38,025 gems."
		);
	});

	test("offers no key trade while staff paused them or the bot is offline", () => {
		const selling = { ...open, exchange: gems };
		expect(keyUses({ ...selling, ordersPaused: true })).toBe(
			"Key trades are paused right now."
		);
		expect(keyUses({ ...selling, botOnline: false })).toBe(
			"Our trade bot is offline, so key trades are paused."
		);
	});
});

test("nothing can be paid from this menu, also not with a made up action", async () => {
	const before = await profileOf();
	const entries = await LedgerEntryModel.countDocuments({});
	const body = {
		action: "sell:100",
		key: crypto.randomUUID(),
		menu: "bank",
		page: "gems",
		steamId: A,
	};
	const first = await sim.request("POST", "/player-menu", body);
	expect(first.status).toBe(404);
	const again = await sim.request("POST", "/player-menu", body);
	expect(again.status).toBe(404);
	expect(await profileOf()).toEqual(before);
	expect(await LedgerEntryModel.countDocuments({})).toBe(entries);
});
