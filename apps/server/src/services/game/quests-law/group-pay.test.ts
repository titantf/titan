// A member of a full group contract whose payout fails (#6138): the others are
// paid, the job says so, and its next run pays the one that is left.
import { beforeAll, beforeEach, expect, test } from "bun:test";
import {
	GameGroupQuestDeltaModel,
	GameGroupQuestPartModel,
	GameGroupQuestPayoutModel,
	QuestModel,
} from "@hype/db";

import type { App } from "../../../app";
import { failOnCall } from "../../market/testing/failpoint";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { serverRun } from "./group-defs";
import { sweepGroupQuests } from "./group-fold";
import { joined, noDrop, profileOf, quest } from "./quests-law.fixtures";

const MEMBERS = ["76561198000004321", "76561198000000001"];
/** What a normal contract pays without a battle pass. */
const GEMS = 100;

let app: App;

beforeAll(async () => {
	app = await setupGameTests([
		"BattlepassProgress",
		"BattlepassReward",
		"Campaign",
		"GameGroupQuestDelta",
		"GameGroupQuestPart",
		"GameGroupQuestPayout",
		"GameGroupQuestRun",
		"LawModule",
		"Notification",
		"Party",
		"PlayerQuest",
		"Quest",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

const gems = () =>
	Promise.all(
		MEMBERS.map(async (steamId) => (await profileOf(steamId))?.gems ?? 0)
	);

/** A full server contract with points of both members, not added up yet. */
async function fullContract(): Promise<void> {
	const questId = await quest({ points: 10 });
	await QuestModel.updateOne({ _id: questId }, { $set: { scope: "server" } });
	const sim = await createSimServer(app);
	await joined(sim, ...MEMBERS);
	await Promise.all(MEMBERS.map(noDrop));
	const { endsAt, key } = serverRun(questId, sim.serverId, new Date());
	await GameGroupQuestDeltaModel.create({ delta: 10, endsAt, runKey: key });
	for (const steamId of MEMBERS) {
		// biome-ignore lint/performance/noAwaitInLoops: two members
		const member = await profileOf(steamId);
		await GameGroupQuestPartModel.create({
			endsAt,
			outcome: null,
			points: 5,
			questId,
			runKey: key,
			settledAt: null,
			steamId,
			userId: member?.userId,
		});
	}
}

test("a payout that fails is counted, and paid once by the next run", async () => {
	await fullContract();
	const before = await gems();
	const gained = async () =>
		(await gems()).map((now, i) => now - (before[i] ?? 0));
	const armed = failOnCall(GameGroupQuestPayoutModel, "updateOne");
	try {
		expect(await sweepGroupQuests()).toEqual({
			failed: 1,
			folded: 1,
			unsettled: 0,
		});
	} finally {
		armed.restore();
	}
	expect((await gained()).sort((a, b) => a - b)).toEqual([0, GEMS]);

	expect(await sweepGroupQuests()).toEqual({
		failed: 0,
		folded: 0,
		unsettled: 1,
	});
	await sweepGroupQuests();
	expect(await gained()).toEqual([GEMS, GEMS]);
	expect(await GameGroupQuestPayoutModel.countDocuments()).toBe(2);
});
