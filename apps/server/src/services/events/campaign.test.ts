// The contracts of an event (#1495), from the event form to the game: one pack
// that a player gets on the event's server while the event runs, that counts
// there only, moves with the event and closes with it. Abuse cases: a player
// who adds credits, an event off Titan's servers, contracts changed under a
// player who has them, a start by hand.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import type { EventCampaignInput } from "@hype/contracts/event-campaign";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeRewardModel,
	ChallengeSetModel,
	COMMUNITY_EVENT_CATEGORY_LEGACY_ID,
	EventModel,
	GamePresenceModel,
	GameServerModel,
	LawModuleModel,
	mongoose,
	StoreItemModel,
	UserChallengeModel,
} from "@hype/db";
import type { z } from "zod";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { acceptSet } from "../challenges/activation";
import { startLiveSets } from "../challenges/auto-start";
import { loadChallengesSection } from "../game/challenges-contracts/challenges";
import type { GameServerCtx } from "../game/core/types";
import { heldChallenges } from "../progression/hub/hub-challenges";
import type { Actor } from "./access";
import { packWindow } from "./campaign-dates";
import { pastEventContracts } from "./contracts";
import { approveEvent, createEvent, deleteEvent, updateEvent } from "./events";
import { integrations } from "./integrations";
import { eventForEdit } from "./queries";
import { eventInputSchema } from "./validation";

setDefaultTimeout(60_000);

const HOUR = 3_600_000;
const NOW = new Date();
const at = (hours: number) => new Date(NOW.getTime() + hours * HOUR);
const HERE = "192.0.2.1:27015";
const THERE = "192.0.2.2:27015";

const actor = (role = "user"): Actor => ({
	role,
	steamId: null,
	userId: new mongoose.Types.ObjectId().toHexString(),
});
const admin = actor("admin");
let player = { steamId: "76561198100000001", userId: admin.userId };
let here = new mongoose.Types.ObjectId();
let there = here;
let creditsId = "";

const kills = (goal: number) => ({ code: "kill", goal });
const campaign = (over: Record<string, unknown> = {}) =>
	({
		name: "Boss Night",
		plan: {
			contracts: [
				{ name: "Warm Up", rewards: [], task: kills(20) },
				{ rewards: [], task: { ...kills(60), classes: ["soldier"] } },
			],
			finish: { count: 0, rewards: [] },
		},
		...over,
	}) as unknown as EventCampaignInput;

const input = (over: Partial<z.input<typeof eventInputSchema>> = {}) =>
	eventInputSchema.parse({
		campaign: campaign(),
		endAt: at(2).toISOString(),
		serverIp: HERE,
		startAt: at(-1).toISOString(),
		title: "Boss Night",
		...over,
	});

const packOf = async (eventId: mongoose.Types.ObjectId) =>
	await ChallengeSetModel.findOne({ eventId }).lean();

const goOn = async (serverId: mongoose.Types.ObjectId) => {
	await GamePresenceModel.deleteMany({});
	await GamePresenceModel.create({
		endedAt: null,
		installId: "install-1",
		lastSeenAt: NOW,
		serverId,
		sessionId: "install-1:1",
		startedAt: NOW,
		steamId: player.steamId,
		userId: player.userId,
	});
};

const rows = () => UserChallengeModel.countDocuments({});

/** The names of the contracts the game counts for the player on a server. */
const inGame = async (serverId: mongoose.Types.ObjectId) => {
	const { items } = await loadChallengesSection({
		profile: null,
		server: { _id: serverId, tags: [] } as unknown as GameServerCtx,
		steamId: player.steamId,
		userId: new mongoose.Types.ObjectId(player.userId),
	});
	return items.map((i) => i.name).sort();
};

/** The player's card now: the contracts open when the event is saved, after NOW. */
const card = async (now = new Date()) =>
	(await heldChallenges(new mongoose.Types.ObjectId(player.userId), now))[0];

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await clearTestDatabase();
	player = { ...player, userId: new mongoose.Types.ObjectId().toHexString() };
	const servers = await GameServerModel.insertMany([
		{ address: HERE, name: "Event" },
		{ address: THERE, name: "Other" },
	]);
	here = servers[0]?._id ?? here;
	there = servers[1]?._id ?? there;
	await ChallengeCategoryModel.create({
		enabled: true,
		legacyId: COMMUNITY_EVENT_CATEGORY_LEGACY_ID,
		name: "Events",
	});
	await LawModuleModel.create({ code: "kill", description: "Kills" });
	const credits = await StoreItemModel.create({
		legacyId: 2301,
		name: "Credits",
		quality: "Mythic",
		type: "Display",
	});
	creditsId = String(credits._id);
});

