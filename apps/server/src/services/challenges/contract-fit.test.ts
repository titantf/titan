// The one-time step that puts contracts right (#1747): the rule changes, the
// progress and what a player holds stay, and what staff changed since stays.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	ChallengeModel,
	ContractTaskModel,
	GameMissionDefModel,
	GameQuestDefModel,
	LawModuleModel,
	mongoose,
	PlayerQuestModel,
	QuestModel,
	UserChallengeModel,
} from "@hype/db";
import { type LawFilter, LawFilterSchema } from "@hype/game-contract";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { isPausedRule } from "../game/challenges-contracts/game-fit";
import { BOSS_MAPS } from "../game/challenges-contracts/job-pool/seed-kit";
import {
	BOSS_MAPS_MIGRATION_ID,
	CONTRACT_FIT_MIGRATION_ID,
	fitContractsOnce,
	RETIRED_MODES_MIGRATION_ID,
	ZOMBIE_MOD_MIGRATION_ID,
} from "./contract-fit";
import {
	CONTRACT_FITS,
	CONTRACT_FITS_RETIRED_MODES,
	CONTRACT_FITS_ZOMBIE_MOD,
} from "./contract-fit-data";

setDefaultTimeout(60_000);

const NOW = new Date("2026-12-24T00:00:00Z");
const ALPHAS = "6b17f60bc0fdef37b6a6e81a";
const PINS = "6b17f60bc0fdef37b6a6e7be";
const KILL = "6b17c131c0fdef37b62bb079";
const DEFLECT = "6b17f60bc0fdef37b6a6e855";
const ZOMBIE_FIRE = "6b17f60bc0fdef37b6a6e869";
const TRANSPORT = "6b17f60bc0fdef37b6a6e81c";
const REVIVES = "6b2bb3a14b723e50d38859ca";
const CREDITS_MISSION = "6b183145c0fdef37b6008bff";
const CREDITS_DAILY = "6b17c150c0fdef37b62c71dd";
const TABLES = "6b17c131c0fdef37b62bb0d0";
const COLLECT_ITEM = "6b17c131c0fdef37b62bb0c6";
const ALIVE = { state: "alive" as const };

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
});
beforeEach(async () => {
	await clearTestDatabase();
});
afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const id = () => new mongoose.Types.ObjectId();

const challenge = (
	_id: string,
	filter: LawFilter,
	lawModuleId = String(id())
) =>
	ChallengeModel.create({
		_id,
		filter,
		lawModuleId,
		name: "A step",
		points: 3,
		setId: id(),
	});

