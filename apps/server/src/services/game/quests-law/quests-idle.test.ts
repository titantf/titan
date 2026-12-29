// Quests on an idle server (#1728): play gives no XP there, but kills move
// quests like time played does.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_quests-idle?replicaSet=rs0 \
//      bun test src/services/game/quests-law/quests-idle.test.ts
import { beforeAll, beforeEach, expect, test } from "bun:test";

import {
	GameQuestDefModel,
	GameQuestStateModel,
	PlayerQuestModel,
	ProfileModel,
	QuestModel,
} from "@hype/db";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";

const PLAYER = "76561198000004321";

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["PlayerQuest", "Quest"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

async function quest(code: string, legacyId: number) {
	const { _id } = await QuestModel.create({
		description: `Quest ${legacyId}`,
		enabled: true,
		legacyId,
		points: 10,
		reward: 5,
	});
	await GameQuestDefModel.create({
		code,
		questId: _id,
		retired: false,
		type: "PvP",
	});
	return _id;
}

test("an idle server moves a quest of play, and one for time played (#1728)", async () => {
	const kills = await quest("kill", 9001);
	const minutes = await quest("play_time", 9002);
	const sim = await createSimServer(app, { tags: ["idle"] });
	sim.connect(PLAYER);
	await sim.flush();

	// A recent drop, so that no new quest drops during the test.
	const profile = await ProfileModel.findOne({ steamId: PLAYER }).lean();
	const userId = profile?.userId;
	await GameQuestStateModel.updateOne(
		{ userId },
		{ $set: { lastDropAt: new Date(), steamId: PLAYER } },
		{ upsert: true }
	);
	await PlayerQuestModel.deleteMany({ steamId: PLAYER });
	const hold = async (questId: typeof kills) => {
		const held = await PlayerQuestModel.create({
			progress: 0,
			questId,
			receivedAt: new Date(Date.now() - 60_000),
			status: 0,
			steamId: PLAYER,
			userId,
		});
		return String(held._id);
	};
	const kill = await hold(kills);
	const time = await hold(minutes);

	sim.counter(PLAYER, `quest:${kill}`, 4);
	sim.counter(PLAYER, `quest:${time}`, 1);
	sim.flushCounters(PLAYER);
	await sim.flush();

	const progress = async (id: string) =>
		(await PlayerQuestModel.findById(id).lean())?.progress;
	expect(await progress(kill)).toBe(4);
	expect(await progress(time)).toBe(1);
});
