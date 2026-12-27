// bun test apps/server/src/services/stats/old-run-ids.test.ts
// The 2018 runs with a cut SteamID (#2878) go to the one player they fit;
// a cut id that fits nobody, or two players, stays as it is.
import { expect, test } from "bun:test";
import {
	LegacyVeteranModel,
	NovusMissionCompletionModel,
	NovusPlayerModel,
	NovusWaveModel,
} from "@hype/db";

import { repairOldRunIds } from "./old-run-ids";
import { ago, makeProfile, setupStatsDatabase } from "./stats.fixtures";

setupStatsDatabase();

const CERTAIN = "7656119800000100";
const TWO = "7656119800000200";
const NOBODY = "7656119800000300";
const RANKED = "7656119800000400";
/** A new row, which is right already. */
const WHOLE = "76561198000009999";

const at = ago(3_600_000);

async function saveOldRows(steamIds: string[]) {
	await Promise.all([
		NovusPlayerModel.collection.insertMany(
			steamIds.map((steamId) => ({ name: "Old", points: 5, steamId }))
		),
		NovusMissionCompletionModel.collection.insertMany(
			steamIds.map((steamId) => ({ completedAt: at, steamId, time: 300 }))
		),
		NovusWaveModel.collection.insertMany(
			steamIds.flatMap((steamId) =>
				[1, 2].map((wave) => ({ playedAt: at, steamId, wave }))
			)
		),
	]);
}

const runIds = async () =>
	(await NovusMissionCompletionModel.distinct("steamId")).sort();

test("a cut id becomes the full one only when exactly one player fits", async () => {
	await saveOldRows([CERTAIN, TWO, NOBODY, RANKED, WHOLE]);
	await Promise.all([
		makeProfile({ steamId: `${CERTAIN}7` }),
		// The same player on the old site's list: still one player.
		LegacyVeteranModel.create({ legacyId: 1, steamId: `${CERTAIN}7` }),
		makeProfile({ steamId: `${TWO}1` }),
		LegacyVeteranModel.create({ legacyId: 2, steamId: `${TWO}2` }),
		// This one has a row of points under the full id as well.
		NovusPlayerModel.create({ points: 9, steamId: `${RANKED}3` }),
	]);
	const before = await runIds();

	const all = {
		ids: { many: 1, none: 1, one: 2 },
		rows: { players: 1, runs: 2, waves: 4 },
	};
	expect(await repairOldRunIds(false)).toEqual(all);
	expect(await runIds()).toEqual(before);
	expect(await repairOldRunIds(true)).toEqual(all);

	expect(await runIds()).toEqual(
		[`${CERTAIN}7`, `${RANKED}3`, TWO, NOBODY, WHOLE].sort()
	);
	expect(await NovusWaveModel.countDocuments({ steamId: `${CERTAIN}7` })).toBe(
		2
	);
	const points = await NovusPlayerModel.find({ steamId: `${RANKED}3` }).lean();
	expect(points.map((row) => row.points)).toEqual([9]);

	const again = await repairOldRunIds(true);
	expect(again.rows).toEqual({ players: 0, runs: 0, waves: 0 });
});
