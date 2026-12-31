// HTTP-level checks of the contract admin tooling: who may make a contract,
// the templates (tasks and rewards) a contract is offered with, and the
// contract rank ladder. Shared harness in progression-routes.fixtures.ts.
import { describe, expect, test } from "bun:test";

import { RANK_DEFAULTS } from "@hype/contracts/contract-ranks";
import {
	BattlepassRewardModel,
	CampaignModel,
	ContractModel,
	ContractOfferModel,
	ContractTaskModel,
	GameContractMetaModel,
	GameContractRewardModel,
	LawModuleModel,
	mongoose,
	ServerLogModel,
	StoreItemModel,
} from "@hype/db";

import {
	codeOf,
	makeUser,
	send,
	setupProgressionRoutes,
} from "./progression-routes.fixtures";

setupProgressionRoutes();

describe("making a contract", () => {
	test("a player cannot", async () => {
		const player = await makeUser();
		const res = await send("POST", "/admin/contracts", player, {
			chance: 100,
			description: "Melee kills",
			enabled: true,
			expireSeconds: 86_400,
			maxQuantity: 1,
			name: "Naughty List",
		});
		expect(res.status).toBe(403);
	});
});

describe("an item sold for gems is no reward (#233)", () => {
	test("of a contract, nor of a battle pass, and the old rewards stay", async () => {
		const admin = await makeUser();
		const as = { role: "admin" };
		const plain = await StoreItemModel.create({ name: "Plain", price: 100 });
		const sold = await StoreItemModel.create({
			currency: "gems",
			currencyPrice: 200,
			name: "Sold for gems",
			price: 0,
		});
		const contract = await ContractModel.create({ name: "Gem rewards" });
		const campaign = await CampaignModel.create({
			endsAt: new Date(Date.now() + 3_600_000),
			name: "Gem rewards",
			slug: "gem-rewards",
			startsAt: new Date(),
		});
		const contractId = String(contract._id);
		const campaignId = String(campaign._id);
		const ofContract = (id: unknown) =>
			send(
				"PUT",
				`/admin/contracts/${contractId}/rewards`,
				admin,
				{ rewards: [{ itemId: String(id), quantity: 1 }] },
				as
			);
		const passPath = `/admin/campaigns/${campaignId}/rewards`;
		const ofPass = async (id: unknown) => {
			const opened = await send("GET", passPath, admin, null, as);
			const { version } = (await opened.json()) as { version: string };
			return await send(
				"PUT",
				passPath,
				admin,
				{ rewards: [{ itemId: String(id), level: 1 }], version },
				as
			);
		};
		expect((await ofContract(plain._id)).status).toBe(200);
		expect((await ofPass(plain._id)).status).toBe(200);

		const contractAnswer = await ofContract(sold._id);
		expect(contractAnswer.status).toBe(409);
		expect(await codeOf(contractAnswer)).toBe("REWARD_COSTS_GEMS");
		const passAnswer = await ofPass(sold._id);
		expect(passAnswer.status).toBe(409);
		expect(await codeOf(passAnswer)).toBe("REWARD_COSTS_GEMS");

		const itemId = plain._id;
		expect(
			await GameContractRewardModel.countDocuments({ contractId, itemId })
		).toBe(1);
		expect(
			await BattlepassRewardModel.countDocuments({ campaignId, itemId })
		).toBe(1);
	});
});

