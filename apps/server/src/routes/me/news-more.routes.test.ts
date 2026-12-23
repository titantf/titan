// HTTP checks of /api/me/news (#1559) for the player's own trades, the Battle
// Passes, the arcade, the events and what waits to be claimed. The rules every
// section shares are in news.routes.test.ts.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { createHmac } from "node:crypto";

import { ADVENT_PLAY_SECONDS } from "@hype/contracts/advent-rules";
import { NEWS_PATH, type NewsSection } from "@hype/contracts/whats-new";
import { newsSchema } from "@hype/contracts/whats-new-schema";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	AdventClaimModel,
	CampaignModel,
	ContractRunModel,
	EventModel,
	GiveawayModel,
	LotteryModel,
	MarketSaleModel,
	mongoose,
	PLUS_LIFETIME,
	ProfileModel,
	RewardTicketWalletModel,
	SectionSeenModel,
	SessionModel,
	Tf2ListingModel,
	Tf2TradeCommentModel,
	TradeOfferModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");
const { makeCalendarAroundNow, setPlayed } = await import(
	"../../services/advent/testing"
);
const { utcDayKey } = await import("../../services/advent/rules");
const { clearCache } = await import("../../services/stats/cache");
const { offerLink, unusualCaptain } = await import(
	"../../services/tf2/trading/testing/board"
);
const { runOf, seedContract } = await import(
	"../../testing/contracts-hub-fixtures"
);

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

interface Device {
	cookie: string;
}
interface TestUser extends Device {
	id: string;
	steamId: string;
}

async function login(userId: string): Promise<Device> {
	const ctx = await auth.$context;
	const session = await ctx.internalAdapter.createSession(userId);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
	};
}

let seq = 0;
async function makeUser(): Promise<TestUser> {
	seq += 1;
	const steamId = String(76_561_198_340_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `more-${seq}`,
			steamId,
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		name: `more-${seq}`,
		steamId,
		userId: new mongoose.Types.ObjectId(user.id),
	});
	return { id: user.id, steamId, ...(await login(user.id)) };
}

const call = (method: string, path: string, as?: Device, body?: unknown) =>
	app.request(path, {
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		headers: {
			"content-type": "application/json",
			origin: ORIGIN,
			...(as ? { cookie: as.cookie } : {}),
		},
		method,
	});

/** The news as a request a minute later reads it: the lists are read again. */
async function read(as: Device) {
	clearCache("whats-new:");
	const res = await call("GET", NEWS_PATH, as);
	expect(res.status).toBe(200);
	return newsSchema.parse(await res.json());
}

const section = async (as: Device, id: NewsSection) =>
	(await read(as)).sections.find((one) => one.id === id);

const see = (as: Device, id: NewsSection, at: string) =>
	call("PUT", `${NEWS_PATH}/seen`, as, { at, section: id });

const oid = (id?: string) => new mongoose.Types.ObjectId(id);
const inMs = (ms: number) => new Date(Date.now() + ms);

const sale = (
	sides: { buyer?: TestUser; seller?: TestUser },
	source: "buy_order" | "listing"
) =>
	MarketSaleModel.create({
		buyerId: oid(sides.buyer?.id),
		itemId: oid(),
		price: 100,
		sellerId: oid(sides.seller?.id),
		soldAt: new Date(),
		source,
	});

let round = 0;
function giveaway(hostId = oid(), extra: Record<string, unknown> = {}) {
	round += 1;
	return GiveawayModel.create({
		clientSeed: "client",
		durationSec: 3600,
		endsAt: inMs(HOUR),
		hostId,
		number: round,
		serverSeed: `server-${round}`,
		serverSeedHash: "h".repeat(64),
		title: "Hats",
		...extra,
	});
}

const trade = (owner: TestUser) =>
	Tf2ListingModel.create({
		bumpedAt: new Date(),
		commentCount: 1,
		haves: [unusualCaptain("1")],
		note: "",
		ownerId: oid(owner.id),
		ownerSteamId: owner.steamId,
		tradeOfferUrl: offerLink(owner.steamId),
		wants: [{ kind: "offers", text: "any" }],
	});

const comment = (author: TestUser, postId: ReturnType<typeof oid>) =>
	Tf2TradeCommentModel.create({
		authorId: oid(author.id),
		authorSteamId: author.steamId,
		body: "I have one",
		postId,
		postKind: "listing",
	});

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all([
		UserModel.init(),
		ProfileModel.init(),
		SessionModel.init(),
		SectionSeenModel.init(),
	]);
}, 60_000);

