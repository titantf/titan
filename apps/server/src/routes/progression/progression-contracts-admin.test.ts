// HTTP-level checks of the contract admin tooling: the season tag, the
// templates (tasks and rewards) a contract is offered with, and the contract
// rank ladder. Shared harness in progression-routes.fixtures.ts.
import { describe, expect, test } from "bun:test";

import { RANK_DEFAULTS } from "@hype/contracts/contract-ranks";
import {
	ContractModel,
	ContractOfferModel,
	ContractTaskModel,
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

describe("season tag on a contract", () => {
	const body = {
		chance: 100,
		description: "Melee kills",
		enabled: true,
		expireSeconds: 86_400,
		maxQuantity: 1,
		name: "Naughty List",
	};

	test("an admin tags and untags a contract with a known season; an unknown one is refused", async () => {
		const admin = await makeUser();
		const as = { role: "admin" };
		const created = await send(
			"POST",
			"/admin/contracts",
			admin,
			{ ...body, season: "christmas-2026" },
			as
		);
		expect(created.status).toBe(201);
		const dto = (await created.json()) as { id: string; season: string | null };
		expect(dto.season).toBe("christmas-2026");

		const unknown = await send(
			"PATCH",
			`/admin/contracts/${dto.id}`,
			admin,
			{ season: "free-hats" },
			as
		);
		expect(unknown.status).toBe(400);

		const cleared = await send(
			"PATCH",
			`/admin/contracts/${dto.id}`,
			admin,
			{ season: null },
			as
		);
		expect(cleared.status).toBe(200);
		expect(((await cleared.json()) as { season: string | null }).season).toBe(
			null
		);
	});

	test("a player cannot tag a contract", async () => {
		const player = await makeUser();
		const res = await send("POST", "/admin/contracts", player, {
			...body,
			season: "christmas-2026",
		});
		expect(res.status).toBe(403);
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

const RANKS_CHANGED = /changed the contract ranks/u;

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