describe("contract templates (tasks + rewards)", () => {
	test("a new contract is offered only once it has tasks; runs keep their copies", async () => {
		const admin = await makeUser();
		const as = { role: "admin" };
		const created = await send(
			"POST",
			"/admin/contracts",
			admin,
			{
				chance: 100,
				description: "Kill robots",
				enabled: true,
				expireSeconds: 86_400,
				maxQuantity: 2,
				name: "Templates test",
			},
			as
		);
		expect(created.status).toBe(201);
		const contractId = String(((await created.json()) as { _id: string })._id);
		const module = await LawModuleModel.create({ code: "kills_tpl" });
		const item = await StoreItemModel.create({
			name: "Template reward",
			price: 100,
			quality: "Rare",
		});

		// Without tasks the restock skips it (legacy dailyjobs.php).
		const empty = await send(
			"POST",
			"/admin/contracts/restock",
			admin,
			{ reason: "contract template test" },
			as
		);
		expect(empty.status).toBe(200);
		expect(await ContractOfferModel.countDocuments({ contractId })).toBe(0);

		const overview0 = (await (
			await send("GET", "/admin/overview", admin, null, as)
		).json()) as { contracts: { _id: string; taskCount: number }[] };
		expect(
			overview0.contracts.find((c) => c._id === contractId)?.taskCount
		).toBe(0);

		// Unknown LAW parameter tokens and unknown modules are refused.
		const badParams = await send(
			"PUT",
			`/admin/contracts/${contractId}/tasks`,
			admin,
			{
				tasks: [
					{
						description: "x",
						goal: 5,
						lawModuleId: String(module._id),
						parameters: "definitely_not_a_token",
					},
				],
			},
			as
		);
		expect(badParams.status).toBe(400);
		expect(await codeOf(badParams)).toBe("INVALID_LAW_PARAMETERS");
		// So is a mode no server runs (#2910).
		const badMode = await send(
			"PUT",
			`/admin/contracts/${contractId}/tasks`,
			admin,
			{
				tasks: [
					{
						description: "x",
						gamemode: "*uberupgrades",
						goal: 5,
						lawModuleId: String(module._id),
					},
				],
			},
			as
		);
		expect(badMode.status).toBe(400);
		expect(await codeOf(badMode)).toBe("UNKNOWN_GAMEMODE");
		const badModule = await send(
			"PUT",
			`/admin/contracts/${contractId}/tasks`,
			admin,
			{
				tasks: [
					{
						description: "x",
						goal: 5,
						lawModuleId: String(new mongoose.Types.ObjectId()),
					},
				],
			},
			as
		);
		expect(await codeOf(badModule)).toBe("UNKNOWN_LAW_MODULE");

		// A run in progress has its own copy (runId set): never replaced.
		const runCopy = await ContractTaskModel.create({
			contractId,
			description: "run copy",
			goal: 1,
			runId: new mongoose.Types.ObjectId(),
		});

		const saved = await send(
			"PUT",
			`/admin/contracts/${contractId}/tasks`,
			admin,
			{
				tasks: [
					{
						description: "Kill 50 robots",
						goal: 50,
						lawModuleId: String(module._id),
						parameters: "robot!ENEMY,alive",
					},
					{
						description: "Kill 5 robots on Coaltown",
						goal: 5,
						lawModuleId: String(module._id),
						map: "mvm_coaltown",
					},
				],
			},
			as
		);
		expect(saved.status).toBe(200);
		const templates = (await saved.json()) as {
			tasks: { description: string; filter: unknown; parameters: string }[];
		};
		expect(templates.tasks.map((t) => t.description)).toEqual([
			"Kill 50 robots",
			"Kill 5 robots on Coaltown",
		]);
		expect(templates.tasks[0]?.parameters).toBe("robot!ENEMY,alive");
		expect(templates.tasks[0]?.filter).toMatchObject({ v: 1 });
		expect(await ContractTaskModel.exists({ _id: runCopy._id })).not.toBeNull();

		const rewards = await send(
			"PUT",
			`/admin/contracts/${contractId}/rewards`,
			admin,
			{ rewards: [{ itemId: String(item._id), quantity: 2 }] },
			as
		);
		expect(rewards.status).toBe(200);
		expect(await GameContractRewardModel.countDocuments({ contractId })).toBe(
			1
		);
		// Specific staff audit entries (items and quantities), not the generic
		// "PUT /…/rewards (id=…)" line.
		const audit = await ServerLogModel.find({
			message: { $regex: `contract .*\\(${contractId}\\)` },
		}).lean();
		expect(audit.map((row) => row.message)).toEqual(
			expect.arrayContaining([
				expect.stringContaining("replaced the tasks of contract"),
				expect.stringContaining(
					`replaced the rewards of contract "Templates test" (${contractId}): 0 → 1 reward lines [Template reward (${String(item._id)}) ×2]`
				),
			])
		);
		const read = (await (
			await send(
				"GET",
				`/admin/contracts/${contractId}/templates`,
				admin,
				null,
				as
			)
		).json()) as {
			rewards: { name: string; quantity: number }[];
			tasks: unknown[];
		};
		expect(read.tasks).toHaveLength(2);
		expect(read.rewards).toEqual([
			expect.objectContaining({ name: "Template reward", quantity: 2 }),
		]);

		// Now the restock offers it.
		await send(
			"POST",
			"/admin/contracts/restock",
			admin,
			{ reason: "contract template test" },
			as
		);
		expect(await ContractOfferModel.countDocuments({ contractId })).toBe(2);
		const overview = (await (
			await send("GET", "/admin/overview", admin, null, as)
		).json()) as { contracts: { _id: string; taskCount: number }[] };
		expect(
			overview.contracts.find((c) => c._id === contractId)?.taskCount
		).toBe(2);
		expect(await ContractModel.exists({ _id: contractId })).not.toBeNull();
	});

	test("non-admins cannot edit templates", async () => {
		const user = await makeUser();
		const res = await send(
			"PUT",
			`/admin/contracts/${String(new mongoose.Types.ObjectId())}/tasks`,
			user,
			{ tasks: [] }
		);
		expect(res.status).toBe(403);
	});
});