describe("packWindow", () => {
	const day = (start: number) => ({ endAt: at(start + 1), startAt: at(start) });

	test("the date that started last, else the first to come, else none", () => {
		expect(packWindow([day(48), day(-1), day(-48)], NOW)?.unlockAt).toEqual(
			at(-1)
		);
		expect(packWindow([day(48), day(24)], NOW)?.unlockAt).toEqual(at(24));
		expect(packWindow([], NOW)).toBeNull();
	});
});

describe("the campaign of an event", () => {
	test("locked, unlocked on the event's server, counted there only, over at the end", async () => {
		const { event } = await createEvent(admin, input());
		const pack = await packOf(event._id);
		expect(pack).toMatchObject({
			code: "",
			enabled: true,
			expiresAt: event.endAt,
			name: "Boss Night",
			serverId: here,
			unlockAt: event.startAt,
		});
		expect(String(event.challengeSetId)).toBe(String(pack?._id));

		// On another server nothing starts, and the site says how to get it.
		await goOn(there);
		await startLiveSets(NOW);
		expect(await rows()).toBe(0);
		expect(await card()).toMatchObject({
			lockedReason: "Join the event server to unlock",
			pack: { event: true, eventId: String(event._id), group: "Boss Night" },
			status: "locked",
		});
		const shown = (id = player.userId) =>
			integrations().challengeSet(String(pack?._id), id);
		expect(await shown()).toMatchObject({ campaign: { joined: false } });

		// Nobody starts it by hand.
		await expect(
			acceptSet(
				{ ...player, userId: new mongoose.Types.ObjectId(player.userId) },
				String(pack?._id),
				NOW
			)
		).rejects.toThrow();

		await goOn(here);
		await startLiveSets(NOW);
		expect(await rows()).toBe(2);
		const active = await card();
		expect(active?.status).toBe("active");
		// The host's order, not the alphabet's.
		expect(active?.tasks.map((t) => t.goal)).toEqual([20, 60]);
		expect(await shown()).toMatchObject({
			campaign: { joined: true },
			tasks: [
				{ done: false, name: "Warm Up", progress: 0 },
				{ done: false, progress: 0 },
			],
		});

		expect(await inGame(here)).toHaveLength(2);
		expect(await inGame(there)).toEqual([]);

		// Over: no more progress, what was finished stays.
		await UserChallengeModel.updateOne(
			{},
			{ $set: { completedAt: NOW, progress: 20, status: "completed" } }
		);
		await EventModel.updateOne(
			{ _id: event._id },
			{ $set: { endAt: at(-0.01) } }
		);
		await startLiveSets(NOW);
		expect((await packOf(event._id))?.expiresAt).toEqual(at(-0.01));
		expect(await inGame(here)).toEqual([]);
		expect(
			await UserChallengeModel.countDocuments({ status: "completed" })
		).toBe(1);
	});

	test("moves with the event, closes when it is cancelled", async () => {
		const { event } = await createEvent(admin, input());
		const id = String(event._id);
		await updateEvent(
			admin,
			id,
			input({
				campaign: undefined,
				endAt: at(30).toISOString(),
				serverIp: THERE,
				startAt: at(26).toISOString(),
			})
		);
		expect(await packOf(event._id)).toMatchObject({
			expiresAt: at(30),
			serverId: there,
			unlockAt: at(26),
		});
		await deleteEvent(admin, id, { all: true, reason: "" });
		const closed = await packOf(event._id);
		expect(closed?.expiresAt?.getTime()).toBeLessThanOrEqual(Date.now());
		expect(closed?.enabled).toBe(true);
	});

	test("a player's event waits for staff, and its campaign with it", async () => {
		const { event } = await createEvent(actor(), input());
		await goOn(here);
		await startLiveSets(NOW);
		expect(await rows()).toBe(0);
		await approveEvent(admin, String(event._id));
		await startLiveSets(NOW);
		expect(await rows()).toBe(2);
	});

	test("a host's change to a running event does not close its campaign", async () => {
		const host = actor();
		const { event } = await createEvent(host, input());
		const id = String(event._id);
		await approveEvent(admin, id);
		await goOn(here);
		await startLiveSets(NOW);
		const later = { campaign: undefined, endAt: at(5).toISOString() };
		await updateEvent(host, id, input(later));
		expect(await EventModel.findById(id).lean()).toMatchObject({
			pending: true,
		});
		// It runs on to the end that staff approved, then to the new one.
		expect((await packOf(event._id))?.expiresAt).toEqual(at(2));
		expect(await inGame(here)).toHaveLength(2);
		await approveEvent(admin, id);
		expect((await packOf(event._id))?.expiresAt).toEqual(at(5));

		await updateEvent(host, id, input(later));
		await deleteEvent(admin, id, { all: true, reason: "Not this one" });
		expect(await inGame(here)).toEqual([]);
	});

	test("once a player has it, only the texts change", async () => {
		const { event } = await createEvent(admin, input());
		const id = String(event._id);
		const change = (over: Record<string, unknown>) =>
			updateEvent(admin, id, input({ campaign: campaign(over) }));
		const plan = { contracts: [{ rewards: [], task: kills(30) }] };
		await change({ plan });
		expect(await ChallengeModel.countDocuments({})).toBe(1);

		await goOn(here);
		await startLiveSets(NOW);
		await expect(change({})).rejects.toThrow("Players already have");
		await change({ name: "Boss Night II", plan: undefined });
		const root = await EventModel.findById(id).lean();
		if (!root) {
			throw new Error("no event");
		}
		const form = await eventForEdit(
			root as unknown as Parameters<typeof eventForEdit>[0],
			admin
		);
		expect(form.challengeSetId).toBeNull();
		expect(form.campaign).toMatchObject({
			contracts: [{ name: "", task: { code: "kill", goal: 30 } }],
			name: "Boss Night II",
			started: true,
		});

		// Taken off: closed, the player keeps what is there.
		await updateEvent(admin, id, input({ campaign: null }));
		expect((await EventModel.findById(id).lean())?.challengeSetId).toBeNull();
		expect(await rows()).toBe(1);
		expect(await inGame(here)).toEqual([]);
	});

	test("taken off before anyone has it: gone", async () => {
		const { event } = await createEvent(admin, input());
		await updateEvent(admin, String(event._id), input({ campaign: null }));
		expect(await ChallengeSetModel.countDocuments({})).toBe(0);
		expect(await ChallengeModel.countDocuments({})).toBe(0);
	});

	test("catalogue rewards are for staff to give, and the server must be a Titan one", async () => {
		const rewards = [{ itemId: creditsId, quantity: 5 }];
		const paid = campaign({
			plan: {
				contracts: [{ rewards, task: kills(20) }],
				finish: { count: 0, rewards },
				players: 5,
			},
		});
		// A player gives items of their own only, and credits are not one.
		const host = { ...actor(), steamId: player.steamId };
		await expect(createEvent(host, input({ campaign: paid }))).rejects.toThrow(
			"Credits cannot be a reward"
		);
		await createEvent(admin, input({ campaign: paid }));
		expect(await ChallengeRewardModel.countDocuments({})).toBe(1);
		expect(await ChallengeSetModel.findOne({}).lean()).toMatchObject({
			rewardRequirement: 0,
		});

		await expect(
			createEvent(admin, input({ serverIp: "192.0.2.9:27015" }))
		).rejects.toThrow("Choose the titan.tf server");
		expect(await EventModel.countDocuments({})).toBe(1);
	});

	test("the host can copy it from the past event, nobody else", async () => {
		await createEvent(admin, input());
		await createEvent(admin, input({ campaign: null, title: "No contracts" }));
		const { items } = await pastEventContracts(admin, NOW);
		expect(items).toMatchObject([
			{
				campaign: {
					contracts: [
						{ name: "Warm Up", task: { goal: 20 } },
						{ name: "", task: { classes: ["soldier"], goal: 60 } },
					],
					name: "Boss Night",
				},
				contracts: [],
				title: "Boss Night",
			},
		]);
		expect((await pastEventContracts(actor(), NOW)).items).toEqual([]);
	});

	test("a pack of its own is not offered to other events", async () => {
		await createEvent(admin, input());
		expect(await integrations().challengeSets()).toEqual([]);
	});
});
