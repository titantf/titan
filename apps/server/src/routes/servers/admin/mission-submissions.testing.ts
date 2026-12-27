// What the tests of missions sent in for review share: a mission that waits,
// the calls of an admin and the approval by staff vote.
import { expect } from "bun:test";
import {
	newBot,
	newMission,
	newWave,
	newWaveSpawn,
} from "@hype/contracts/mvm/mission";
import { exportPop } from "@hype/contracts/mvm/pop-export";

import { settleByVote } from "../../../testing/staff-vote";
import {
	buildApp,
	db,
	logMessages,
	PLAYER_ID,
	send,
} from "./maps-commands.testing";

const { GameServerModel, WorkshopSubmissionModel } = db;
const { ObjectId } = db.mongoose.Types;
export const admin = buildApp("admin");
export const BASE = "/admin/mission-submissions";
export const NAME = "mvm_decoy_night_shift";
export const POP = exportPop({
	...newMission(),
	waves: [{ ...newWave(), spawns: [{ ...newWaveSpawn(), spawner: newBot() }] }],
});

/** A mission of the player that waits for staff; answers its id. */
export async function waiting(
	mission: Record<string, unknown> = {},
	entry: Record<string, unknown> = {}
): Promise<string> {
	const doc = await WorkshopSubmissionModel.create({
		author: true,
		mission: {
			allowCopy: false,
			checks: [{ level: "warning", message: "Wave 1 is long" }],
			credits: 100,
			map: "mvm_decoy",
			missionId: new ObjectId(),
			missionName: NAME,
			name: "Night shift",
			needsRafmod: false,
			popfile: POP,
			slug: "AAAAAAAAAA",
			submittedAt: new Date(),
			tests: [],
			tier: "normal",
			version: 1,
			waveCount: 1,
			waveList: [{ credits: 100, robots: 16, tanks: 0 }],
			...mission,
		},
		missionTypes: ["Normal"],
		title: "The night shift",
		type: "Mission",
		userId: PLAYER_ID,
		...entry,
	});
	return String(doc._id);
}

export const addServer = async (address = "203.0.113.7:27015") =>
	String((await GameServerModel.create({ address, region: "SEA" }))._id);

export const post = (id: string, what: string, body: unknown, app = admin) =>
	send(
		app,
		what === "proposal" ? "PUT" : "POST",
		`${BASE}/${id}/${what}`,
		body
	);

export async function good<T>(res: Response): Promise<T> {
	const body = await res.json();
	expect({ body, status: res.status }).toMatchObject({ status: 200 });
	return body as T;
}
const everyServer = [{ scope: "global" }];
export const approval = { targets: everyServer, tier: "advanced", version: 1 };

/** An admin picks where it plays, then the staff vote accepts it. */
export const approve = async (id: string, body: typeof approval = approval) => {
	await good(await post(id, "proposal", body));
	await settleByVote(id);
};
export const logged = async (text: string) =>
	(await logMessages()).some((line) => line.includes(text));