describe("the time limit of a ranked contract (admin)", () => {
	const as = { role: "admin" };
	const DAY = 86_400;

	test("a save that leaves it alone keeps the rank's; a typed one is its own", async () => {
		const admin = await makeUser();
		const contract = await ContractModel.create({ name: "Hundred years" });
		const contractId = contract._id;
		// As the class contracts are seeded: no time limit of its own.
		await GameContractMetaModel.create({
			author: "The Administrator",
			category: "class",
			contractId,
			level: 5,
			tier: "year100",
			timeLimitSeconds: 0,
		});
		const path = `/admin/contracts/${String(contractId)}/meta`;
		const save = async (meta: object) => {
			const res = await send("PUT", path, admin, { meta, reason: "test" }, as);
			expect(res.status).toBe(200);
			return (await res.json()) as { timeLimitSeconds: number };
		};
		const stored = async () =>
			(await GameContractMetaModel.findOne({ contractId }).lean())
				?.timeLimitSeconds;

		const read = await send("GET", path, admin, null, as);
		const shown = (await read.json()) as { timeLimitSeconds: number };
		expect(shown.timeLimitSeconds).toBe(120 * DAY);

		const renamed = await save({ ...shown, author: "Miss Pauling" });
		expect(renamed.timeLimitSeconds).toBe(120 * DAY);
		expect(await stored()).toBe(0);
		// Another rank and the time limit left alone: it gets the new rank's.
		const moved = await save({ ...renamed, tier: "s" });
		expect(moved.timeLimitSeconds).toBe(7 * DAY);
		expect(await stored()).toBe(0);

		const typed = await save({ ...moved, timeLimitSeconds: 2 * DAY });
		expect(typed.timeLimitSeconds).toBe(2 * DAY);
		expect(await stored()).toBe(2 * DAY);
		// Its own time limit stays its own.
		await save({ ...typed, author: "Saxton Hale" });
		expect(await stored()).toBe(2 * DAY);
	});
});

const RANKS_CHANGED = /changed the contract ranks/;

describe("contract ranks (admin)", () => {
	const as = { role: "admin" };
	const rules = {
		...RANK_DEFAULTS,
		s: { clears: 4, minLevel: 20, timeLimitDays: 5 },
	};

	test("staff read the ladder, replace it with a reason, and it is audited", async () => {
		const admin = await makeUser();
		const read = await send("GET", "/admin/contract-ranks", admin, null, as);
		expect(((await read.json()) as { rules: unknown }).rules).toEqual(
			RANK_DEFAULTS
		);
		const saved = await send(
			"PUT",
			"/admin/contract-ranks",
			admin,
			{ reason: "softer start", rules },
			as
		);
		expect(saved.status).toBe(200);
		expect(((await saved.json()) as { rules: unknown }).rules).toEqual(rules);
		const log = await ServerLogModel.findOne({
			message: RANKS_CHANGED,
		}).lean();
		expect(log?.message).toContain(
			"S Class level 25, 10 clears, 7 days → S Class level 20, 4 clears, 5 days"
		);
		expect(log?.message).toContain("(softer start)");
	});

	test("out-of-range values and missing ranks are refused", async () => {
		const admin = await makeUser();
		const bad = await send(
			"PUT",
			"/admin/contract-ranks",
			admin,
			{
				reason: "typo",
				rules: { ...rules, ss: { ...rules.ss, timeLimitDays: 0 } },
			},
			as
		);
		expect(bad.status).toBe(400);
		const { year100: _, ...missing } = rules;
		const partial = await send(
			"PUT",
			"/admin/contract-ranks",
			admin,
			{ reason: "typo", rules: missing },
			as
		);
		expect(partial.status).toBe(400);
	});

	test("non-admins cannot read or change the ladder", async () => {
		const user = await makeUser();
		expect(
			(await send("GET", "/admin/contract-ranks", user, null)).status
		).toBe(403);
		expect(
			(
				await send("PUT", "/admin/contract-ranks", user, {
					reason: "x",
					rules,
				})
			).status
		).toBe(403);
	});
});
