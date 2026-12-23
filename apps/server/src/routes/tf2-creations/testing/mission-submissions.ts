// Shared by the "Submit for review" suites (../mission-submissions*.routes.
// test.ts, #1490): makers with enough gems, saved missions, the requests, and
// what staff do to a mission sent in. Test-only.
import { beforeEach, expect } from "bun:test";
import type {
	MissionSubmission,
	MissionSubmissionState,
	MissionSubmitBody,
} from "@hype/contracts/mission-submissions";
import {
	newBot,
	newMission,
	newWave,
	newWaveSpawn,
} from "@hype/contracts/mvm/mission";
import { exportPop } from "@hype/contracts/mvm/pop-export";
import type { MissionCreation } from "@hype/contracts/tf2-creations/mission";

import {
	call,
	clearCreations,
	db,
	makeUser,
	ok,
	registerCreationsSuite,
	type SessionUser,
} from "./kit";

const {
	ProfileModel,
	ServerMissionModel,
	WorkshopChangelogModel,
	WorkshopImageModel,
	WorkshopSubmissionModel,
} = db;

/** The URL segment of saved missions. */
export const kind = "missions";

/** One wave of robots that passes every check. */
export const GOOD = exportPop({
	...newMission(),
	waves: [{ ...newWave(), spawns: [{ ...newWaveSpawn(), spawner: newBot() }] }],
});

/** What a maker fills in. */
export const ENTRY: MissionSubmitBody = {
	allowCopy: true,
	description: "Robots come **at night**.",
	screenshots: [],
	tags: ["night"],
	thumbnail: "https://img.test/night.png",
	tier: "expert",
	title: "The night shift",
};

/** Database hooks: no mission, submission or pool file of an earlier test. */
export function registerSubmissionsSuite(): void {
	registerCreationsSuite();
	beforeEach(async () => {
		await clearCreations();
		await Promise.all([
			ServerMissionModel.deleteMany({}),
			WorkshopChangelogModel.deleteMany({}),
			WorkshopImageModel.deleteMany({}),
			WorkshopSubmissionModel.deleteMany({}),
		]);
	});
}

/** A signed-in player with just enough gems for the Workshop. */
export async function makeMaker(gems = 10): Promise<SessionUser> {
	const user = await makeUser();
	await ProfileModel.updateOne({ userId: user.id }, { $set: { gems } });
	return user;
}

/** Saves a mission of `owner`; answers its slug. */
export async function save(
	owner: SessionUser,
	{ name = "Night shift", pop = GOOD, visibility = "private" } = {}
): Promise<string> {
	const payload = {
		map: "mvm_decoy",
		needsRafmod: false,
		pop,
		schemaVersion: 1,
		waves: 1,
	};
	const res = await call("POST", "", owner, {
		body: { name, payload, visibility },
		kind,
	});
	return (await ok<MissionCreation["Detail"]>(res, 201)).slug;
}

const at = (slug: string) => `/${slug}/submission`;

export const submit = (
	user: SessionUser | null,
	slug: string,
	body: unknown = ENTRY
) => call("POST", at(slug), user, { body, kind });
export const read = (user: SessionUser, slug: string) =>
	call("GET", at(slug), user, { kind });
export const takeBack = (user: SessionUser, slug: string) =>
	call("DELETE", at(slug), user, { kind });

export const sent = async (user: SessionUser, slug: string, body?: unknown) =>
	await ok<MissionSubmission>(await submit(user, slug, body), 201);
export const state = async (user: SessionUser, slug: string) =>
	await ok<MissionSubmissionState>(await read(user, slug));

interface Refusal {
	error: { code: string; details?: { checks?: { message: string }[] } };
}
/** Asserts a refusal; answers the messages of the checks in it. */
export async function refusal(
	res: Response,
	status: number,
	code: string
): Promise<string[]> {
	const { error } = (await res.json()) as Refusal;
	expect([res.status, error.code]).toEqual([status, code]);
	return (error.details?.checks ?? []).map((check) => check.message);
}

/** What staff do in ../../servers/admin/mission-submissions.ts. */
export const staffDecide = (
	result: "accepted" | "changes" | "closed_mod",
	extra: Record<string, unknown> = {}
) =>
	WorkshopSubmissionModel.updateMany(
		{},
		{ $set: { "mission.decidedAt": new Date(), result, ...extra } }
	);
