// `!lottery` (titantf/titan#1954): the open lottery, tickets for lucky coins at
// the website's price and limits, the last winners, and 18+ for all of it.
//
// Run: bun test src/services/game/player-menus/lottery.test.ts
import {
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	LedgerEntryModel,
	LotteryModel,
	LotteryTicketModel,
	mongoose,
	ProfileModel,
	RateLimitModel,
	UserModel,
} from "@hype/db";
import { PlayerMenuActResponse, PlayerMenuScreen } from "@hype/game-contract";

import type { App } from "../../../app";
import { setAgeChecksForTests } from "../../../lib/age-checks";
import { ensureOpenLottery } from "../../casino/lottery";
import { buyTickets } from "../../casino/lottery-play";
import {
	A,
	B,
	getJson,
	PLAYERS_CHAT_MODELS,
	resetPlayersChat,
} from "../players-chat/testing";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const DAY_MS = 86_400_000;

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([
		...PLAYERS_CHAT_MODELS,
		"BulkJob",
		"CasinoCounter",
		"IdempotencyRecord",
		"Lottery",
		"LotteryTicket",
		"RateLimit",
	]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	sim = await createSimServer(app);
	sim.connect(A);
	sim.connect(B);
	await sim.flush();
});

afterEach(() => setAgeChecksForTests(false));

const giveCoins = (luckycoins: number, steamId = A) =>
	ProfileModel.updateOne({ steamId }, { $set: { luckycoins } });

async function profileOf(steamId = A) {
	const profile = await ProfileModel.findOne({ steamId }).lean();
	if (!profile?.userId) {
		throw new Error(`no profile for ${steamId}`);
	}
	return {
		coins: profile.luckycoins ?? 0,
		id: String(profile.userId),
		steamId,
		userId: profile.userId,
	};
}

const pathOf = (page: string, steamId = A) =>
	`/players/${steamId}/menus/lottery?page=${encodeURIComponent(page)}`;

async function read(page = "", steamId = A): Promise<PlayerMenuScreen> {
	const { body, status } = await getJson(sim, pathOf(page, steamId));
	expect(status).toBe(200);
	return PlayerMenuScreen.parse(body);
}

const pick = (action: string, more: Record<string, unknown> = {}) =>
	sim.request("POST", "/player-menu", {
		action,
		key: crypto.randomUUID(),
		menu: "lottery",
		page: "buy",
		steamId: A,
		...more,
	});

async function codeOf(answer: Response): Promise<string> {
	const body = (await answer.json()) as { error: { code: string } };
	return `${answer.status} ${body.error.code}`;
}

const readCode = async (page: string, server = sim, steamId = A) =>
	codeOf(await server.request("GET", pathOf(page, steamId)));

async function buyAction(count: number): Promise<string> {
	const lottery = await ensureOpenLottery();
	return `buy:${String(lottery._id)}:${count}`;
}

const soldTickets = () => LotteryTicketModel.countDocuments({});

