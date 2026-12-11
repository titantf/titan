// Novus / classic MvM datasets (written by the game plugins in production —
// models only), then the statistics jobs (snapshots, server stats).

import {
	MvmAuthorModel,
	MvmMapModel,
	MvmMissionCompletionModel,
	MvmMissionModel,
	MvmPlayerModel,
	MvmTourModel,
	MvmWaveModel,
	NovusAuthorModel,
	NovusMapModel,
	NovusMissionCompletionModel,
	NovusMissionModel,
	NovusPlayerModel,
	NovusSessionModel,
	NovusTourModel,
	NovusWaveModel,
} from "@hype/db";
import type { Model, Types } from "mongoose";
import type { Seeder } from "../context";
import { daysAgo, rng } from "../context";

const TOURS: [string, string][] = [
	["No Mods", "1"],
	["Headshots Only", "2"],
	["x10 Weapons", "3"],
];

const MAPS: [string, [string, string, number, number][]][] = [
	// map, [title, popfile, difficulty, waves]
	[
		"mvm_coaltown",
		[
			["Cave-in", "advanced", 3, 7],
			["Quarry", "expert", 4, 8],
		],
	],
	[
		"mvm_mannworks",
		[
			["Metro Malice", "intermediate", 2, 6],
			["Mannslaughter", "expert", 4, 8],
		],
	],
	["mvm_bigrock", [["Broken Parts", "advanced", 3, 7]]],
	[
		"mvm_decoy",
		[
			["Desperation", "nightmare", 5, 9],
			["Disintegration", "expert", 4, 7],
		],
	],
];

/** The few fields read back from upserted catalogue rows. */
interface Row {
	_id: Types.ObjectId;
	waves?: number | null;
}

const rowOf = (doc: unknown): Row => {
	if (!doc) {
		throw new Error("upsert returned no document");
	}
	return doc as Row;
};

/** The two MvM datasets share one schema family (stats pages switch `?dataset=`). */
type LooseModel = Model<Record<string, unknown>>;
interface Dataset {
	author: LooseModel;
	completion: LooseModel;
	map: LooseModel;
	mission: LooseModel;
	name: "classic" | "novus";
	player: LooseModel;
	tour: LooseModel;
	wave: LooseModel;
}
const loose = (m: unknown) => m as LooseModel;
const DATASETS: Dataset[] = [
	{
		author: loose(MvmAuthorModel),
		completion: loose(MvmMissionCompletionModel),
		map: loose(MvmMapModel),
		mission: loose(MvmMissionModel),
		name: "classic",
		player: loose(MvmPlayerModel),
		tour: loose(MvmTourModel),
		wave: loose(MvmWaveModel),
	},
	{
		author: loose(NovusAuthorModel),
		completion: loose(NovusMissionCompletionModel),
		map: loose(NovusMapModel),
		mission: loose(NovusMissionModel),
		name: "novus",
		player: loose(NovusPlayerModel),
		tour: loose(NovusTourModel),
		wave: loose(NovusWaveModel),
	},
];

export async function seedStats(s: Seeder): Promise<void> {
	for (const dataset of DATASETS) {
		await seedDataset(s, dataset);
	}
	// Snapshots / caches the stats pages read.
	for (const job of [
		"stats-snapshot",
		"save-server-stat",
		"social-activity-bridge",
		"calculate-trending",
		"temperature-of-love",
	]) {
		await s.runJob(job);
	}
	await s.attempt(s.user("root"), "POST", "/stats/statistics/refresh");
}

