// A host who is not staff gives their own items in an event campaign (#1496):
// the copies are held when the event is saved, paid once to each player who
// finishes (also when two finish at the same moment), and what is left goes
// back once, after the event or when it is cancelled. Items that are not
// tradable, not owned or too few are refused and nothing is taken. Nobody but
// the host changes what they give.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import type { EventCampaignInput } from "@hype/contracts/event-campaign";
import {
	BankItemModel,
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	COMMUNITY_EVENT_CATEGORY_LEGACY_ID,
	EventModel,
	GameServerModel,
	InventoryItemModel,
	LawModuleModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	StoreItemModel,
	UserChallengeModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { App } from "../../app";
import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { createSimServer, type SimServer } from "../game/testing/sim";
import { sharesLeft, taskPot } from "../item-rewards/campaign";
import { payFromPot } from "../item-rewards/pot";
import type { Actor } from "./access";
import { syncEventPack, syncRunningCampaigns } from "./campaign-dates";
import { approveEvent, createEvent, deleteEvent, updateEvent } from "./events";
import { integrations } from "./integrations";
import { eventForEdit } from "./queries";
import { eventInputSchema } from "./validation";

setDefaultTimeout(60_000);

type Id = mongoose.Types.ObjectId;

const HOUR = 3_600_000;
const B = "76561198000000001";
const C = "76561198000000002";
const GOAL = 10;

let app: App;
let sim: SimServer;
let address = "";

beforeAll(async () => {
	app = await setupGameTests([
		"BankItem",
		"Challenge",
		"ChallengeSet",
		"ChallengeUserState",
		"InventoryItem",
		"StoreItem",
		"UserChallenge",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	sim = await createSimServer(app);
	const server = await GameServerModel.findById(sim.serverId).lean();
	address = server?.address ?? "";
	await ChallengeCategoryModel.create({
		enabled: true,
		legacyId: COMMUNITY_EVENT_CATEGORY_LEGACY_ID,
		name: "Events",
	});
	await LawModuleModel.create({ code: "kill", description: "Kills" });
});

let seq = 0;

async function storeItem(fields: Record<string, unknown> = {}): Promise<Id> {
	seq += 1;
	const [item] = await StoreItemModel.create([
		{
			name: `No${seq} Party Hat`,
			quality: "Rare",
			type: "Miscellaneous",
			...fields,
		},
	]);
	return item?._id as Id;
}

const give = (userId: Id | string, itemId: Id, n: number, fields = {}) =>
	InventoryItemModel.insertMany(
		Array.from({ length: n }, () => ({ itemId, userId, ...fields }))
	);

const owned = (userId: Id | string, itemId: Id) =>
	InventoryItemModel.countDocuments({ itemId, userId });

const held = () => BankItemModel.countDocuments({ deleted: false });

const player = (): Actor => {
	seq += 1;
	return {
		role: "user",
		steamId: String(76_561_198_400_000_000n + BigInt(seq)),
		userId: new mongoose.Types.ObjectId().toHexString(),
	};
};
const admin: Actor = { ...player(), role: "admin" };

const reward = (itemId: Id, quantity = 1) => ({
	itemId: String(itemId),
	quantity,
});
type Reward = ReturnType<typeof reward>;

/** One contract that pays `task`, and `end` for the campaign. */
const input = (task: Reward[], end: Reward[], players: number) => {
	const campaign = {
		name: "Boss Night",
		plan: {
			contracts: [{ rewards: task, task: { code: "kill", goal: GOAL } }],
			finish: { count: 0, rewards: end },
			players,
		},
	} as unknown as EventCampaignInput;
	return eventInputSchema.parse({
		campaign,
		endAt: new Date(Date.now() + 2 * HOUR).toISOString(),
		serverIp: address,
		startAt: new Date(Date.now() - HOUR).toISOString(),
		title: "Boss Night",
	});
};

async function codeOf(work: Promise<unknown>): Promise<string> {
	try {
		await work;
		return "ok";
	} catch (error) {
		return (error as { code?: string }).code ?? String(error);
	}
}

/** An approved event of a player who had 7 copies: 2 + 1 for each of 2. */
async function liveEvent() {
	const host = player();
	const itemId = await storeItem();
	await give(host.userId, itemId, 7);
	const { event } = await createEvent(
		host,
		input([reward(itemId, 2)], [reward(itemId)], 2)
	);
	await approveEvent(admin, String(event._id));
	const set = await ChallengeSetModel.findOne({ eventId: event._id }).lean();
	const challenge = await ChallengeModel.findOne({ setId: set?._id }).lean();
	if (!(set && challenge)) {
		throw new Error("no campaign");
	}
	return { challenge, event, host, itemId, set };
}

/** `steamId` on the event's server, with the contracts of the campaign. */
async function takePart(
	steamId: string,
	challengeId: Id,
	setId: Id
): Promise<{ rowId: string; userId: Id }> {
	sim.connect(steamId, undefined, sim.now() - 15);
	await sim.heartbeat();
	await sim.drain();
	const profile = await ProfileModel.findOne({ steamId }).lean();
	const userId = profile?.userId as Id;
	// Game reports carry whole seconds: a contract saved this very second would
	// not be open yet at the time of the report.
	await ChallengeModel.updateOne(
		{ _id: challengeId },
		{ $set: { unlockAt: new Date(Date.now() - HOUR) } }
	);
	const [row] = await UserChallengeModel.insertMany([
		{ challengeId, setId, steamId, userId },
	]);
	return { rowId: String(row?._id), userId };
}

/** Finish the contract; the report is sent `times` times at once. */
async function finish(steamId: string, rowId: string, times = 1) {
	sim.counter(steamId, `challenge:${rowId}`, GOAL);
	sim.flushCounters(steamId);
	await sim.flush(times > 1 ? { concurrent: times } : undefined);
}

describe("holding the items", () => {
	test("saving the event holds a share for every player", async () => {
		const { challenge, host, itemId, set } = await liveEvent();
		expect(await held()).toBe(6);
		expect(await owned(host.userId, itemId)).toBe(1);
		expect(String(set.rewardsFrom)).toBe(host.userId);
		expect(set.rewardPlayers).toBe(2);
		expect(await integrations().challengeSet(String(set._id))).toMatchObject({
			rewardsLeft: { left: 2, players: 2 },
			tasks: [
				{
					id: String(challenge._id),
					rewards: [{ itemId: String(itemId), quantity: 2 }],
					rewardsLeft: { left: 2, players: 2 },
				},
			],
		});
	});

	test("refuses items that are not tradable, not owned or too few, and takes nothing", async () => {
		const host = player();
		const hat = await storeItem();
		await give(host.userId, hat, 3);
		const giftCard = await storeItem({ function: "Item_Gift5" });
		await give(host.userId, giftCard, 3);
		const notMine = await storeItem();
		const save = (task: Reward[], end: Reward[], players: number) =>
			codeOf(createEvent(host, input(task, end, players)));
		expect(await save([reward(giftCard)], [], 1)).toBe(
			"REWARD_ITEM_NOT_TRADABLE"
		);
		expect(await save([reward(notMine)], [], 1)).toBe("REWARD_ITEMS_SHORT");
		// Enough for each pot, not for both.
		expect(await save([reward(hat)], [reward(hat)], 2)).toBe(
			"REWARD_ITEMS_SHORT"
		);
		expect(await save([reward(hat)], [], 0)).toBe("INVALID_REWARD");
		expect(await save([reward(hat, 2)], [], 200)).toBe("INVALID_REWARD");
		expect(await owned(host.userId, hat)).toBe(3);
		expect(await held()).toBe(0);
		expect(await EventModel.countDocuments({})).toBe(0);
	});

	test("other contracts give back the first items and hold the new ones", async () => {
		const { event, host, itemId } = await liveEvent();
		const next = input([reward(itemId, 3)], [], 2);
		await updateEvent(host, String(event._id), next);
		expect(await held()).toBe(6);
		expect(await owned(host.userId, itemId)).toBe(1);
		await updateEvent(host, String(event._id), input([], [], 0));
		expect(await held()).toBe(0);
		expect(await owned(host.userId, itemId)).toBe(7);
	});

	test("nobody else changes what the host gives", async () => {
		const { event, host, itemId } = await liveEvent();
		const id = String(event._id);
		const change = input([], [], 0);
		expect(await codeOf(updateEvent(admin, id, change))).toBe("FORBIDDEN");
		expect(await held()).toBe(6);
		const root = await EventModel.findById(id).lean();
		const form = (viewer: Actor) =>
			eventForEdit(
				root as unknown as Parameters<typeof eventForEdit>[0],
				viewer
			);
		expect((await form(admin)).campaign).toMatchObject({
			held: [],
			players: 2,
			rewardsLocked: true,
		});
		expect((await form(host)).campaign).toMatchObject({
			held: [{ copies: 6, itemId: String(itemId) }],
			rewardsLocked: false,
		});
	});
});

describe("paying the items", () => {
	test("the same report several times at once pays the contract and the campaign once", async () => {
		const { challenge, itemId, set } = await liveEvent();
		const { rowId, userId } = await takePart(B, challenge._id, set._id);
		await finish(B, rowId, 3);
		expect(await owned(userId, itemId)).toBe(3);
		expect(await held()).toBe(3);
		expect(
			await sharesLeft(new Map([[String(challenge._id), [reward(itemId, 2)]]]))
		).toEqual(new Map([[String(challenge._id), 1]]));
	});

	test("two players at the same moment never get the same copies", async () => {
		const { challenge, itemId } = await liveEvent();
		const pay = (userId: Id) =>
			withTransaction((session) =>
				payFromPot(
					taskPot(challenge._id),
					[{ itemId, quantity: 2 }],
					{ userId },
					session
				)
			);
		const users = [1, 2, 3].map(() => new mongoose.Types.ObjectId());
		const paid = await Promise.all(users.map(pay));
		// Two shares were held: the third player finds none.
		expect(paid.filter((n) => n === 2)).toHaveLength(2);
		expect(paid.filter((n) => n === null)).toHaveLength(1);
		const has = await Promise.all(users.map((id) => owned(id, itemId)));
		expect(has.sort()).toEqual([0, 2, 2]);
	});

	test("a player who finishes after the last share is told so", async () => {
		const host = player();
		const itemId = await storeItem();
		await give(host.userId, itemId, 1);
		const { event } = await createEvent(host, input([reward(itemId)], [], 1));
		await approveEvent(admin, String(event._id));
		const set = await ChallengeSetModel.findOne({}).lean();
		const challenge = await ChallengeModel.findOne({}).lean();
		const first = await takePart(B, challenge?._id as Id, set?._id as Id);
		const second = await takePart(C, challenge?._id as Id, set?._id as Id);
		await finish(B, first.rowId);
		await finish(C, second.rowId);
		expect(await owned(first.userId, itemId)).toBe(1);
		expect(await owned(second.userId, itemId)).toBe(0);
		expect(
			await UserChallengeModel.countDocuments({ status: "completed" })
		).toBe(2);
		expect(
			await NotificationModel.countDocuments({
				recipientId: second.userId,
				type: "event.items_gone",
			})
		).toBe(1);
	});
});

describe("returning what is left", () => {
	test("an hour after the end the rest goes back, once", async () => {
		const { challenge, event, host, itemId, set } = await liveEvent();
		const { rowId, userId } = await takePart(B, challenge._id, set._id);
		await finish(B, rowId);
		const end = event.endAt?.getTime() ?? 0;
		await syncRunningCampaigns(new Date(end + HOUR / 2));
		expect(await held()).toBe(3);
		const late = new Date(end + HOUR);
		await Promise.all([
			syncEventPack(event._id, { now: late }),
			syncEventPack(event._id, { now: late }),
		]);
		await syncRunningCampaigns(late);
		expect(await held()).toBe(0);
		expect(await owned(host.userId, itemId)).toBe(4);
		expect(await owned(userId, itemId)).toBe(3);
		expect(
			await NotificationModel.countDocuments({ type: "event.items_returned" })
		).toBe(1);
	});

	test("a cancelled event gives everything back at once", async () => {
		const { event, host, itemId } = await liveEvent();
		await deleteEvent(host, String(event._id), { all: true, reason: "" });
		expect(await held()).toBe(0);
		expect(await owned(host.userId, itemId)).toBe(7);
	});

	test("so does taking the campaign off", async () => {
		const { event, host, itemId } = await liveEvent();
		await updateEvent(host, String(event._id), {
			...input([], [], 0),
			campaign: null,
		});
		expect(await held()).toBe(0);
		expect(await owned(host.userId, itemId)).toBe(7);
	});
});