describe("the pages", () => {
	test("the first page: pot, time left, the player's tickets and coins", async () => {
		await giveCoins(25);
		const lottery = await ensureOpenLottery();
		await LotteryModel.updateOne(
			{ _id: lottery._id },
			{
				$set: {
					drawAt: new Date(Date.now() + 3 * DAY_MS + 60_000),
					itemCount: 2,
					pot: 123_456,
				},
			}
		);
		await giveCoins(3, B);
		await buyTickets(await profileOf(B), {
			amount: 3,
			lotteryId: String(lottery._id),
			start: 1,
		});
		await buyTickets(await profileOf(), {
			amount: 1,
			lotteryId: String(lottery._id),
			start: 7,
		});

		const screen = await read();
		expect(screen).toMatchObject({ site: "/arcade/lottery", title: "Lottery" });
		expect(screen.text.split("\n\n")).toEqual([
			"Pot: $1,234.56 in 2 items",
			"Draw in 3 d",
			"You have 1 of 4 tickets: 25.00% chance.",
			"Lucky coins: 24",
			"Winnings can't be withdrawn as TF2 items or money.",
		]);
		expect(screen.rows.map(({ id, off, text }) => [id, text, off])).toEqual([
			["buy", "Buy tickets", false],
			["mine", "Your tickets (1)", false],
			["won", "Last winners", false],
		]);
	});

	test("every amount says its price; what the coins do not pay is off", async () => {
		await giveCoins(25);
		const { rows } = await read("buy");
		expect(rows.map(({ off, text }) => [text, off])).toEqual([
			["1 ticket, 1 lucky coin", false],
			["10 tickets, 10 lucky coins", false],
			["25 tickets, 25 lucky coins", false],
			["50 tickets, 50 lucky coins", true],
			["100 tickets, 100 lucky coins", true],
			["500 tickets, 500 lucky coins", true],
			["Another amount", false],
		]);
		expect(rows[1]).toMatchObject({
			confirm: "Buy 10 tickets with random free numbers for 10 lucky coins?",
			id: await buyAction(10),
			kind: "act",
			yes: "Buy 10 tickets",
		});
	});

	test("never more than the website sells at once", async () => {
		await giveCoins(5000);
		const { rows } = await read("buy");
		expect(rows.at(-2)?.text).toBe("1,000 tickets, 1,000 lucky coins");
	});

	test("the player's own numbers, the ones in a row as one", async () => {
		await giveCoins(10);
		await giveCoins(10, B);
		const lotteryId = String((await ensureOpenLottery())._id);
		await buyTickets(await profileOf(B), { amount: 1, lotteryId, start: 5 });
		await buyTickets(await profileOf(), { amount: 3, lotteryId, start: 1 });
		await buyTickets(await profileOf(), { amount: 1, lotteryId, start: 10 });
		expect((await read("mine")).rows.map(({ text }) => text)).toEqual([
			"1 to 3, 10",
		]);
	});

	test("more numbers than a menu holds end with a hint", async () => {
		const lottery = await ensureOpenLottery();
		const { userId } = await profileOf();
		await LotteryTicketModel.insertMany(
			Array.from({ length: 300 }, (_, i) => ({
				lotteryId: lottery._id,
				ticket: 2_000_000 + i * 2,
				userId,
			}))
		);
		const { rows } = await read("mine");
		expect(rows).toHaveLength(60);
		expect(rows[0]?.text).toBe("2000000, 2000002, 2000004");
		expect(rows.at(-1)?.text).toBe("The rest is on the website");
	});

	test("the last winners; a private player has no name", async () => {
		const [me, other] = await Promise.all([profileOf(A), profileOf(B)]);
		await ProfileModel.updateOne({ steamId: B }, { $set: { name: "Bee" } });
		const drawn = (number: number, more: Record<string, unknown>) => ({
			clientSeed: "c",
			drawAt: new Date(Date.now() - DAY_MS),
			endedAt: new Date(Date.now() - DAY_MS),
			number,
			serverSeed: "s",
			serverSeedHash: String(number).repeat(64),
			status: "drawn",
			...more,
		});
		await LotteryModel.insertMany([
			drawn(1, { pot: 1250, winnerId: other.userId }),
			drawn(2, { pot: 900, rolledOverTo: new mongoose.Types.ObjectId() }),
			drawn(3, { pot: 100_000, winnerId: me.userId }),
		]);
		const names = async () => (await read("won")).rows.map(({ text }) => text);
		expect(await names()).toEqual([
			"$1,000.00 to you",
			"$9.00, rolled over",
			"$12.50 to Bee",
		]);
		await ProfileModel.updateOne(
			{ steamId: B },
			{ $set: { "settings.privateProfile": true } }
		);
		expect((await names()).at(-1)).toBe("$12.50 to A private player");
	});

	test.each(["nope", "buy:0", "buy:1001", "buy:x"])(
		"page %p is not there",
		async (page) => {
			expect(await readCode(page)).toBe("404 NOT_FOUND");
		}
	);
});

