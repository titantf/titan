// An approved version of a Mission Maker mission under another name (#2880): it
// takes the place of the one before it in every mission pool.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";

import { addVoters, settleByVote } from "../../../testing/staff-vote";
import { connect, db, disconnect, freshData } from "./maps-commands.testing";
import {
	addServer,
	approval,
	approve,
	good,
	logged,
	NAME,
	post,
	waiting,
} from "./mission-submissions.testing";

const { MissionPoolModel, WorkshopSubmissionModel } = db;

beforeAll(connect, 60_000);
beforeEach(async () => {
	await freshData();
	await addVoters();
});
afterAll(disconnect);

test("a new version with another name takes the place of the old one", async () => {
	const serverId = await addServer();
	const id = await waiting();
	await approve(id);
	// A server with a pool of its own plays it more often.
	await MissionPoolModel.create({
		entries: [{ map: "mvm_decoy", mission: NAME, on: true, weight: 3 }],
		name: "Own",
		serverIds: [serverId],
	});
	const day = "mvm_decoy_day_shift";
	await WorkshopSubmissionModel.updateOne(
		{ _id: id },
		{
			$set: {
				"mission.missionName": day,
				"mission.version": 2,
				result: "pending",
			},
		}
	);
	const pools = async () =>
		(await MissionPoolModel.find({}).sort({ forAll: -1 }).lean()).map(
			({ entries, revision }) => [
				revision,
				entries
					.filter(({ mission }) => [NAME, day].includes(mission))
					.map(({ mission, on, weight }) => [mission, on, weight]),
			]
		);
	const old = [
		[1, [[NAME, true, 1]]],
		[1, [[NAME, true, 3]]],
	];
	// Until staff approve it, the old one plays on.
	await good(await post(id, "proposal", { ...approval, version: 2 }));
	expect(await pools()).toEqual(old);
	await settleByVote(id);
	expect(await pools()).toEqual([
		[2, [[day, true, 1]]],
		[2, [[day, true, 3]]],
	]);
	expect(await logged(`${day} replaces ${NAME}`)).toBe(true);
});
