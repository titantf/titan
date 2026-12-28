// A post and what marks its thing as told are saved together (#3506): when the
// database fails in between, the next run posts it, and when the site stops
// before it is sent, the retry job does. Once in every case.
import {
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	spyOn,
	test,
} from "bun:test";
import {
	BlogPostModel,
	DailyRaidModel,
	DiscordFeedPostModel,
	EventAnnouncementModel,
	EventModel,
	GameServerModel,
	HeartbeatSeedModel,
	LegendNewsModel,
	mongoose,
	PostModel,
	ServersConfigModel,
} from "@hype/db";

import { reportLiveNow, startDailyRaid } from "../events/reports";
import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { postLegendNews } from "../legends/news";
import { recordHeartbeat } from "../servers/game";
import { broadcastSeeds } from "../servers/jobs";
import { announcePublished } from "../social/announce";
import { type PostDeps, postToFeed, retryPosts } from "./post";

setDefaultTimeout(30_000);

const WEBHOOK = "https://discord.com/api/webhooks/1/claims";
const MINUTE = 60_000;

let bodies: string[] = [];
const fetchImpl = ((_url: string, init?: RequestInit) => {
	bodies.push(String(init?.body));
	return Promise.resolve(Response.json({ id: "42" }));
}) as typeof fetch;
const deps: PostDeps = { fetchImpl, webhook: WEBHOOK };
const post: typeof postToFeed = (feed, key, body, options) =>
	postToFeed(feed, key, body, options, deps);
const retryIn = (minutes: number) =>
	retryPosts({ ...deps, now: new Date(Date.now() + minutes * MINUTE) });

const spies: { mockRestore: () => void }[] = [];
/** The next write of a post fails, after its thing was claimed. */
function failWrite() {
	const spy = spyOn(DiscordFeedPostModel, "create");
	spy.mockImplementationOnce(() => {
		throw new Error("the database is gone");
	});
	spies.push(spy);
}
/** The site stops once the post is saved: nobody takes it to send it. */
function stopBeforeSend() {
	const spy = spyOn(DiscordFeedPostModel, "updateOne");
	spy.mockImplementationOnce(() => {
		throw new Error("the site stopped");
	});
	spies.push(spy);
}

beforeAll(async () => {
	await setupGameTests([
		"BlogPost",
		"DailyRaid",
		"DiscordFeedPost",
		"Event",
		"EventAnnouncement",
		"GameServer",
		"HeartbeatSeed",
		"LegendNews",
		"NewsBot",
		"Post",
		"ServersConfig",
	]);
}, 120_000);

beforeEach(async () => {
	bodies = [];
	await clearGameDb();
});

afterEach(() => {
	for (const spy of spies.splice(0)) {
		spy.mockRestore();
	}
});

interface Case {
	/** How many things are marked as told. */
	claims: () => Promise<number>;
	name: string;
	/** Makes the thing; what comes back tells it. */
	setup: () => Promise<() => Promise<unknown>>;
}

const cases: Case[] = [
	{
		claims: () => EventAnnouncementModel.countDocuments({ kind: "live" }),
		name: "an event that starts",
		setup: async () => {
			await EventModel.create({
				endAt: new Date(Date.now() + 60 * MINUTE),
				rsvpCounts: {},
				startAt: new Date(Date.now() - 30_000),
				title: "Raid night",
			});
			return () => reportLiveNow(new Date(), post);
		},
	},
	{
		claims: () => EventAnnouncementModel.countDocuments({ kind: "raid" }),
		name: "the daily raid",
		setup: () => Promise.resolve(() => startDailyRaid(new Date(), post)),
	},
	{
		claims: () => LegendNewsModel.countDocuments({}),
		name: "a legend",
		setup: () => {
			const line = {
				key: "jun:phase",
				site: true,
				text: "Angry",
				title: "Jun",
			};
			return Promise.resolve(() => postLegendNews(line, new Date(), deps));
		},
	},
	{
		claims: () =>
			BlogPostModel.countDocuments({ announcedAt: { $exists: true } }),
		name: "a blog post",
		setup: async () => {
			const blog = await BlogPostModel.create({
				authorId: new mongoose.Types.ObjectId(),
				content: "Release notes",
				title: "Big update",
				visible: true,
			});
			return () => announcePublished(blog._id, deps);
		},
	},
	{
		claims: () => HeartbeatSeedModel.countDocuments({ broadcasted: true }),
		name: "a call for players",
		setup: async () => {
			await callForPlayers(new Date());
			return () => broadcastSeeds({ fetchImpl, target: null });
		},
	},
];

