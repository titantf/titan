// HTTP checks of /api/me/news (#1559) through the real app and Better Auth
// sessions: a new account starts at zero, new things are counted, and what is
// seen or turned off on one device is so on the other.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { createHmac } from "node:crypto";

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
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	mongoose,
	PlayerContractModel,
	ProfileModel,
	SectionSeenModel,
	SessionModel,
	SupplyOfferModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");
const { makeItem } = await import("../../services/commerce/test-helpers");
const { restockOffer } = await import(
	"../../services/commerce/supply/offer-admin"
);
const { makeOffer } = await import(
	"../../services/commerce/supply/supply-fixtures"
);
const { newSince } = await import("../../services/whats-new/news");
const { clearCache } = await import("../../services/stats/cache");
const { questOf, seedContract } = await import(
	"../../testing/contracts-hub-fixtures"
);

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const HOUR = 3_600_000;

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
	const steamId = String(76_561_198_330_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `news-${seq}`,
			steamId,
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		name: `news-${seq}`,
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

async function publish(authorId = new mongoose.Types.ObjectId()) {
	const contractId = new mongoose.Types.ObjectId();
	await PlayerContractModel.create({
		authorId,
		authorSteamId: "76561198339999999",
		contractId,
		durationDays: 7,
		endsAt: new Date(Date.now() + HOUR),
		escrowCents: 100,
		feeCents: 0,
		name: "Player contract",
		poolCents: 100,
		publishedAt: new Date(),
		rewardCents: 100,
		runLimitHours: 24,
		slots: 1,
		status: "live",
	});
	return String(contractId);
}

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

describe("who may read it", () => {
	test("every route is 401 signed out", async () => {
		const at = new Date().toISOString();
		const seen = { at, section: "daily" };
		const shown = { section: "daily", shown: false };
		const answers = await Promise.all([
			call("GET", NEWS_PATH),
			call("PUT", `${NEWS_PATH}/seen`, undefined, seen),
			call("PUT", `${NEWS_PATH}/shown`, undefined, shown),
		]);
		expect(answers.map((res) => res.status)).toEqual([401, 401, 401]);
	});

	test("a section that does not exist is refused", async () => {
		const user = await makeUser();
		const at = new Date().toISOString();
		const answers = await Promise.all([
			call("PUT", `${NEWS_PATH}/seen`, user, { at, section: "nowhere" }),
			call("PUT", `${NEWS_PATH}/seen`, user, { at: "now", section: "daily" }),
			call("PUT", `${NEWS_PATH}/shown`, user, { section: "daily" }),
		]);
		expect(answers.map((res) => res.status)).toEqual([400, 400, 400]);
	});
});

describe("what counts as new", () => {
	test("a new account starts at zero, not at the whole board", async () => {
		await publish();
		await seedContract("Old hand", {});
		const user = await makeUser();
		expect(await read(user)).toEqual({ off: [], sections: [] });
	});

	test("new contracts of players and staff are counted, newest first", async () => {
		const user = await makeUser();
		const byPlayer = await publish();
		const { contractId } = await seedContract("Fresh", {}, 3);
		const market = await section(user, "contract-market");
		expect(market?.count).toBe(2);
		expect(market?.ids).toEqual([String(contractId), byPlayer]);
	});

	test("your own contract is not news to you", async () => {
		const user = await makeUser();
		await publish(new mongoose.Types.ObjectId(user.id));
		expect(await section(user, "contract-market")).toBeUndefined();
	});

	test("a new campaign is counted, one behind a code or without steps is not", async () => {
		const user = await makeUser();
		const category = await ChallengeCategoryModel.create({ name: "Winter" });
		const pack = {
			categoryId: category._id,
			enabled: true,
			name: "Snow",
			unlockAt: new Date(),
		};
		const open = await ChallengeSetModel.create(pack);
		const coded = await ChallengeSetModel.create({
			...pack,
			code: "SECRET",
			name: "Code",
		});
		await ChallengeSetModel.create({ ...pack, name: "Empty" });
		await ChallengeModel.create(
			[open, coded].map((set) => ({
				name: "Play",
				points: 1,
				setId: set._id,
				unlockAt: new Date(),
			}))
		);
		const campaign = await section(user, "campaign");
		expect(campaign?.ids).toEqual([String(open._id)]);
	});

	test("a daily contract dealt since the last look is counted", async () => {
		const user = await makeUser();
		const { playerQuestId } = await questOf({
			steamId: user.steamId,
			userId: new mongoose.Types.ObjectId(user.id),
		});
		// The fixture deals it an hour ago: this account is a day old.
		await UserModel.collection.updateOne(
			{ _id: new mongoose.Types.ObjectId(user.id) },
			{ $set: { createdAt: new Date(Date.now() - 24 * HOUR) } }
		);
		const daily = await section(await login(user.id), "daily");
		expect(daily?.ids).toEqual([playerQuestId]);
	});

	test("an item added to the shop is counted, one it does not sell is not", async () => {
		await makeItem({ name: "Old hat" });
		const user = await makeUser();
		const hat = await makeItem({ name: "New hat" });
		await makeItem({ name: "Not for sale", price: 0 });
		await makeItem({ name: "Retired", retiredAt: new Date() });
		expect((await section(user, "shop"))?.ids).toEqual([hat]);
	});

	test("an item with a planned first day is news from that day on", async () => {
		const user = await makeUser();
		const createdAt = new Date(Date.now() - 40 * 24 * HOUR);
		const now = Date.now();
		const today = await makeItem({ createdAt, saleStartsAt: now });
		await makeItem({ saleStartsAt: now + HOUR });
		await makeItem({ createdAt, saleStartsAt: now - 35 * 24 * HOUR });
		expect((await section(user, "shop"))?.ids).toEqual([today]);
	});

	test("a supply offer is news when it opens, not before and not once over", async () => {
		const user = await makeUser();
		const now = Date.now();
		const open = await makeOffer({ startsAt: new Date(now) });
		await makeOffer({ startsAt: new Date(now + HOUR) });
		await makeOffer({ endsAt: new Date(now), startsAt: new Date(now) });
		const soldOut = await makeOffer({ startsAt: new Date(now), stock: 1 });
		await SupplyOfferModel.updateOne({ _id: soldOut }, { stockRemaining: 0 });
		const deal = await makeOffer({ startsAt: new Date(now) });
		await SupplyOfferModel.updateOne({ _id: deal }, { rotation: "deal" });
		expect((await section(user, "supply"))?.ids).toEqual([open]);
	});

	test("a restocked offer is news again to who saw it", async () => {
		const user = await makeUser();
		const offer = await makeOffer({ startsAt: new Date(), stock: 1 });
		const at = (await section(user, "supply"))?.at ?? "";
		await see(user, "supply", at);
		expect(await section(user, "supply")).toBeUndefined();
		const actor = { id: new mongoose.Types.ObjectId(), name: "Staff" };
		await restockOffer({ actor, isRoot: true }, offer, 5, "more arrived");
		expect((await section(user, "supply"))?.ids).toEqual([offer]);
	});

	test("what is dated after the list was read waits for the next list", () => {
		const asOf = new Date();
		const later = new Date(asOf.getTime() + 1);
		const since = new Date(asOf.getTime() - HOUR);
		const items = [
			{ at: asOf, id: "now" },
			{ at: later, id: "later" },
			{ at: since, id: "seen" },
		];
		expect(newSince({ asOf, items }, since, "me")).toEqual(["now"]);
	});
});

describe("seen", () => {
	test("seen on one device clears on the other, and stays cleared", async () => {
		const desktop = await makeUser();
		const phone = await login(desktop.id);
		await publish();
		const before = await section(phone, "contract-market");
		expect(before?.count).toBe(1);

		const res = await see(desktop, "contract-market", before?.at ?? "");
		expect(res.status).toBe(200);
		expect(newsSchema.parse(await res.json()).sections).toEqual([]);
		expect(await section(phone, "contract-market")).toBeUndefined();
		expect(await section(desktop, "contract-market")).toBeUndefined();

		const next = await publish();
		expect((await section(phone, "contract-market"))?.ids).toEqual([next]);
	});

	test("an older answer that arrives late brings nothing back", async () => {
		const user = await makeUser();
		await publish();
		const at = (await section(user, "contract-market"))?.at ?? "";
		await see(user, "contract-market", at);
		const old = new Date(Date.now() - 24 * HOUR).toISOString();
		await see(user, "contract-market", old);
		expect(await section(user, "contract-market")).toBeUndefined();
	});

	test("a clock that runs ahead does not hide what comes next", async () => {
		const user = await makeUser();
		const ahead = new Date(Date.now() + 24 * HOUR).toISOString();
		await see(user, "contract-market", ahead);
		await publish();
		expect((await section(user, "contract-market"))?.count).toBe(1);
	});

	test("one section or one account does not clear another", async () => {
		const [one, two] = [await makeUser(), await makeUser()];
		await publish();
		const at = (await section(one, "contract-market"))?.at ?? "";
		await see(one, "campaign", at);
		expect((await section(one, "contract-market"))?.count).toBe(1);
		await see(one, "contract-market", at);
		expect((await section(two, "contract-market"))?.count).toBe(1);
	});
});

describe("turned off", () => {
	test("a counter turned off is off on every device until it is back on", async () => {
		const desktop = await makeUser();
		const phone = await login(desktop.id);
		await publish();
		const turn = (shown: boolean) =>
			call("PUT", `${NEWS_PATH}/shown`, desktop, {
				section: "contract-market",
				shown,
			});
		expect((await turn(false)).status).toBe(200);
		expect(await read(phone)).toEqual({
			off: ["contract-market"],
			sections: [],
		});
		expect((await turn(true)).status).toBe(200);
		const back = await read(phone);
		expect(back.off).toEqual([]);
		expect(back.sections.map((one) => one.count)).toEqual([1]);
	});
});