async function seedDataset(s: Seeder, m: Dataset): Promise<void> {
	const r = rng(`stats:${m.name}`);
	const players = s.all.filter((u) => u.key !== "u35");

	const tours: Row[] = [];
	for (const [i, [name, type]] of TOURS.entries()) {
		tours.push(
			rowOf(
				await m.tour.findOneAndUpdate(
					{ name },
					// legacy tour ids 1-3 (No Mods / Headshots / x10), as imported
					{ $set: { legacyId: i + 1, type } },
					{ returnDocument: "after", upsert: true }
				)
			)
		);
	}
	const novusPlayers = new Map<string, unknown>();
	for (const [i, u] of players.entries()) {
		const doc = await m.player.findOneAndUpdate(
			{ steamId: u.steamId },
			{ $set: { name: u.name, points: 50 + ((i * 977) % 9000) } },
			{ returnDocument: "after", upsert: true }
		);
		novusPlayers.set(u.key, doc?._id);
	}
	const authors: Row[] = [];
	for (const key of ["u01", "u07", "u13"]) {
		authors.push(
			rowOf(
				await m.author.findOneAndUpdate(
					{ name: s.user(key).name },
					{ $set: { playerId: novusPlayers.get(key) } },
					{ returnDocument: "after", upsert: true }
				)
			)
		);
	}
	const missions: Row[] = [];
	for (const [mi, [mapName, list]] of MAPS.entries()) {
		const map = await m.map.findOneAndUpdate(
			{ name: mapName },
			{ $set: { authorId: authors[mi % authors.length]?._id } },
			{ returnDocument: "after", upsert: true }
		);
		for (const [title, popfile, difficulty, waves] of list) {
			missions.push(
				rowOf(
					await m.mission.findOneAndUpdate(
						{ mapId: map?._id, popfile },
						{
							$set: {
								authorId: authors[(mi + 1) % authors.length]?._id,
								difficulty,
								name: `${mapName}_${popfile}`,
								title,
								waves,
							},
						},
						{ returnDocument: "after", upsert: true }
					)
				)
			);
		}
	}

	// Sessions (games): 6-player lobbies, a wave row per player per wave.
	if ((await m.wave.estimatedDocumentCount()) === 0) {
		for (let g = 0; g < 14; g += 1) {
			const mission = missions[g % missions.length];
			const tour = tours[g % tours.length];
			if (!(mission && tour)) {
				continue;
			}
			const playedAt = daysAgo(g * 1.7 + 0.2);
			const code = `NV${(4821 + g * 37).toString(36).toUpperCase()}`;
			// Novus games have a session row (public code); classic rows carry
			// the plugin's session number instead.
			const session =
				m.name === "novus"
					? {
							sessionId: (
								await NovusSessionModel.create({
									code,
									playedAt,
									tourId: tour._id,
								})
							)._id,
						}
					: { sessionNumber: 9000 + g };
			const lobby = r.sample(players, 6);
			const waves = mission.waves ?? 6;
			const success = g % 4 !== 3;
			const lastWave = success ? waves : r.int(2, waves);
			const rows: Record<string, unknown>[] = [];
			for (let w = 1; w <= lastWave; w += 1) {
				for (const [n, u] of lobby.entries()) {
					rows.push({
						assists: r.int(0, 30),
						canteens: r.int(0, 3),
						cash: r.int(400, 1800),
						class: 1 + ((n + g) % 9),
						damage: r.int(2000, 40_000),
						deaths: r.int(0, 4),
						giantDamage: r.int(0, 15_000),
						giantKills: r.int(0, 3),
						kills: r.int(5, 80),
						missionId: mission._id,
						playedAt: new Date(playedAt.getTime() + w * 300_000),
						score: r.int(20, 200),
						...session,
						steamId: u.steamId,
						success: success || w < lastWave,
						tankDamage: r.int(0, 30_000),
						time: r.int(150, 420),
						tourId: tour._id,
						wave: w,
					});
				}
			}
			await m.wave.insertMany(rows);
			if (success) {
				await m.completion.insertMany(
					lobby.map((u, n) => ({
						...session,
						...(m.name === "classic"
							? {
									class: 1 + ((n + g) % 9),
									missionId: mission._id,
									tourId: tour._id,
								}
							: {}),
						completedAt: new Date(playedAt.getTime() + lastWave * 300_000),
						steamId: u.steamId,
						time: lastWave * r.int(200, 330),
					}))
				);
			}
		}
	}
}
