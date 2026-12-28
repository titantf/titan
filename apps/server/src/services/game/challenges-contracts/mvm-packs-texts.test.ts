// The website's texts of the Machine Attacks steps (#1741): a step that still
// has its old text gets the catalogue's new one, a text of staff stays. The
// same for the maps a step counts on (#2444).
import { beforeEach, describe, expect, test } from "bun:test";

import { ChallengeModel } from "@hype/db";

import { ensureMvmPacks } from "../../challenges/mvm-packs";
import { MVM_SETS, ofOneMission } from "../../challenges/mvm-packs-data";
import {
	OLD_SET_MAPS,
	OLD_STEP_TEXTS,
} from "../../challenges/mvm-packs-old-texts";
import { seedStore, setupSuite } from "./challenges-contracts.fixtures";

setupSuite();
beforeEach(async () => {
	await seedStore();
});

const everything = () => true;

const stepOf = async (stepKey: string) => {
	const step = await ChallengeModel.findOne({ stepKey }).lean();
	if (!step) {
		throw new Error(`no step ${stepKey}`);
	}
	return step;
};

describe("the maps of the packs (#2444)", () => {
	const swat = "wave30/milestones/kill_swat";
	const wizard = "wave30/milestones/kill_wizard";
	const filterOf = (patterns: readonly string[]) => ({
		maps: {
			any: patterns.map((pattern) => ({
				caseSensitive: false,
				match: "contains" as const,
				pattern,
			})),
		},
		v: 1 as const,
	});
	const write = (stepKey: string, patterns: readonly string[]) =>
		ChallengeModel.updateOne(
			{ stepKey },
			{ $set: { filter: filterOf(patterns) } }
		);

	test("a step with its old maps gets the new ones, maps of staff stay", async () => {
		await ensureMvmPacks(new Date(), everything);
		const now = (await stepOf(swat)).filter;
		await write(swat, OLD_SET_MAPS.get("wave30-milestones") ?? []);
		await write(wizard, ["mvm_on_titan"]);

		const out = await ensureMvmPacks(new Date(), everything);
		expect(out.renewedMaps).toBe(1);
		expect((await stepOf(swat)).filter).toEqual(now);
		expect((await stepOf(wizard)).filter).toEqual(filterOf(["mvm_on_titan"]));
		expect((await ensureMvmPacks(new Date(), everything)).renewedMaps).toBe(0);
	});

	test("every replaced list belongs to a set and differs from its maps now", () => {
		const now = new Map(MVM_SETS.map((s) => [s.key, s.mission.maps]));
		for (const [key, maps] of OLD_SET_MAPS) {
			expect(now.get(key)).toBeDefined();
			expect(now.get(key)).not.toEqual(maps);
		}
	});
});

describe("the mission next to a goal in the game's lists (#3760)", () => {
	test("every goal has one, but the milestones", () => {
		expect(ofOneMission("wave30/on_titan/giant_hunter")).toBe(true);
		expect(ofOneMission("ma/ep12b3/finish")).toBe(true);
		expect(ofOneMission("wave30/milestones/wave_10")).toBe(false);
		expect(ofOneMission("mode/dodgeball/deflect")).toBe(false);
		expect(ofOneMission(null)).toBe(false);
	});

	test("a short form fits the row whole, and no two missions share one", () => {
		// titan-challenges/row-pure.sp: 32 letters, "★ ", 11 of the goal, " () 0/1".
		const short = MVM_SETS.map((set) => set.name.split(": ")[0] ?? "");
		expect(short.filter((name) => name.length > 12)).toEqual([]);
		expect(new Set(short).size).toBe(short.length);
	});
});

describe("the texts of the packs", () => {
	test("a step with its old text gets the new one, a text of staff stays (#1741)", async () => {
		await ensureMvmPacks(new Date(), everything);
		const [old, staff] = ["ma/ep1/bare_knuckle_boss", "ma/ep1/blade_bearers"];
		const { description } = await stepOf(old);
		const write = (stepKey: string, text?: string) =>
			ChallengeModel.updateOne({ stepKey }, { $set: { description: text } });
		await write(old, OLD_STEP_TEXTS.get(old));
		await write(staff, "Words of staff.");

		const out = await ensureMvmPacks(new Date(), everything);
		expect(out.renewedTexts).toBe(1);
		expect((await stepOf(old)).description).toBe(description);
		expect((await stepOf(staff)).description).toBe("Words of staff.");
		expect((await ensureMvmPacks(new Date(), everything)).renewedTexts).toBe(0);
	});

	test("every replaced text belongs to a step and differs from its text now", () => {
		const now = new Map(
			MVM_SETS.flatMap((s) => s.steps).map((s) => [s.key, s.description])
		);
		for (const [key, text] of OLD_STEP_TEXTS) {
			expect(now.get(key)).toBeString();
			expect(now.get(key)).not.toBe(text);
		}
	});

	test("steps that share a rewritten text are all replaced", () => {
		const steps = MVM_SETS.flatMap((s) => s.steps);
		const rewritten = new Set(
			steps.filter((s) => OLD_STEP_TEXTS.has(s.key)).map((s) => s.description)
		);
		const missed = steps.filter(
			(s) => rewritten.has(s.description) && !OLD_STEP_TEXTS.has(s.key)
		);
		expect(missed.map((s) => s.key)).toEqual([]);
	});
});
