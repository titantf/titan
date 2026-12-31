// The editor of daily contracts on the server (#1699): an old contract opens
// with its objective, the card is right before a save, and the staff log says
// what changed.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	type DailyContractInput,
	dailyContractInputSchema,
} from "@hype/contracts/daily-contracts";
import {
	GameQuestDefModel,
	LawModuleModel,
	QuestModel,
	ServerLogModel,
} from "@hype/db";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { input, STAFF } from "./quest-admin.fixtures";

let admin: typeof import("./quest-admin");

beforeAll(async () => {
	await setupGameTests(["PlayerQuest", "Quest"]);
	admin = await import("./quest-admin");
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await LawModuleModel.create({ code: "kill" });
});

const add = async (fields: Partial<DailyContractInput> = {}) =>
	(await admin.createDailyContract(input(fields), STAFF)).id;

const logged = async () =>
	(await ServerLogModel.find().sort({ _id: 1 }).lean()).map((r) => r.message);

describe("the editor", () => {
	/** A contract from the old site: no picked objective, only the rule. */
	async function imported(filter: unknown, code = "kill") {
		const quest = await QuestModel.create({
			description: "Old",
			enabled: false,
			filter,
			points: 10,
			reward: 10,
		});
		await GameQuestDefModel.create({ code, questId: quest._id, type: "PvP" });
		return String(quest._id);
	}

	test("opens an old contract with its objective in the pickers", async () => {
		const id = await imported({ self: { classes: ["scout"] }, v: 1 });
		const opened = await admin.dailyContractForEdit(id);
		expect(opened).toMatchObject({ goal: 10, hard: true, holders: 0 });
		expect(opened.task).toMatchObject({ classes: ["scout"], code: "kill" });
	});

	test("keeps an objective its pickers cannot show", async () => {
		const filter = { streak: { kind: "onelife", max: 5 }, v: 1 };
		const id = await imported(filter);
		expect((await admin.dailyContractForEdit(id)).task).toBeNull();
		await admin.updateDailyContract(id, input({ task: null }), STAFF);
		const copy = await add({ ruleFrom: id, task: null });
		for (const questId of [id, copy]) {
			// biome-ignore lint/performance/noAwaitInLoops: two reads of a test
			const row = await QuestModel.findById(questId).lean();
			expect(row).toMatchObject({ filter, points: 25 });
		}
	});

	test("shows the card before it is saved", async () => {
		const card = await admin.previewDailyContract(input({ hard: true }));
		expect(card.description).toStartWith("Get kills");
		expect(card).toMatchObject({ goal: 25, hard: true });
		expect(card.rule.module).toBe("kill");
		expect(card.rewards).toEqual([
			{ amount: 4000, kind: "xp" },
			{ amount: 200, kind: "gems" },
		]);
		expect(card.rewardsWithPass.map((r) => r.kind)).toEqual([
			"xp",
			"battlepassXp",
		]);
		expect(await QuestModel.countDocuments()).toBe(0);
		expect(await logged()).toEqual([]);
	});

	test("does not turn on what the game cannot count, or what is over", async () => {
		const broken = await QuestModel.create({
			description: "Win 3 rounds",
			enabled: false,
			points: 3,
		});
		const over = await add({ enabled: false, endsAt: new Date(0) });
		await expect(
			admin.setDailyContractEnabled(String(broken._id), true, STAFF)
		).rejects.toMatchObject({ code: "NO_OBJECTIVE", status: 409 });
		await expect(
			admin.setDailyContractEnabled(over, true, STAFF)
		).rejects.toMatchObject({ code: "ENDED", status: 409 });
	});

	test("writes every change in the staff log", async () => {
		const id = await add();
		await admin.updateDailyContract(
			id,
			input({ frequency: "rare", goal: 50 }),
			STAFF
		);
		await admin.setDailyContractEnabled(id, false, STAFF);
		await admin.removeDailyContract(id, STAFF);
		const [added, changed, off, removed, ...rest] = await logged();
		expect(added).toContain('added the daily contract "Get kills"');
		expect(changed).toContain("goal 25 → 50, drops normal → rare");
		expect(off).toContain("turned off the daily contract");
		expect(removed).toContain("removed the daily contract");
		expect(rest).toEqual([]);
	});

	test("does not undo what somebody else changed since it was opened (#6061)", async () => {
		const id = await add();
		const { version } = await admin.dailyContractForEdit(id);
		const save = (seen: string | null, goal: number) =>
			admin.updateDailyContract(
				id,
				dailyContractInputSchema.parse({ ...input({ goal }), version: seen }),
				STAFF
			);
		await admin.setDailyContractEnabled(id, false, STAFF);
		await expect(save(version, 50)).rejects.toMatchObject({ status: 409 });
		await expect(save(null, 50)).rejects.toMatchObject({ status: 409 });
		const kept = await admin.dailyContractForEdit(id);
		expect(kept).toMatchObject({ enabled: false, goal: 25 });
		await save(kept.version, 50);
		await expect(save(kept.version, 75)).rejects.toMatchObject({ status: 409 });
		expect((await admin.dailyContractForEdit(id)).goal).toBe(50);
	});

	test("an old contract without a version saves once with none", async () => {
		const id = await imported({ v: 1 });
		const { version } = await admin.dailyContractForEdit(id);
		expect(version).toBeNull();
		await admin.updateDailyContract(id, { ...input(), version: null }, STAFF);
		await expect(
			admin.updateDailyContract(id, { ...input(), version: null }, STAFF)
		).rejects.toMatchObject({ status: 409 });
	});

	test("saves, shows and logs a time limit (#349)", async () => {
		const id = await add();
		const opened = async () =>
			(await admin.dailyContractForEdit(id)).timeLimitHours;
		expect(await opened()).toBeNull();
		await admin.updateDailyContract(id, input({ timeLimitHours: 24 }), STAFF);
		expect(await opened()).toBe(24);
		await admin.updateDailyContract(id, input(), STAFF);
		expect(await opened()).toBeNull();
		const [, on, off] = await logged();
		expect(on).toContain("time limit none → 24 h");
		expect(off).toContain("time limit 24 h → none");
	});

	test("saves, shows and logs a rarity (#193)", async () => {
		const id = await add({ hard: true });
		const rare = input({ hard: true, rarity: "Rare" });
		const card = await admin.previewDailyContract(rare);
		expect(card).toMatchObject({ hard: false, rarity: "Rare" });
		expect(card.rewards).toEqual([
			{ amount: 3000, kind: "xp" },
			{ amount: 150, kind: "gems" },
		]);
		await admin.updateDailyContract(id, rare, STAFF);
		expect(await admin.dailyContractForEdit(id)).toMatchObject({
			hard: false,
			rarity: "Rare",
		});
		await admin.updateDailyContract(id, input(), STAFF);
		expect((await admin.dailyContractForEdit(id)).rarity).toBeNull();
		const [, on, off] = await logged();
		expect(on).toContain("difficulty hard → rare");
		expect(off).toContain("difficulty rare → normal");
	});

	test("a group contract has no rarity, and an older editor sends none", async () => {
		const group = input({ rarity: "Rare", scope: "server" });
		await expect(admin.createDailyContract(group, STAFF)).rejects.toMatchObject(
			{ code: "GROUP_RARITY", status: 400 }
		);
		expect(dailyContractInputSchema.safeParse(group).success).toBe(false);
		const { rarity: _none, ...old } = input();
		expect(dailyContractInputSchema.parse(old).rarity).toBeNull();
		const unknown = { ...old, rarity: "Mythic" };
		expect(dailyContractInputSchema.safeParse(unknown).success).toBe(false);
	});

	test("an editor from before time limits still saves", () => {
		const { timeLimitHours: _none, ...old } = input();
		expect(dailyContractInputSchema.parse(old).timeLimitHours).toBeNull();
		for (const timeLimitHours of [0, 1.5, 721]) {
			const typed = { ...old, timeLimitHours };
			expect(dailyContractInputSchema.safeParse(typed).success).toBe(false);
		}
	});
});