beforeEach(async () => {
	await clearTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("your trades", () => {
	test("an offer you got counts until it is answered, then its sender hears", async () => {
		const [me, you] = [await makeUser(), await makeUser()];
		const offer = await TradeOfferModel.create({
			money: 100,
			partnerId: oid(me.id),
			senderId: oid(you.id),
		});
		const id = String(offer._id);
		expect((await section(me, "offers"))?.ids).toEqual([id]);
		expect((await read(you)).sections).toEqual([]);

		await TradeOfferModel.updateOne(
			{ _id: offer._id },
			{ $set: { endedAt: new Date(), status: "declined" } }
		);
		expect((await read(me)).sections).toEqual([]);
		expect((await section(you, "answers"))?.ids).toEqual([id]);
	});

	test("an offer you took back yourself is no answer", async () => {
		const me = await makeUser();
		await TradeOfferModel.create({
			endedAt: new Date(),
			money: 100,
			partnerId: oid(),
			senderId: oid(me.id),
			status: "cancelled",
		});
		expect((await read(me)).sections).toEqual([]);
	});

	test("your listing sold and your buy order filled, not what you did yourself", async () => {
		const me = await makeUser();
		const sold = await sale({ seller: me }, "listing");
		const bought = await sale({ buyer: me }, "buy_order");
		await sale({ buyer: me }, "listing");
		await sale({ seller: me }, "buy_order");
		const { sections } = await read(me);
		expect(sections.map(({ id, ids }) => [id, ids])).toEqual([
			["bought", [String(bought._id)]],
			["sold", [String(sold._id)]],
		]);
	});

	test("a trade others commented on counts once, your own comment does not", async () => {
		const [me, you] = [await makeUser(), await makeUser()];
		const [asked, quiet] = [await trade(me), await trade(me)];
		await comment(you, asked._id);
		await comment(you, asked._id);
		await comment(me, quiet._id);
		const outpost = await section(me, "outpost");
		expect(outpost?.count).toBe(1);
		expect(outpost?.ids).toEqual([String(asked._id)]);
		expect((await read(you)).sections).toEqual([]);
	});

	test("seen on one device clears on the other", async () => {
		const desktop = await makeUser();
		const phone = await login(desktop.id);
		await sale({ seller: desktop }, "listing");
		const before = await section(phone, "sold");
		expect(before?.count).toBe(1);
		await see(desktop, "sold", before?.at ?? "");
		expect(await section(phone, "sold")).toBeUndefined();
	});
});

describe("passes, arcade and events", () => {
	test("a pass counts once it opens", async () => {
		const user = await makeUser();
		const pass = { endsAt: inMs(30 * DAY), startsAt: new Date() };
		const open = await CampaignModel.create({
			...pass,
			name: "Winter",
			slug: "winter",
		});
		await CampaignModel.create({
			...pass,
			name: "Spring",
			slug: "spring",
			startsAt: inMs(DAY),
		});
		await CampaignModel.create({
			...pass,
			enabled: false,
			name: "Draft",
			slug: "draft",
		});
		expect((await section(user, "battlepass"))?.ids).toEqual([
			String(open._id),
		]);
	});

	test("a giveaway you can join counts, not your own and not one that ended", async () => {
		const user = await makeUser();
		const open = await giveaway();
		await giveaway(oid(user.id));
		await giveaway(oid(), { endsAt: new Date(), status: "ended" });
		expect((await section(user, "giveaways"))?.ids).toEqual([String(open._id)]);
	});

	test("a new lottery round counts in the arcade", async () => {
		const user = await makeUser();
		await LotteryModel.create({
			clientSeed: "client",
			drawAt: inMs(7 * DAY),
			number: 1,
			serverSeed: "server",
			serverSeedHash: "h".repeat(64),
		});
		expect((await section(user, "arcade"))?.ids).toEqual(["/arcade/lottery"]);
	});

	test("an event of the next days counts, a hidden or far one does not", async () => {
		const user = await makeUser();
		const event = { endAt: inMs(2 * DAY), startAt: inMs(DAY) };
		const soon = await EventModel.create({ ...event, title: "Soon" });
		await EventModel.create({ ...event, pending: true, title: "Asked" });
		await EventModel.create({
			...event,
			hostId: oid(user.id),
			title: "My own",
		});
		await EventModel.create({
			...event,
			parentId: soon._id,
			title: "Soon, once more",
		});
		await EventModel.create({
			endAt: inMs(31 * DAY),
			startAt: inMs(30 * DAY),
			title: "Next month",
		});
		expect((await section(user, "events"))?.ids).toEqual([String(soon._id)]);
	});
});

describe("something to claim", () => {
	test("a finished contract stays marked after the page was seen", async () => {
		const user = await makeUser();
		const seeded = await seedContract("Done", {});
		const owner = { steamId: user.steamId, userId: oid(user.id) };
		await runOf(owner, seeded, "complete");
		const before = await section(user, "contract-market");
		expect(before?.claim).toBe(true);
		await see(user, "contract-market", before?.at ?? "");
		const after = await section(user, "contract-market");
		expect([after?.claim, after?.count]).toEqual([true, 0]);

		await ContractRunModel.updateMany({}, { $set: { status: "rewarded" } });
		expect(await section(user, "contract-market")).toBeUndefined();
	});

	test("enough reward tickets, unless Titan+ never ends", async () => {
		const user = await makeUser();
		const mine = { userId: oid(user.id) };
		await RewardTicketWalletModel.create({ ...mine, balance: 1 });
		expect(await section(user, "tickets")).toBeUndefined();
		await RewardTicketWalletModel.updateOne(mine, { balance: 1000 });
		expect((await section(user, "tickets"))?.claim).toBe(true);
		await ProfileModel.updateOne(mine, { plusUntil: PLUS_LIFETIME });
		expect(await section(user, "tickets")).toBeUndefined();
	});

	test("today's Advent door, once played for and until it is opened", async () => {
		const user = await makeUser();
		const calendar = await makeCalendarAroundNow({
			liveDaysAgo: 11,
			todayDoor: 12,
		});
		const utcDay = utcDayKey(new Date());
		await setPlayed(user.steamId, utcDay, ADVENT_PLAY_SECONDS - 60);
		expect(await section(user, "advent")).toBeUndefined();
		await setPlayed(user.steamId, utcDay, ADVENT_PLAY_SECONDS);
		expect((await section(user, "advent"))?.claim).toBe(true);
		await AdventClaimModel.create({
			day: 12,
			kind: "door",
			steamId: user.steamId,
			userId: oid(user.id),
			utcDay,
			year: calendar.year,
		});
		expect(await section(user, "advent")).toBeUndefined();
	});
});
