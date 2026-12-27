// Fixtures of the suites about chests and Pet Eggs that open by themselves
// (#2281). Import it only after the test file has set `DATABASE_URL`.
import { expect } from "bun:test";
import { PET_EGG_ITEM_TYPE } from "@hype/contracts/pets";
import {
	AutoOpeningModel,
	BulkJobModel,
	GamePlayerPushModel,
	GamePresenceModel,
	ItemHistoryModel,
	mongoose,
	ProfileModel,
} from "@hype/db";

import { runBulkJobs } from "../services/bulk-jobs/worker";
import { makeItem, ownedOf } from "./bulk-job-fixtures";
import { player } from "./contracts-hub-fixtures";

export type Player = Awaited<ReturnType<typeof player>>;
export type Setting = "autoHatchEggs" | "autoOpenChests";

/** Before anything a test gives. */
export const hourAgo = () => new Date(Date.now() - 3_600_000);

export const turn = (
	{ userId }: Player,
	setting: Setting,
	on: boolean,
	at = new Date()
) =>
	ProfileModel.updateOne(
		{ userId },
		{
			$set: {
				[`gameSettings.${setting}`]: on,
				[`gameSettingsUpdatedAt.${setting}`]: at,
			},
		}
	);

/** A player with these settings on for an hour. */
export async function playerWith(...settings: Setting[]) {
	const owner = await player();
	for (const setting of settings) {
		// biome-ignore lint/performance/noAwaitInLoops: two settings at most
		await turn(owner, setting, true, hourAgo());
	}
	return owner;
}

export const makeEgg = () => makeItem({ type: PET_EGG_ITEM_TYPE });

/** The player is on a server, so chat lines are queued. */
export const joins = ({ steamId, userId }: Player) =>
	GamePresenceModel.create({
		endedAt: null,
		installId: "install",
		lastSeenAt: new Date(),
		serverId: new mongoose.Types.ObjectId(),
		sessionId: "install:1",
		startedAt: new Date(),
		steamId,
		userId,
	});

export const chatLines = async () =>
	(
		await GamePlayerPushModel.find()
			.sort({ _id: 1 })
			.lean<{ notice: { data: { text: string } } }[]>()
	).map(({ notice }) => notice.data.text);

export const jobsOf = ({ userId }: Player) =>
	BulkJobModel.find({ userId }).sort({ _id: 1 }).lean();

export const waiting = () => AutoOpeningModel.countDocuments();

/** How often a chest was opened, by its history. */
export const openings = (ids: readonly unknown[]) =>
	ItemHistoryModel.countDocuments({
		event: "used",
		rowId: { $in: ids.map((id) => new mongoose.Types.ObjectId(String(id))) },
	});

/** Nothing opened and nothing waits. */
export async function expectClosed(owner: Player, itemId: unknown, count = 1) {
	await runBulkJobs();
	expect(await ownedOf(owner.userId, [String(itemId)])).toBe(count);
	expect(await jobsOf(owner)).toEqual([]);
	expect(await waiting()).toBe(0);
}
