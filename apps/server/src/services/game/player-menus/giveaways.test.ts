// `!giveaways` (titantf/titan#1954): the running giveaways and joining one from
// the game, with the website's rules: 18 or older, one entry, never your own.
//
// Run: bun test src/services/game/player-menus/giveaways.test.ts
import {
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { ITEM_HOLD_MS } from "@hype/contracts/item-hold";
import {
	GiveawayEntryModel,
	GiveawayModel,
	ProfileModel,
	RateLimitModel,
	UserModel,
} from "@hype/db";
import { PlayerMenuActResponse, PlayerMenuScreen } from "@hype/game-contract";

import type { App } from "../../../app";
import { setAgeChecksForTests } from "../../../lib/age-checks";
import { createGiveaway } from "../../casino/giveaway";
import { joinGiveaway } from "../../casino/giveaway-join";
import {
	inventoryOf,
	makeStakeItems,
	makeUser,
	type TestUser,
} from "../../casino/test-helpers";
import { giveTestTradeBan } from "../../commerce/testing/trade-standing";
import { clearCache } from "../../stats/cache";
import {
	A,
	B,
	getJson,
	PLAYERS_CHAT_MODELS,
	resetPlayersChat,
} from "../players-chat/testing";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const GONE = "0123456789abcdef01234567";

let app: App;
let sim: SimServer;
let host: TestUser;

beforeAll(async () => {
	app = await setupGameTests([
		...PLAYERS_CHAT_MODELS,
		"Giveaway",
		"GiveawayEntry",
		"GiveawayItem",
	]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	clearCache();
	sim = await createSimServer(app);
	sim.connect(A);
	await sim.flush();
	host = await makeUser({}, "Hosty");
});

afterEach(() => {
	setAgeChecksForTests(false);
});

async function seed(
	more: { maxEntries?: number; message?: string; title?: string } = {},
	{ from = host, prices = [500] }: { from?: TestUser; prices?: number[] } = {}
): Promise<string> {
	const { id } = await createGiveaway(from, {
		durationSec: 3600,
		itemIds: await makeStakeItems(from, prices),
		maxEntries: 0,
		message: "",
		title: "Free hats",
		...more,
	});
	return id;
}

/**
 * The connected player, as the casino services know them; not a new account,
 * whose items are on hold for 3 days.
 */
async function playerA(): Promise<TestUser> {
	const profile = await ProfileModel.findOne({ steamId: A }).orFail().lean();
	await UserModel.collection.updateOne(
		{ _id: profile.userId },
		{ $set: { createdAt: new Date(Date.now() - 2 * ITEM_HOLD_MS) } }
	);
	return {
		id: String(profile.userId),
		name: "A",
		steamId: A,
		userId: profile.userId,
	};
}

/** Moves the end into the past; the list is cached for a moment. */
async function end(id: string, more: Record<string, unknown> = {}) {
	await GiveawayModel.updateOne(
		{ _id: id },
		{ $set: { endsAt: new Date(Date.now() - 1000), ...more } }
	);
	clearCache();
}

const pathOf = (page: string, steamId = A) =>
	`/players/${steamId}/menus/giveaways?page=${encodeURIComponent(page)}`;

async function read(page = ""): Promise<PlayerMenuScreen> {
	const { body, status } = await getJson(sim, pathOf(page));
	expect(status).toBe(200);
	return PlayerMenuScreen.parse(body);
}

async function refusedPage(page: string): Promise<string> {
	const { body, status } = await getJson<{ error: { code: string } }>(
		sim,
		pathOf(page)
	);
	return `${status} ${body.error.code}`;
}

const act = (
	action: string,
	{ key = crypto.randomUUID() as string, steamId = A } = {}
) =>
	sim.request("POST", "/player-menu", {
		action,
		key,
		menu: "giveaways",
		page: "",
		steamId,
	});

async function done(answer: Response): Promise<PlayerMenuActResponse> {
	expect(answer.status).toBe(200);
	return PlayerMenuActResponse.parse(await answer.json());
}

async function refused(answer: Response): Promise<string> {
	const body = (await answer.json()) as { error: { code: string } };
	return `${answer.status} ${body.error.code}`;
}

const entriesOf = (giveawayId: string) =>
	GiveawayEntryModel.countDocuments({ giveawayId });

const rowIds = (screen: PlayerMenuScreen) => screen.rows.map(({ id }) => id);

describe("the list", () => {
	test("says so when nothing runs", async () => {
		const screen = await read();
		expect(screen).toMatchObject({
			rows: [],
			site: "/arcade/giveaways",
			title: "Giveaways",
		});
		expect(screen.text).toContain("No giveaways right now.");
		expect(screen.text).toContain(
			"Winnings can't be withdrawn as TF2 items or money."
		);
	});

	test("prize, time left, entries, and which ones are joined or the player's own", async () => {
		const player = await playerA();
		const plain = await seed();
		const joined = await seed({}, { prices: [125_000] });
		const own = await seed({}, { from: player, prices: [250] });
		await end(await seed());
		await joinGiveaway(player, joined);
		await joinGiveaway(await makeUser(), joined);
		// Ends first, so it stands first.
		await GiveawayModel.updateOne(
			{ _id: joined },
			{ $set: { endsAt: new Date(Date.now() + 10.5 * 60_000) } }
		);
		clearCache();

		const screen = await read();
		expect(rowIds(screen)).toEqual([`g:${joined}`, `g:${plain}`, `g:${own}`]);
		expect(screen.rows.map(({ text }) => text)).toEqual([
			"Joined: $1,250, 10 min, 2 in",
			"$5.00, 59 min, 0 in",
			"Yours: $2.50, 59 min, 0 in",
		]);
		expect(screen.text).toContain("3 running, you joined 1.");
		expect(screen.text).toContain(
			"Winnings can't be withdrawn as TF2 items or money."
		);
	});
});

describe("one giveaway", () => {
	test("shows the prize, the host and how to join", async () => {
		const id = await seed(
			{ maxEntries: 100, message: "Have **fun** & share" },
			{ prices: [500, 750] }
		);
		const screen = await read(`g:${id}`);
		expect(screen.title).toBe("Giveaways -> Free hats");
		expect(screen.site).toBe(`/arcade/giveaways/${id}`);
		expect(screen.text).toContain("You are not in yet. Joining is free.");
		expect(screen.text).toContain("Prize: 2 items worth $12.50.");
		expect(screen.text).toContain("0 of 100 entries");
		expect(screen.text).toContain("Hosted by Hosty.");
		expect(rowIds(screen)).toEqual([`join:${id}`, `i:${id}`, `m:${id}`]);
		expect(screen.rows[0]).toMatchObject({ kind: "act", yes: "Join" });
		expect(screen.rows[0]?.confirm).toContain("for free");

		const items = await read(`i:${id}`);
		expect(items.rows.map(({ kind, text }) => [kind, text])).toEqual([
			["info", "$7.50 Item 1"],
			["info", "$5.00 Item 0"],
		]);
		expect((await read(`m:${id}`)).text).toBe("Have fun & share");
	});

	test("one that ended has no way to join", async () => {
		const id = await seed();
		await end(id);
		const screen = await read(`g:${id}`);
		expect(screen.text).toContain("The winner is drawn in a moment.");
		expect(rowIds(screen)).toEqual([]);
	});

	test("a page that is not there", async () => {
		expect(await refusedPage(`g:${GONE}`)).toBe("404 NOT_FOUND");
		expect(await refusedPage("g:1")).toBe("404 NOT_FOUND");
		expect(await refusedPage("nope")).toBe("404 NOT_FOUND");
	});
});

describe("joining", () => {
	test("enters the player once, however often they ask", async () => {
		const id = await seed();
		const key = crypto.randomUUID();
		const first = await done(await act(`join:${id}`, { key }));
		expect(first.message).toContain("You have entered this giveaway.");
		expect(first.screen.page).toBe(`g:${id}`);
		expect(first.screen.text).toContain("You are in.");
		expect(rowIds(first.screen)).toEqual([]);

		// The same confirm again answers the same; a new one is refused.
		expect((await done(await act(`join:${id}`, { key }))).message).toBe(
			first.message
		);
		expect(await refused(await act(`join:${id}`))).toBe("409 ENTERED");
		expect(await entriesOf(id)).toBe(1);
		expect((await GiveawayModel.findById(id).lean())?.entryCount).toBe(1);
	});

	test("two confirms at the same time make one entry", async () => {
		const id = await seed();
		const answers = await Promise.all([act(`join:${id}`), act(`join:${id}`)]);
		expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
		expect(await entriesOf(id)).toBe(1);
		expect((await GiveawayModel.findById(id).lean())?.entryCount).toBe(1);
	});

	test("the last entry draws the winner, who gets the prize once", async () => {
		const id = await seed({ maxEntries: 1 }, { prices: [500, 750] });
		expect((await read(`g:${id}`)).rows[0]?.confirm).toContain("last entry");
		const won = await done(await act(`join:${id}`));
		expect(won.message).toContain("You won this giveaway!");
		expect(won.screen.text).toContain("You won!");
		expect(await refused(await act(`join:${id}`))).toBe("409 ENDED");
		const { userId } = await playerA();
		expect(await inventoryOf(userId)).toHaveLength(2);
	});

	test("not the player's own, not an ended or unknown one", async () => {
		const own = await seed({}, { from: await playerA() });
		expect((await read(`g:${own}`)).text).toContain("This is your giveaway");
		expect(await refused(await act(`join:${own}`))).toBe("403 OWN");

		const ended = await seed();
		await end(ended);
		expect(await refused(await act(`join:${ended}`))).toBe("409 ENDED");
		expect(await refused(await act(`join:${GONE}`))).toBe("404 NOT_FOUND");
		expect(await refused(await act("join:all"))).toBe("400 BAD_REQUEST");
		expect(await GiveawayEntryModel.countDocuments()).toBe(0);
	});

	test("not with a trade ban", async () => {
		const id = await seed();
		const { userId } = await playerA();
		await giveTestTradeBan(userId, A);
		expect(await refused(await act(`join:${id}`))).toBe("403 TRADE_BANNED");
		expect(await entriesOf(id)).toBe(0);
	});

	test("30 tries a minute, as on the website", async () => {
		const id = await seed();
		const player = await playerA();
		await RateLimitModel.create({
			count: 29,
			key: `casino.giveaway.join:u:${player.id}`,
			resetAt: new Date(Date.now() + 60_000),
		});
		expect(await refused(await act(`join:${GONE}`))).toBe("404 NOT_FOUND");
		expect(await refused(await act(`join:${id}`))).toBe("429 RATE_LIMITED");
		expect(await entriesOf(id)).toBe(0);
	});
});

describe("who may see it", () => {
	const setAge = (ageBracket: string) =>
		playerA().then(({ userId }) =>
			UserModel.updateOne({ _id: userId }, { $set: { ageBracket } })
		);

	async function expectNoGiveaways(id: string) {
		const code = "403 ADULT_CONFIRMATION_REQUIRED";
		expect(await refusedPage("")).toBe(code);
		expect(await refusedPage(`g:${id}`)).toBe(code);
		expect(await refused(await act(`join:${id}`))).toBe(code);
		expect(await entriesOf(id)).toBe(0);
	}

	test("nobody who did not say they are 18 or older", async () => {
		const id = await seed();
		setAgeChecksForTests(true);
		await expectNoGiveaways(id);
	});

	test("nobody under 18", async () => {
		const id = await seed();
		await setAge("under18");
		setAgeChecksForTests(true);
		await expectNoGiveaways(id);
	});

	test("18 or older sees and joins them", async () => {
		const id = await seed();
		await setAge("18plus");
		setAgeChecksForTests(true);
		expect(rowIds(await read())).toEqual([`g:${id}`]);
		await done(await act(`join:${id}`));
		expect(await entriesOf(id)).toBe(1);
	});

	test("only a player on the server", async () => {
		const id = await seed();
		const elsewhere = await createSimServer(app);
		elsewhere.connect(B);
		await elsewhere.flush();
		expect((await getJson(sim, pathOf("", B))).status).toBe(403);
		expect((await act(`join:${id}`, { steamId: B })).status).toBe(403);
		expect(await entriesOf(id)).toBe(0);
	});
});
