// The reads behind the challenge packs of the contracts hub (#1459): the
// rules, the texts and the packs to finish first come from the rows the
// challenges hub already read.
// Run: cd apps/server && bun test src/services/progression/hub/hub-challenges.test.ts
import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeRequirementModel,
	ChallengeSetModel,
	LawModuleModel,
	mongoose,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import { challengeLaw } from "../../game/challenges-contracts/bot-tasks";
import { heldChallenges } from "./hub-challenges";

const DAY = 86_400_000;

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("heldChallenges", () => {
	test("reads the steps, modules and prerequisites once, with rules and order", async () => {
		const now = new Date();
		const [kill, heal] = await LawModuleModel.insertMany([
			{ code: "kill", description: "Kill a player" },
			{ code: "heal", description: "Heal a player" },
		]);
		const group = await ChallengeCategoryModel.create({
			enabled: true,
			name: "Tour",
		});
		const makeSet = (name: string) =>
			ChallengeSetModel.create({
				categoryId: group._id,
				description: "",
				enabled: true,
				expiresAt: new Date(now.getTime() + 30 * DAY),
				name,
				rewardRequirement: 0,
				unlockAt: new Date(now.getTime() - DAY),
			});
		const alpha = await makeSet("Alpha");
		const beta = await makeSet("Beta");
		const last = await makeSet("Last");
		// On, but in a group that is off: no card (#3182).
		const off = await ChallengeCategoryModel.create({
			enabled: false,
			name: "Off",
		});
		const hidden = await makeSet("Hidden");
		await ChallengeSetModel.updateOne(
			{ _id: hidden._id },
			{ $set: { categoryId: off._id } }
		);
		// Beta was added first, but its row is written after Alpha's.
		const first = new mongoose.Types.ObjectId();
		const second = new mongoose.Types.ObjectId();
		await ChallengeRequirementModel.insertMany([
			{ _id: second, requiredSetId: alpha._id, setId: last._id },
			{ _id: first, requiredSetId: beta._id, setId: last._id },
		]);
		const step = (
			setId: mongoose.Types.ObjectId,
			name: string,
			lawModuleId: unknown,
			opensInDays = -1
		) => ({
			description: "",
			lawModuleId,
			map: "ctf_2fort",
			name,
			points: 5,
			setId,
			unlockAt: new Date(now.getTime() + opensInDays * DAY),
		});
		await ChallengeModel.insertMany([
			step(alpha._id, "Alpha step", kill?._id),
			step(beta._id, "Beta step", kill?._id),
			step(hidden._id, "Hidden step", kill?._id),
			step(last._id, "Open step", kill?._id),
			step(last._id, "Later step", heal?._id, 3),
		]);
		const stored = await ChallengeModel.find({ setId: last._id }).lean();
		const filterOf = (name: string, module: string) => {
			const row = stored.find((c) => c.name === name);
			return row ? challengeLaw(row, module).filter : undefined;
		};

		const player = new mongoose.Types.ObjectId();
		const firstTime = await heldChallenges(player, now);
		const spies = [
			spyOn(ChallengeModel, "find"),
			spyOn(ChallengeSetModel, "find"),
			spyOn(ChallengeRequirementModel, "find"),
			spyOn(LawModuleModel, "find"),
		];
		const going = heldChallenges(player, now);
		const atOnce = spies.map((spy) => spy.mock.calls.length);
		const packs = await going;
		const reads = spies.map((spy) => spy.mock.calls.length);
		for (const spy of spies) {
			spy.mockRestore();
		}
		// Steps and sets: the live packs and the packs to finish first.
		// Modules: codes and texts in one read (#3182).
		expect(reads).toEqual([2, 2, 1, 1]);
		// None of them waits for another once the packs were read before (#3182).
		expect(atOnce).toEqual(reads);
		expect(packs).toEqual(firstTime);

		expect(packs.map((p) => p.name)).toEqual(["Alpha", "Beta", "Last"]);
		const [, , card] = packs;
		expect(card?.status).toBe("locked");
		expect(card?.pack?.after).toEqual([
			{ done: false, name: "Beta" },
			{ done: false, name: "Alpha" },
		]);
		expect(card?.tasks.map((t) => t.rule)).toEqual([
			expect.objectContaining({
				filter: filterOf("Open step", "kill"),
				module: "kill",
				moduleDescription: "Kill a player",
			}),
		]);
		expect(card?.pack?.steps[1]?.preview).toMatchObject({
			goal: 5,
			rule: {
				filter: filterOf("Later step", "heal"),
				module: "heal",
				moduleDescription: "Heal a player",
			},
		});
	});

	test("shows what staff changed since the last read at once", async () => {
		const now = new Date();
		const player = new mongoose.Types.ObjectId();
		const stepsOf = async () =>
			(await heldChallenges(player, now)).map((p) => [
				p.name,
				p.pack?.steps.map((s) => s.name),
			]);
		expect(await stepsOf()).toEqual([
			["Alpha", ["Alpha step"]],
			["Beta", ["Beta step"]],
			["Last", ["Open step", "Later step"]],
		]);

		// A new text, a pack that is off, and a pack that was not there.
		await ChallengeModel.updateOne(
			{ name: "Alpha step" },
			{ $set: { name: "New name" } }
		);
		const beta = await ChallengeSetModel.findOneAndUpdate(
			{ name: "Beta" },
			{ $set: { enabled: false } }
		).lean();
		const old = await ChallengeModel.findOne({ name: "Beta step" }).lean();
		if (!(beta && old)) {
			throw new Error("The pack of the first test is gone");
		}
		const added = await ChallengeSetModel.create({
			categoryId: beta.categoryId,
			description: "",
			enabled: true,
			expiresAt: new Date(now.getTime() + 30 * DAY),
			name: "Extra",
			rewardRequirement: 0,
			unlockAt: new Date(now.getTime() - DAY),
		});
		await ChallengeModel.create({
			description: "",
			lawModuleId: old.lawModuleId,
			map: "ctf_2fort",
			name: "Extra step",
			points: 5,
			setId: added._id,
			unlockAt: new Date(now.getTime() - DAY),
		});
		expect(await stepsOf()).toEqual([
			["Alpha", ["New name"]],
			["Extra", ["Extra step"]],
			["Last", ["Open step", "Later step"]],
		]);
	});
});
