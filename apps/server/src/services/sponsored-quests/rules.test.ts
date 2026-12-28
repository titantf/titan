// Who may sponsor a quest, who may get one, the limits, and how players see it
// in game and on the site (#174).
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	GameQuestStateModel,
	PlayerQuestModel,
	QuestModel,
	SponsoredQuestModel,
	SponsoredServerModel,
} from "@hype/db";
import { LIMITS } from "@hype/game-contract";

import type { App } from "../../app";
import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { createSimServer } from "../game/testing/sim";
import { input } from "../progression/quest-admin.fixtures";

const A = "76561198000004174";
const HOUR = 3_600_000;
const SPONSORED = /Sponsored by .+, \$5\.00: /;

let app: App;
let helpers: typeof import("./test-helpers");
let players: typeof import("../player-contracts/test-helpers");
let review: typeof import("./review");
let create: typeof import("./create");
let read: typeof import("./read");
let editor: typeof import("../progression/quest-admin");
let hub: typeof import("../progression/hub/hub");

beforeAll(async () => {
	app = await setupGameTests([
		"PlayerQuest",
		"Quest",
		"QuestSponsor",
		"SponsoredQuest",
		"SponsoredQuestPayout",
	]);
	helpers = await import("./test-helpers");
	players = await import("../player-contracts/test-helpers");
	review = await import("./review");
	create = await import("./create");
	read = await import("./read");
	editor = await import("../progression/quest-admin");
	hub = await import("../progression/hub/hub");
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await players.seedLaw();
});

type Over = Parameters<typeof helpers.proposal>[0];

const propose = async (userId: unknown, over: Over = {}) =>
	(await create.proposeSponsoredQuest(String(userId), helpers.proposal(over)))
		.quest;

const approve = (id: string, actor = players.STAFF) =>
	review.approveSponsoredQuest(id, actor, "Looks good");

const refused = (code: string) => ({ code: `SPONSORED_QUEST_${code}` });

describe("who may sponsor", () => {
	test("a creator, under their own name", async () => {
		const creator = await helpers.makeCreator();
		const quest = await propose(creator.userId);
		expect(quest).toMatchObject({
			kind: "creator",
			sponsor: { cents: 500, href: `/u/${creator.steamId}` },
			status: "pending",
		});
		expect(quest.description).toBe(quest.objective);
	});

	test("the owner of a live sponsored server, under the server's name", async () => {
		const owner = await helpers.makeServerSponsor();
		const target = { kind: "server" as const, serverId: owner.serverId };
		const quest = await propose(owner.userId, { target });
		expect(quest.sponsor.href).toBe(`/servers/${owner.serverId}`);
		await SponsoredServerModel.updateMany({}, { $set: { active: false } });
		await expect(propose(owner.userId, { target })).rejects.toMatchObject(
			refused("NOT_ELIGIBLE")
		);
	});

	test("nobody else, nor a new account, and nothing is taken", async () => {
		const plain = await players.makeProfile({ credits: helpers.START });
		const low = await helpers.makeCreator({ level: 9 });
		const young = await helpers.makeCreator({ days: 13 });
		for (const { userId } of [plain, low, young]) {
			// biome-ignore lint/performance/noAwaitInLoops: one check at a time
			await expect(propose(userId)).rejects.toMatchObject(
				refused("NOT_ELIGIBLE")
			);
			const options = await read.sponsoredQuestOptions(String(userId));
			expect(options.reasons.length).toBeGreaterThan(0);
			expect(await players.creditsOf(userId)).toBe(helpers.START);
		}
		expect(await SponsoredQuestModel.countDocuments()).toBe(0);
	});

	test("not without the credits, and not with a link in the text", async () => {
		const poor = await helpers.makeCreator({ credits: 999 });
		await expect(propose(poor.userId)).rejects.toMatchObject({
			code: "INSUFFICIENT_FUNDS",
		});
		expect(await players.creditsOf(poor.userId)).toBe(999);
		const creator = await helpers.makeCreator();
		await expect(
			propose(creator.userId, { description: "Join discord.gg/abc" })
		).rejects.toMatchObject(refused("INVALID"));
	});

	test("two open at most, also when they are sent at the same moment", async () => {
		const { userId } = await helpers.makeCreator();
		await propose(userId);
		const sent = await Promise.allSettled([propose(userId), propose(userId)]);
		expect(sent.filter((one) => one.status === "fulfilled")).toHaveLength(1);
		await expect(propose(userId)).rejects.toMatchObject(refused("OPEN_LIMIT"));
		expect(await players.creditsOf(userId)).toBe(8000);
	});

	test("$20,000 a day at most, cancelled ones count too", async () => {
		const { userId } = await helpers.makeCreator({ credits: 10_000_000 });
		const big = { rewardCents: 100_000, slots: 10 };
		const first = await propose(userId, big);
		await propose(userId, big);
		await review.cancelSponsoredQuest(first.id, String(userId));
		await expect(propose(userId)).rejects.toMatchObject(refused("DAILY_LIMIT"));
	});
});

