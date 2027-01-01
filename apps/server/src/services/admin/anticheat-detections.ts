// What staff see of the anti-cheat's detections on a player's page (#2911).
// Written by ../game/server-admin/anticheat-detections.ts. Players never see
// them, not even their own.
import type { AnticheatDetectionsList } from "@hype/contracts/anticheat-detections";
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { AnticheatDetectionModel } from "@hype/db";

import {
	type AnticheatDetectionLean,
	detectionKinds,
} from "../game/server-admin/anticheat-detections";

/** Rows on a player's page, newest first. */
const PLAYER_LIMIT = 50;

async function listDetections(
	filter: Record<string, unknown>
): Promise<AnticheatDetectionsList> {
	const rows = await AnticheatDetectionModel.find(filter)
		.sort({ lastAt: -1, _id: -1 })
		.limit(PLAYER_LIMIT)
		.lean<AnticheatDetectionLean[]>();
	return {
		items: rows.map((row) => ({
			firstAt: row.firstAt.toISOString(),
			id: String(row._id),
			kinds: detectionKinds(row),
			lastAt: row.lastAt.toISOString(),
			name: plainPlayerName(row.name),
			server: row.serverName,
		})),
	};
}

/** GET /api/admin/users/:id/anticheat-detections */
export const listPlayerDetections = (target: {
	_id: unknown;
	steamId?: string;
}) =>
	listDetections({
		// By Steam account too: they may have signed up after it.
		$or: [
			{ userId: String(target._id) },
			...(target.steamId ? [{ steamId: target.steamId }] : []),
		],
	});

/** GET /api/admin/anticheat-detections/:steamId (#6454) */
export const listSteamDetections = (steamId: string) =>
	listDetections({ steamId });
