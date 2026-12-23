// The side panel is on Auto for everyone (#1419): the players an earlier step
// put on Manual go back to Auto, once, and a choice made by hand is kept.
import { describe, expect, test } from "bun:test";
import { mongoose, ProfileModel } from "@hype/db";

import {
	makePlayer,
	type Player,
	setupHistoryDb,
} from "../../inventory/history-test-helpers";
import { settingsBody } from "../core/settings";
import {
	MANUAL_MIGRATION_ID,
	resetSidePanelsOnce,
} from "./side-panel-backfill";

setupHistoryDb();

const STEP = new Date("2026-12-22T14:52:15.862Z");
const LATER = new Date("2026-12-22T18:00:00Z");
const NOW = new Date("2026-12-23T00:00:00Z");

const store = (player: Player, sidePanel: number, at: Date) =>
	ProfileModel.updateOne(
		{ userId: player.userId },
		{
			$set: {
				"gameSettings.sidePanel": sidePanel,
				"gameSettingsUpdatedAt.sidePanel": at,
			},
		}
	);

/** 1 = Auto, 0 = Manual, as the game reads it. */
async function panelOf(player: Player): Promise<number> {
	const profile = await ProfileModel.findOne({ userId: player.userId }).lean();
	return settingsBody(profile).sidePanel;
}

const earlierStep = () =>
	mongoose.connection
		.collection<{ _id: string; at: Date; changed: number }>("data_migrations")
		.insertOne({ _id: MANUAL_MIGRATION_ID, at: STEP, changed: 1 });

describe("side panel: Auto for everyone who did not pick", () => {
	test("only the players the earlier step moved go back to Auto", async () => {
		const [fresh, moved, manual, auto] = await Promise.all([
			makePlayer("fresh"),
			makePlayer("moved"),
			makePlayer("manual"),
			makePlayer("auto"),
		]);
		await Promise.all([
			earlierStep(),
			store(moved, 0, STEP),
			store(manual, 0, LATER),
			store(auto, 1, LATER),
		]);
		expect(await panelOf(moved)).toBe(0);

		expect(await resetSidePanelsOnce(NOW)).toEqual({ changed: 1 });
		const all = [fresh, moved, manual, auto];
		expect(await Promise.all(all.map(panelOf))).toEqual([1, 1, 0, 1]);

		// Once: Manual picked later stays.
		await store(moved, 0, STEP);
		expect(await resetSidePanelsOnce(NOW)).toBeNull();
		expect(await panelOf(moved)).toBe(0);
	});

	test("a database without the earlier step changes nobody", async () => {
		const player = await makePlayer("chose");
		await store(player, 0, LATER);
		expect(await resetSidePanelsOnce(NOW)).toEqual({ changed: 0 });
		expect(await panelOf(player)).toBe(0);
	});
});