describe("who gets it", () => {
	test("nobody before staff approve it, then a player once", async () => {
		const creator = await helpers.makeCreator();
		const player = await players.makeProfile();
		const { id } = await propose(creator.userId, { slots: 5 });
		expect(await helpers.giveCopy(player.userId)).toBeNull();
		await approve(id);
		const copy = await helpers.giveCopy(player.userId);
		expect(copy).not.toBeNull();
		await helpers.finish(copy);
		expect(await helpers.giveCopy(player.userId)).toBeNull();
	});

	test("three of one sponsor in a week, with the ones they still have", async () => {
		const creator = await helpers.makeCreator();
		const player = await players.makeProfile();
		const open = async () => {
			const { id } = await propose(creator.userId);
			await approve(id);
			return id;
		};
		const first = await open();
		await helpers.finish(await helpers.giveCopy(player.userId));
		const second = await open();
		const kept = await helpers.giveCopy(player.userId);
		await review.cancelSponsoredQuest(first, String(creator.userId));
		await review.cancelSponsoredQuest(second, String(creator.userId));
		await open();
		await open();
		const last = await helpers.giveCopy(player.userId);
		expect(last).not.toBeNull();
		expect(await helpers.giveCopy(player.userId)).toBeNull();
		await helpers.finish(kept);
		await helpers.finish(last);
		expect(await players.creditsOf(player.userId)).toBe(3 * helpers.REWARD);
		expect(await helpers.giveCopy(player.userId)).toBeNull();
		const other = await players.makeProfile();
		expect(await helpers.giveCopy(other.userId)).not.toBeNull();
	});

	test("not the sponsor, nor a co-admin of the server", async () => {
		const helper = await players.makeProfile();
		const owner = await helpers.makeServerSponsor([helper.steamId]);
		const { id } = await propose(owner.userId, {
			target: { kind: "server", serverId: owner.serverId },
		});
		await expect(
			approve(id, {
				id: String(helper.userId),
				name: "Helper",
				steamId: helper.steamId,
			})
		).rejects.toMatchObject(refused("OWN"));
		await approve(id);
		expect(await helpers.giveCopy(owner.userId)).toBeNull();
		expect(await helpers.giveCopy(helper.userId)).toBeNull();
	});

	test("a player who became a co-admin meanwhile is not paid", async () => {
		const player = await players.makeProfile();
		const owner = await helpers.makeServerSponsor();
		const { id } = await propose(owner.userId, {
			target: { kind: "server", serverId: owner.serverId },
		});
		await approve(id);
		const copy = await helpers.giveCopy(player.userId);
		await SponsoredServerModel.updateMany(
			{},
			{ $set: { coAdminSteamIds: [player.steamId] } }
		);
		await helpers.finish(copy);
		expect(await players.creditsOf(player.userId)).toBe(0);
		expect((await PlayerQuestModel.findById(copy).lean())?.status).toBe(2);
		expect(await helpers.expectBalanced(id)).toMatchObject({
			escrowCents: 1000,
			paidCents: 0,
		});
	});
});

describe("how it shows", () => {
	test("the daily contract editor does not change it", async () => {
		const creator = await helpers.makeCreator();
		await approve((await propose(creator.userId)).id);
		const row = await QuestModel.findOne().lean();
		await expect(
			editor.updateDailyContract(String(row?._id), input(), players.STAFF)
		).rejects.toMatchObject({ code: "SPONSORED_QUEST" });
	});

	test("the game and the site name the sponsor; the goal pays the credits", async () => {
		const sim = await createSimServer(app);
		sim.map = "pl_upward";
		sim.connect(A, undefined, sim.now() - LIMITS.firstSeenSlackSeconds + 10);
		await sim.flush();
		const userId = await players.qualify({ steamId: A });
		const creator = await helpers.makeCreator();
		const { id } = await propose(creator.userId);
		await approve(id);
		await PlayerQuestModel.deleteMany({ steamId: A });
		await GameQuestStateModel.updateOne(
			{ userId },
			{ $set: { lastDropAt: new Date(Date.now() - 4 * HOUR), steamId: A } },
			{ upsert: true }
		);
		sim.counter(A, "quest:drop", 1);
		sim.flushCounters(A);
		await sim.flush();
		const copy = await PlayerQuestModel.findOne({ steamId: A }).lean();
		expect(copy?.expiresAt).toBeTruthy();
		const snap = await sim.snapshot(A, { sections: ["quests"] });
		expect(JSON.stringify(snap.body?.sections)).toMatch(SPONSORED);
		const card = (await hub.buildHub(String(userId))).contracts.find(
			(contract) => contract.kind === "quest"
		);
		expect(card?.sponsor?.href).toBe(`/u/${creator.steamId}`);
		expect(card?.rewards).toEqual([{ amount: 500, kind: "credits" }]);
		expect(card?.tasks[0]?.label).toBeTruthy();
		expect(card?.tasks[0]?.label).not.toMatch(SPONSORED);

		await PlayerQuestModel.updateOne(
			{ _id: copy?._id },
			{ $set: { receivedAt: new Date(Date.now() - HOUR) } }
		);
		sim.counter(A, `quest:${String(copy?._id)}`, helpers.GOAL);
		sim.flushCounters(A, { from: sim.now() - 15, to: sim.now() });
		await sim.flush();
		expect(await players.creditsOf(userId)).toBe(500);
		expect(await helpers.expectBalanced(id)).toMatchObject({
			completions: 1,
			escrowCents: 500,
		});
	});
});
