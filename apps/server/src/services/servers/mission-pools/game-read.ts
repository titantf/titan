// What a game server reads and says about its Mann vs. Machine missions
// (titantf/titan#1488; the API: packages/game-contract/src/domains/
// mvm-missions.ts): the missions it may play, the files titan keeps, and its
// report once per map. The rules: ./resolve.
import { createHash } from "node:crypto";
import type { ServerMission } from "@hype/contracts/staff-mission-pools";
import {
	type mongoose,
	ServerMissionLoadModel,
	ServerMissionModel,
} from "@hype/db";
import {
	MISSION_FILE_PART_CHARS,
	type MvmMission,
	type MvmMissionFileResponse,
	type MvmMissionsReportBody,
	type MvmMissionsResponse,
} from "@hype/game-contract";

import { notFound } from "../../../lib/errors";
import { templateOfServer } from "../templates/lookup";
import { allMissionPools, allMissions, layersOf, makerNames } from "./lookup";
import { type MissionLayer, playedMissions } from "./resolve";

/** Characters of the hash that tells two lists apart. */
const HASH_CHARS = 16;

/**
 * The list a server gets, with its hash. The shown name and the maker go along
 * only for missions titan keeps the file of: a server knows its own ones.
 */
export function gameMissions(
	known: readonly ServerMission[],
	layers: readonly MissionLayer[],
	makers: ReadonlyMap<string, string>
): { hash: string; missions: MvmMission[] } {
	const missions = playedMissions(known, layers).map(
		({ label, makerId, name, sha256, weight }): MvmMission => ({
			label: sha256 === null ? null : label,
			maker: sha256 === null ? null : (makers.get(makerId ?? "") ?? null),
			name,
			sha256,
			weight,
		})
	);
	const hash = createHash("sha256")
		.update(JSON.stringify(missions))
		.digest("hex")
		.slice(0, HASH_CHARS);
	return { hash, missions };
}

/** Every mission this server may play; null when it `have`s that list. */
export async function missionsForServer(
	serverId: string,
	have?: string
): Promise<MvmMissionsResponse> {
	const [template, pools, known] = await Promise.all([
		templateOfServer(serverId),
		allMissionPools(),
		allMissions(),
	]);
	const { hash, missions } = gameMissions(
		known,
		layersOf(pools, serverId, template ? String(template._id) : null),
		await makerNames(known)
	);
	return { hash, missions: have === hash ? null : missions };
}

/** One part of a mission file titan keeps; parts count from 1. */
export async function missionFilePart(
	name: string,
	part: number
): Promise<MvmMissionFileResponse> {
	const doc = await ServerMissionModel.findOne({ name })
		.collation({ locale: "en", strength: 2 })
		.select("+popfile bytes name sha256")
		.lean<{
			bytes: number;
			name: string;
			popfile: string;
			sha256: string;
		}>();
	if (!doc) {
		throw notFound("titan.tf has no file of this mission");
	}
	const parts = Math.ceil(doc.popfile.length / MISSION_FILE_PART_CHARS);
	if (part > parts) {
		throw notFound(`This mission file has ${parts} part(s)`);
	}
	const start = (part - 1) * MISSION_FILE_PART_CHARS;
	return {
		bytes: doc.bytes,
		name: doc.name,
		part,
		parts,
		sha256: doc.sha256,
		text: doc.popfile.slice(start, start + MISSION_FILE_PART_CHARS),
	};
}

/** Keeps the last report of a server, and which maps have no nav file there. */
export async function recordMissionLoad(
	serverId: mongoose.Types.ObjectId,
	{ map, missing, nav, ...load }: MvmMissionsReportBody
): Promise<void> {
	await ServerMissionLoadModel.updateOne(
		{ serverId },
		{
			$set: {
				...load,
				at: new Date(),
				map,
				missing: missing.filter((name) => name !== ""),
			},
			...(nav
				? { $pull: { noNav: map.toLowerCase() } }
				: { $addToSet: { noNav: map.toLowerCase() } }),
		},
		{ upsert: true }
	);
}