describe("contracts whose rule did not fit", () => {
	test("each is in the list once", () => {
		const ids = [
			...CONTRACT_FITS,
			...CONTRACT_FITS_RETIRED_MODES,
			...CONTRACT_FITS_ZOMBIE_MOD,
		].map((fit) => fit.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	test("a step nothing counts is on hold and keeps its rule", async () => {
		await challenge(ALPHAS, {
			gamemodes: { any: ["*zombie mod"] },
			self: { ...ALIVE, teams: ["blue"] },
			v: 1,
		});
		await fitContractsOnce(NOW);
		const step = await ChallengeModel.findById(ALPHAS).lean();
		const filter = LawFilterSchema.parse(step?.filter);
		expect(isPausedRule(filter)).toBe(true);
		expect(filter.self).toEqual({ ...ALIVE, teams: ["blue"] });
	});

	test("the bowling step counts pins, not kills of players", async () => {
		await challenge(PINS, { v: 1 }, KILL);
		await fitContractsOnce(NOW);
		const pins = await LawModuleModel.findOne({ code: "bowl_pin" }).lean();
		const step = await ChallengeModel.findById(PINS).lean();
		expect(pins).not.toBeNull();
		expect(String(step?.lawModuleId)).toBe(String(pins?._id));
	});

	test("an item step counts items, on the map it names", async () => {
		await challenge(
			TRANSPORT,
			{
				maps: {
					any: [
						{
							caseSensitive: false,
							match: "contains",
							pattern: "cp_orange_plaza",
						},
					],
				},
				v: 1,
			},
			"6b17c131c0fdef37b62bb0a7"
		);
		await fitContractsOnce(NOW);
		const step = await ChallengeModel.findById(TRANSPORT).lean();
		expect(step?.lawModuleId).toEqual(
			new mongoose.Types.ObjectId(COLLECT_ITEM)
		);
		expect(step?.filter.maps.any[0].pattern).toBe("cp_orange_transport");
	});

	test("a step of a mode no server runs moves to one, also after the first list (#2910)", async () => {
		await fitContractsOnce(NOW);
		await mongoose.connection
			.collection<{ _id: string }>("data_migrations")
			.deleteOne({ _id: RETIRED_MODES_MIGRATION_ID });
		const user = id();
		await ChallengeModel.create({
			_id: DEFLECT,
			filter: {
				gamemodes: { any: ["*uberupgrades"] },
				self: { teams: ["red"] },
				v: 1,
			},
			lawModuleId: id(),
			name: "Deflect Projectiles in MvM Uberupgrades",
			points: 30,
			setId: id(),
		});
		await UserChallengeModel.create({
			challengeId: DEFLECT,
			progress: 12,
			setId: id(),
			steamId: "1",
			userId: user,
		});
		const result = await fitContractsOnce(NOW);
		expect(result?.changed.map((row) => row.id)).toEqual([DEFLECT]);
		expect(await ChallengeModel.findById(DEFLECT).lean()).toMatchObject({
			filter: { gamemodes: { any: ["*mvm*"] }, self: { teams: ["red"] } },
			name: "Deflect Projectiles in MvM",
			points: 30,
		});
		expect(await UserChallengeModel.findOne().lean()).toMatchObject({
			progress: 12,
			userId: user,
		});
		expect(await fitContractsOnce(NOW)).toBeNull();
	});

	test("fire damage counts for humans against zombies, also after the other lists (#5206)", async () => {
		await fitContractsOnce(NOW);
		await mongoose.connection
			.collection<{ _id: string }>("data_migrations")
			.deleteOne({ _id: ZOMBIE_MOD_MIGRATION_ID });
		await challenge(ZOMBIE_FIRE, {
			damageTypes: { any: [3] },
			gamemodes: { any: ["*zombie mod"] },
			self: ALIVE,
			v: 1,
		});
		const result = await fitContractsOnce(NOW);
		expect(result?.changed.map((row) => row.id)).toEqual([ZOMBIE_FIRE]);
		const step = await ChallengeModel.findById(ZOMBIE_FIRE).lean();
		expect(LawFilterSchema.parse(step?.filter)).toEqual({
			damageTypes: { any: [3, 8, 17] },
			gamemodes: { any: ["*zombie mod"] },
			self: { ...ALIVE, teams: ["blue"] },
			target: { sameTeam: false, self: false, teams: ["red"] },
			v: 1,
		});
		expect(await fitContractsOnce(NOW)).toBeNull();
	});

	test("a contract on the way changes too, and keeps its progress", async () => {
		const filter = {
			self: ALIVE,
			target: { kind: "human", sameTeam: false, self: false },
			v: 1,
		};
		const task = { contractId: id(), filter, goal: 5, lawModuleId: id() };
		await ContractTaskModel.create({ ...task, _id: REVIVES });
		await ContractTaskModel.create({
			...task,
			data: { templateId: REVIVES },
			progress: 2,
			runId: id(),
		});
		await fitContractsOnce(NOW);
		const tasks = await ContractTaskModel.find().sort({ progress: 1 }).lean();
		expect(tasks.map((t) => [t.progress, t.filter])).toEqual([
			[0, { self: ALIVE, v: 1 }],
			[2, { self: ALIVE, v: 1 }],
		]);
	});

	test("boss map jobs count on boss maps, not on Deathrun, also after the other lists (#5949)", async () => {
		await fitContractsOnce(NOW);
		await mongoose.connection
			.collection<{ _id: string }>("data_migrations")
			.deleteOne({ _id: BOSS_MAPS_MIGRATION_ID });
		const vsh = {
			caseSensitive: false,
			match: "contains" as const,
			pattern: "vsh_",
		};
		const task = {
			contractId: id(),
			data: { map: "*vsh_*", parameters: "" },
			description: "Win # rounds on boss maps",
			filter: { maps: { any: [vsh] }, v: 1 },
			goal: 5,
			lawModuleId: id(),
		};
		const board = await ContractTaskModel.create(task);
		const held = await ContractTaskModel.create({
			...task,
			data: { ...task.data, templateId: String(board._id) },
			progress: 2,
			runId: id(),
		});
		const other = await ContractTaskModel.create({
			...task,
			description: "Win # rounds on Hale's maps",
		});
		const result = await fitContractsOnce(NOW);
		expect(result?.changed.map((row) => row.id).sort()).toEqual(
			[String(board._id), String(held._id)].sort()
		);
		const after = await ContractTaskModel.findById(held._id).lean();
		expect(after).toMatchObject({
			data: {
				map: BOSS_MAPS,
				parameters: "",
				templateId: String(board._id),
			},
			progress: 2,
		});
		expect(LawFilterSchema.parse(after?.filter)).toEqual({
			maps: {
				any: [vsh, { ...vsh, pattern: "ff2_" }],
				none: [{ ...vsh, pattern: "vsh_dr_" }],
			},
			v: 1,
		});
		const kept = await ContractTaskModel.findById(other._id).lean();
		expect(kept?.filter).toEqual(task.filter);
		expect(await fitContractsOnce(NOW)).toBeNull();
	});

	test("a team mission gets its new objective in both places", async () => {
		await GameMissionDefModel.create({
			_id: CREDITS_MISSION,
			code: "credit",
			filter: { self: ALIVE, target: { kind: "robot" }, v: 1 },
			key: "legacy-15",
			lawModuleId: "6b17c131c0fdef37b62bb066",
			name: "Collect Credits",
			points: 3000,
		});
		await fitContractsOnce(NOW);
		const mission = await GameMissionDefModel.findById(CREDITS_MISSION).lean();
		expect(mission?.code).toBe("collect_money");
		expect(String(mission?.lawModuleId)).toBe("6b17c131c0fdef37b62bb064");
		expect(mission?.filter).toEqual({ self: ALIVE, v: 1 });
	});

	test("a player keeps the daily contract they got", async () => {
		const quest = {
			_id: CREDITS_DAILY,
			description: "Collect Credits in Machine Attacks",
			filter: { v: 1 },
			points: 1500,
			reward: 10,
		};
		await QuestModel.create(quest);
		await GameQuestDefModel.create({
			code: "collect_money",
			questId: CREDITS_DAILY,
		});
		await PlayerQuestModel.create({
			progress: 900,
			questId: CREDITS_DAILY,
			steamId: "1",
		});
		await fitContractsOnce(NOW);
		expect(await QuestModel.findById(CREDITS_DAILY).lean()).toMatchObject({
			editedAt: NOW,
			reward: 5,
		});
		expect(await PlayerQuestModel.findOne().lean()).toMatchObject({
			held: { code: "collect_money", points: 1500, reward: 10 },
			progress: 900,
		});
	});

	test("what staff changed since stays, and a second run does nothing", async () => {
		await challenge(ALPHAS, { v: 1 });
		await LawModuleModel.create({ _id: TABLES, code: "collect_collect_table" });
		await LawModuleModel.create({ code: "collect_table" });
		const result = await fitContractsOnce(NOW);
		expect(result?.changed).toEqual([]);
		expect(result?.left).toContain(ALPHAS);
		expect(result?.left).toContain(TABLES);
		expect(await fitContractsOnce(NOW)).toBeNull();
	});

	test("the marker has the old values", async () => {
		await LawModuleModel.create({ _id: TABLES, code: "collect_collect_table" });
		await fitContractsOnce(NOW);
		const marker = await mongoose.connection
			.collection<{ _id: string }>("data_migrations")
			.findOne({ _id: CONTRACT_FIT_MIGRATION_ID });
		expect(marker).toMatchObject({
			at: NOW,
			changed: [
				{
					after: { code: "collect_table" },
					before: { code: "collect_collect_table" },
					collection: "law_modules",
					id: TABLES,
				},
			],
		});
	});
});
