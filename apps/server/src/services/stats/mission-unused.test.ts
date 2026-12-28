// bun test apps/server/src/services/stats/mission-unused.test.ts
// A stored mission that no server plays (titantf/titan#1490), such as one that
// staff took out after a test, is on no list and has no board. Else a map's
// Legendary Chest asks for stars on a mission nobody can play.
import { expect, test } from "bun:test";
import {
	MissionPoolModel,
	NovusMissionCompletionModel,
	ServerMissionModel,
} from "@hype/db";

import { clearCache } from "./cache";
import { missionTimesList } from "./mission-records";
import { missionTimesBoard } from "./mission-times";
import { ago, ObjectId, setupStatsDatabase } from "./stats.fixtures";

setupStatsDatabase();

const MAP = "mvm_coaltown";
const MISSION = "mvm_coaltown_review_test";

async function listed() {
	clearCache();
	const { items } = await missionTimesList(MAP);
	return items.find(({ id }) => id === MISSION);
}

test("a stored mission is listed while a pool in use has it on", async () => {
	await ServerMissionModel.create({
		bytes: 5,
		label: "Review Test",
		map: MAP,
		name: MISSION,
		popfile: "pop\n\n",
		sha256: "a".repeat(64),
		source: "maker",
		tier: "normal",
		waves: 1,
	});
	const { _id } = await MissionPoolModel.create({
		entries: [{ map: MAP, mission: MISSION, on: true }],
		name: "Own",
	});
	// The pool plays nowhere, so nobody can play the mission.
	expect(await listed()).toBeUndefined();
	await expect(
		missionTimesBoard({ mission: MISSION }, () => Promise.resolve())
	).rejects.toMatchObject({ status: 404 });

	await MissionPoolModel.updateOne({ _id }, { serverIds: [new ObjectId()] });
	const played = await listed();
	expect(played).toMatchObject({ name: "Review Test", runs: 0 });
	expect(played).not.toHaveProperty("unused");

	await MissionPoolModel.updateOne({ _id }, { entries: [] });
	expect(await listed()).toBeUndefined();

	// Its records stay, under its own name.
	await NovusMissionCompletionModel.collection.insertOne({
		completedAt: ago(86_400_000),
		map: MAP,
		popfile: MISSION,
		sessionId: new ObjectId(),
		steamId: "76561198600000001",
		teamSize: 1,
		time: 300,
		unranked: "",
		x1000: false,
	});
	expect(await listed()).toMatchObject({
		name: "Review Test",
		runs: 1,
		unused: true,
	});
});