/** A player calls for players on a new server. */
async function callForPlayers(createdAt: Date) {
	await ServersConfigModel.create({ key: "servers", seedWebhookUrl: WEBHOOK });
	const server = await GameServerModel.create({
		address: "sg.claims:27015",
		alias: "sg.claims:27015",
		countryId: "SG",
		flagId: "sg",
		region: "SEA",
	});
	await recordHeartbeat(server._id, {
		bots: 0,
		connecting: 0,
		currentWave: 0,
		gameVersion: "8622567",
		hostname: "Titan.TF [SG] | Machine Attacks",
		locked: false,
		map: "pl_badwater",
		mission: "",
		playerList: [],
		players: 1,
		pluginVersion: "1.0.0",
		slots: 24,
		smVersion: "1.11",
		status: "",
		totalWaves: 0,
	});
	await HeartbeatSeedModel.create({
		createdAt,
		serverId: server._id,
		steamId: "76561198000004321",
	});
}

describe.each(cases)("$name", ({ claims, setup }) => {
	test("the database fails between the claim and the post: the next run posts it once", async () => {
		const tell = await setup();
		failWrite();
		await expect(tell()).rejects.toThrow("the database is gone");
		expect(await claims()).toBe(0);
		expect(bodies).toHaveLength(0);

		await tell();
		await tell();
		await retryIn(5);
		expect(bodies).toHaveLength(1);
		expect(await claims()).toBe(1);
	});

	test("the site stops before it is sent: the retry job sends it once", async () => {
		const tell = await setup();
		stopBeforeSend();
		await tell();
		expect(bodies).toHaveLength(0);
		expect(await claims()).toBe(1);
		await tell();
		expect(bodies).toHaveLength(0);

		expect((await retryIn(5)).sent).toBe(1);
		await retryIn(10);
		expect(bodies).toHaveLength(1);
	});

	test("two runs at the same moment make one post", async () => {
		const tell = await setup();
		await Promise.all([tell(), tell()]);
		await retryIn(5);
		expect(bodies).toHaveLength(1);
		expect(await claims()).toBe(1);
	});
});

test("an event told by another run is left out of the post of the others", async () => {
	const startAt = new Date(Date.now() - 30_000);
	const event = (title: string) =>
		EventModel.create({
			endAt: new Date(Date.now() + 60 * MINUTE),
			rsvpCounts: {},
			startAt,
			title,
		});
	await event("First");
	await reportLiveNow(new Date(), post);
	await event("Second");
	const { events } = await reportLiveNow(new Date(), post);
	expect(events).toHaveLength(1);
	expect(bodies).toHaveLength(2);
	expect(bodies[1]).toContain("Second");
	expect(bodies[1]).not.toContain("First");
});

test("a legend's line in the site's feed is made once, with its Discord post", async () => {
	const line = { key: "jun:vote", site: true, text: "Vote", title: "Jun" };
	failWrite();
	await expect(postLegendNews(line, new Date(), deps)).rejects.toThrow();
	expect(await PostModel.countDocuments({})).toBe(0);
	expect(await postLegendNews(line, new Date(), deps)).toBe(true);
	expect(await postLegendNews(line, new Date(), deps)).toBe(false);
	expect(await PostModel.countDocuments({})).toBe(1);
});

test("a raid of today whose post is missing is told by the next run", async () => {
	const now = new Date();
	await startDailyRaid(now, post);
	await Promise.all([
		EventAnnouncementModel.deleteMany({}),
		DiscordFeedPostModel.deleteMany({}),
	]);
	const { created } = await startDailyRaid(now, post);
	expect(created).toBe(false);
	expect(bodies).toHaveLength(2);
	expect(await DailyRaidModel.countDocuments({})).toBe(1);
});

test("a call for players nobody waits for any more is not posted", async () => {
	await callForPlayers(new Date(Date.now() - 31 * MINUTE));
	expect(await broadcastSeeds({ fetchImpl, target: null })).toEqual({
		claimed: 1,
		sent: 0,
	});
	expect(bodies).toHaveLength(0);
});