describe("buying tickets", () => {
	test("one coin a ticket, and the same confirm never pays twice", async () => {
		await giveCoins(25);
		const action = await buyAction(10);
		const key = crypto.randomUUID();
		const answers = [await pick(action, { key }), await pick(action, { key })];
		expect(answers.map(({ status }) => status)).toEqual([200, 200]);
		const { message, screen } = PlayerMenuActResponse.parse(
			await answers[0]?.json()
		);
		expect(message).toBe(
			"Bought 10 random tickets for 10 lucky coins. You now have 10 tickets."
		);
		expect(screen.page).toBe("");
		expect(screen.text).toContain("You have 10 of 10 tickets");
		expect(await soldTickets()).toBe(10);
		expect((await profileOf()).coins).toBe(15);
		expect(
			await LedgerEntryModel.countDocuments({
				reason: "casino.lottery.tickets",
			})
		).toBe(1);
	});

	test("two confirms at once never spend the same coins", async () => {
		await giveCoins(10);
		const action = await buyAction(10);
		const answers = await Promise.all([pick(action), pick(action)]);
		expect(answers.map(({ status }) => status).sort()).toEqual([200, 400]);
		expect(await soldTickets()).toBe(10);
		expect((await profileOf()).coins).toBe(0);
	});

	test("a typed amount shows its price first and buys nothing", async () => {
		await giveCoins(40);
		const typed = PlayerMenuActResponse.parse(
			await (await pick("amount", { text: " 37 " })).json()
		);
		expect(typed.message).toContain("37 lucky coins");
		expect(typed.screen.page).toBe("buy:37");
		expect(typed.screen.rows[0]).toMatchObject({
			confirm: "Buy 37 tickets with random free numbers for 37 lucky coins?",
			id: await buyAction(37),
			off: false,
		});
		expect(await soldTickets()).toBe(0);
		expect((await profileOf()).coins).toBe(40);
	});

	test.each(["0", "-5", "1.5", "1001", "many", "41"])(
		"the typed amount %p is refused",
		async (text) => {
			await giveCoins(40);
			expect(await codeOf(await pick("amount", { text }))).toBe(
				"400 BAD_REQUEST"
			);
		}
	);

	test("refused: no coins, too many tickets, a made up action, a drawn lottery", async () => {
		const action = await buyAction(1);
		expect(await codeOf(await pick(action))).toBe("400 INSUFFICIENT");
		await giveCoins(5000);
		expect(await codeOf(await pick(await buyAction(1001)))).toBe(
			"400 BAD_REQUEST"
		);
		expect(await codeOf(await pick(await buyAction(0)))).toBe(
			"400 BAD_REQUEST"
		);
		expect(await codeOf(await pick("buy:everything"))).toBe("404 NOT_FOUND");
		await LotteryModel.updateMany({}, { $set: { status: "drawn" } });
		expect(await codeOf(await pick(action))).toBe("409 LOTTERY_ENDED");
		expect(await soldTickets()).toBe(0);
		expect((await profileOf()).coins).toBe(5000);
	});

	test("purchases on the website count for the same limit", async () => {
		await giveCoins(10);
		const { id } = await profileOf();
		await RateLimitModel.create({
			count: 60,
			key: `casino.lottery.buy:u:${id}`,
			resetAt: new Date(Date.now() + 60_000),
		});
		expect(await codeOf(await pick(await buyAction(1)))).toBe(
			"429 RATE_LIMITED"
		);
		expect((await profileOf()).coins).toBe(10);
	});
});

describe("who may play", () => {
	test.each([null, "minor", "under16", "under18", "16plus"])(
		"age answer %p: no page and no purchase",
		async (ageBracket) => {
			await giveCoins(10);
			await UserModel.updateOne({ steamId: A }, { $set: { ageBracket } });
			setAgeChecksForTests(true);
			const refused = "403 ADULT_CONFIRMATION_REQUIRED";
			const pages = ["", "buy", "mine", "won"];
			expect(await Promise.all(pages.map((page) => readCode(page)))).toEqual(
				pages.map(() => refused)
			);
			expect(await codeOf(await pick(await buyAction(1)))).toBe(refused);
			expect(await codeOf(await pick("amount", { text: "1" }))).toBe(refused);
			expect(await soldTickets()).toBe(0);
			expect((await profileOf()).coins).toBe(10);
		}
	);

	test("a player who confirmed 18 or older may see it and buy", async () => {
		await giveCoins(10);
		await UserModel.updateOne(
			{ steamId: A },
			{ $set: { ageBracket: "18plus" } }
		);
		setAgeChecksForTests(true);
		expect((await read()).title).toBe("Lottery");
		expect((await pick(await buyAction(1))).status).toBe(200);
		expect(await soldTickets()).toBe(1);
	});

	test("not for a player who is elsewhere, a community server or a banned account", async () => {
		await giveCoins(10);
		const action = await buyAction(1);
		const body = {
			action,
			key: crypto.randomUUID(),
			menu: "lottery",
			page: "buy",
			steamId: A,
		};
		const elsewhere = await createSimServer(app);
		expect(await readCode("", elsewhere)).toBe("403 NOT_PRESENT");
		expect(
			await codeOf(await elsewhere.request("POST", "/player-menu", body))
		).toBe("403 NOT_PRESENT");
		const community = await createSimServer(app, { trust: "community" });
		const answer = await community.request("POST", "/player-menu", body);
		expect(answer.status).toBe(403);
		await UserModel.updateOne({ steamId: A }, { $set: { banned: true } });
		expect(await codeOf(await pick(action))).toBe("403 FORBIDDEN");
		expect(await soldTickets()).toBe(0);
	});
});
