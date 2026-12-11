// Catalogue backfill after the legacy migration (ARCHITECTURE.md §11.3, §17):
// legacy plugin columns that packages/migrate keeps under `legacyExtra` become
// the game models, and a second run changes nothing (idempotent).
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	ChallengeModel,
	CommunityChallengeModel,
	ContractModel,
	ContractTaskModel,
	GameCommunityLawModel,
	GameContentFileModel,
	GameContractMetaModel,
	GameMissionDefModel,
	GameQuestDefModel,
	gameServerAdminLegacyTableMap,
	LawModuleModel,
	MvmMissionCompletionModel,
	mongoose,
	QuestModel,
} from "@hype/db";

import { importContractDefs } from "../challenges-contracts/import";
import { importMissionDefs, importQuestDefs } from "../quests-law/import";
import { clearGameDb, setupGameTests } from "../testing/setup";

const { ObjectId } = mongoose.Types;

beforeAll(async () => {
	await setupGameTests([
		"GameQuestDef",
		"GameMissionDef",
		"GameContractMeta",
		"GameCommunityLaw",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await LawModuleModel.create([
		{ code: "kill", legacyId: 1 },
		{ code: "damage", legacyId: 2 },
	]);
});

describe("quests-law backfill", () => {
	test("GameQuestDef + Quest.filter from legacyExtra, idempotent", async () => {
		const live = new ObjectId();
		const retired = new ObjectId();
		const unknownModule = new ObjectId();
		await QuestModel.collection.insertMany([
			{
				_id: live,
				description: "Kill 10 scouts as soldier",
				enabled: true,
				legacyExtra: {
					law_module: 1,
					quest_module_gamemode: "",
					quest_module_map: "",
					quest_module_parameters: "soldier",
					quest_removed: 0,
					quest_type: "PvP",
				},
				legacyId: 11,
				points: 10,
			},
			{
				_id: retired,
				description: "Old",
				legacyExtra: { law_module: 2, quest_removed: 1, quest_type: "MvM" },
				legacyId: 12,
				points: 5,
			},
			{
				_id: unknownModule,
				description: "Broken",
				legacyExtra: { law_module: 99 },
				legacyId: 13,
				points: 1,
			},
		]);

		const first = await importQuestDefs();
		expect(first.quests).toBe(3);
		expect(first.defs).toBe(3);
		expect(first.filters).toBe(3);
		expect(first.missingModule).toEqual([13]);

		const defs = await GameQuestDefModel.find({}).lean();
		const byQuest = new Map(defs.map((d) => [String(d.questId), d]));
		expect(byQuest.get(String(live))).toMatchObject({
			code: "kill",
			retired: false,
			type: "PvP",
		});
		expect(byQuest.get(String(retired))).toMatchObject({
			code: "damage",
			retired: true,
			type: "MvM",
		});
		expect(byQuest.get(String(unknownModule))?.code).toBe("");
		const quest = await QuestModel.findById(live).lean();
		expect(quest?.filter).toMatchObject({ v: 1 });

		const second = await importQuestDefs();
		expect(second.defs).toBe(0);
		expect(second.filters).toBe(0);
		expect(await GameQuestDefModel.countDocuments()).toBe(3);
	});
});

describe("team mission backfill", () => {
	test("team-mission rows in mvm_mission_completions → GameMissionDef, idempotent", async () => {
		const real = new ObjectId();
		await MvmMissionCompletionModel.collection.insertMany([
			// Game `mission` rows the stats map sent to the completion collection.
			{
				legacyExtra: {
					enabled: 1,
					gamemode: "PvP,Co-Op",
					law_module: 1,
					law_parameters: "soldier",
					map: "",
					name: "Team kills",
					points: 50,
					score: 2,
				},
				legacyId: 7,
			},
			{
				legacyExtra: {
					enabled: 0,
					gamemode: "All",
					law_module: 2,
					law_parameters: "",
					map: "pl_",
					name: "Damage",
					points: 0,
					score: 0,
				},
				legacyId: 8,
			},
			{
				legacyExtra: { law_module: 99, name: "Broken" },
				legacyId: 9,
			},
			// A real MvM completion is left alone.
			{
				_id: real,
				completedAt: new Date(),
				steamId: "76561198000000001",
				time: 1234,
			},
		]);

		const first = await importMissionDefs();
		expect(first.found).toBe(3);
		expect(first.defs).toBe(2);
		expect(first.removed).toBe(2);
		expect(first.missingModule).toEqual([9]);

		const defs = await GameMissionDefModel.find({}).sort({ key: 1 }).lean();
		expect(defs).toHaveLength(2);
		expect(defs[0]).toMatchObject({
			code: "kill",
			enabled: true,
			gamemode: "PvP,Co-Op",
			key: "legacy-7",
			legacyId: 7,
			map: "",
			name: "Team kills",
			points: 50,
			score: 2,
		});
		expect(defs[0]?.filter).toMatchObject({ v: 1 });
		expect(defs[1]).toMatchObject({
			code: "damage",
			enabled: false,
			key: "legacy-8",
			map: "pl_",
			points: 1,
		});
		expect(await MvmMissionCompletionModel.exists({ _id: real })).toBeTruthy();
		// The unmatched row stays for a re-run once its law module exists.
		expect(await MvmMissionCompletionModel.countDocuments()).toBe(2);

		const second = await importMissionDefs();
		expect(second).toMatchObject({ defs: 0, found: 1, removed: 0 });
		expect(await GameMissionDefModel.countDocuments()).toBe(2);

		// A re-migration puts the rows back: the defs are unchanged, the copies go.
		await MvmMissionCompletionModel.collection.insertOne({
			legacyExtra: {
				enabled: 1,
				gamemode: "PvP,Co-Op",
				law_module: 1,
				law_parameters: "soldier",
				map: "",
				name: "Team kills",
				points: 50,
				score: 2,
			},
			legacyId: 7,
		});
		const third = await importMissionDefs();
		expect(third).toMatchObject({ defs: 0, found: 2, removed: 1 });
	});
});

describe("challenges-contracts backfill", () => {
	test("contract meta, task law data, community law, challenge filter", async () => {
		const contract = new ObjectId();
		const template = new ObjectId();
		const runTask = new ObjectId();
		const community = new ObjectId();
		await ContractModel.collection.insertOne({
			_id: contract,
			enabled: true,
			legacyExtra: {
				author: "Pauling",
				description: "Help the Administrator",
				level: 9,
				name: "Mann Co. Job",
				score: 0,
				timelimit: 3600,
			},
			legacyId: 5,
		});
		await ContractTaskModel.collection.insertMany([
			{
				_id: template,
				contractId: contract,
				legacyExtra: {
					law_gamemode: "",
					law_map: "ctf_",
					law_module: 2,
					law_parameters: "",
					name: "Deal 500 damage",
					points: 500,
				},
			},
			// a run copy: never touched by the template backfill
			{
				_id: runTask,
				contractId: contract,
				legacyExtra: { law_module: 1 },
				runId: new ObjectId(),
			},
		]);
		await CommunityChallengeModel.collection.insertOne({
			_id: community,
			disabled: false,
			legacyExtra: {
				challenge_module_gamemode: "",
				challenge_module_map: "",
				challenge_module_parameters: "",
				law_module: 1,
			},
			legacyId: 3,
			name: "Community kills",
			points: 100_000,
		});
		await ChallengeModel.collection.insertOne({
			map: "pl_",
			name: "Payload kills",
			parameters: "",
			points: 5,
			setId: new ObjectId(),
		});

		const first = await importContractDefs();
		expect(first).toMatchObject({
			challengeFilters: 1,
			communityLaws: 1,
			contracts: 1,
			missingModule: [],
			tasks: 1,
		});
		const c = await ContractModel.findById(contract).lean();
		expect(c).toMatchObject({
			description: "Help the Administrator",
			name: "Mann Co. Job",
		});
		const meta = await GameContractMetaModel.findOne({
			contractId: contract,
		}).lean();
		expect(meta).toMatchObject({
			author: "Pauling",
			level: 5,
			scoreGoal: 0,
			timeLimitSeconds: 3600,
		});
		const t = await ContractTaskModel.findById(template).lean();
		expect(t).toMatchObject({
			data: { gamemode: "", map: "ctf_", parameters: "" },
			description: "Deal 500 damage",
			goal: 500,
		});
		expect(t?.filter).toBeDefined();
		const lawDamage = await LawModuleModel.findOne({ code: "damage" }).lean();
		expect(String(t?.lawModuleId)).toBe(String(lawDamage?._id));
		const untouched = await ContractTaskModel.findById(runTask).lean();
		expect(untouched?.lawModuleId).toBeUndefined();
		const law = await GameCommunityLawModel.findOne({
			challengeId: community,
		}).lean();
		expect(law?.module).toBe("kill");
		const challenge = await ChallengeModel.findOne({
			name: "Payload kills",
		}).lean();
		expect(challenge?.filter).toBeDefined();

		const second = await importContractDefs();
		expect(second.challengeFilters).toBe(0);
		expect(await GameContractMetaModel.countDocuments()).toBe(1);
		expect(await GameCommunityLawModel.countDocuments()).toBe(1);
	});
});

describe("legacy table maps", () => {
	test("file rows get defaults and a known content type", async () => {
		const { file, welcome } = gameServerAdminLegacyTableMap;
		expect(
			file.transform({
				download: 1,
				path: " sound/a.mp3 ",
				precache: 1,
				type: "Sound",
			})
		).toEqual({
			download: true,
			enabled: true,
			path: "sound/a.mp3",
			precache: true,
			type: "sound",
		});
		expect(
			file.transform({
				download: 0,
				path: "models/x.mdl",
				precache: 0,
				type: "mdl",
			})
		).toMatchObject({
			download: false,
			type: "generic",
		});
		expect(file.transform({ path: "" })).toBeNull();
		expect(welcome.transform({ gamemode: "", message: "x" })).toBeNull();
		// The imported row satisfies the model (enabled rows are what /server/content serves).
		const doc = file.transform({
			download: 1,
			path: "materials/a.vmt",
			precache: 0,
			type: "material",
		});
		await GameContentFileModel.collection.insertOne({ ...doc, legacyId: 1 });
		expect(await GameContentFileModel.countDocuments({ enabled: true })).toBe(
			1
		);
	});
});
