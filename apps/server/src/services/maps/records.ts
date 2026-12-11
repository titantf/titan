// Records of a map: the best value per kind. Written inside the round end's
// transaction (read, compare, write: a concurrent round end conflicts and
// is retried, so a record is never lost to a race).
import { MapRecordModel } from "@hype/db";
import type { ClientSession } from "mongoose";

import { mapKey, opts } from "./keys";

export type RecordKind = "fastest-round" | "longest-round" | "most-kills-life";

/** Lower is better for times to beat; higher for everything else. */
const LOWER_IS_BETTER: Record<RecordKind, boolean> = {
	"fastest-round": true,
	"longest-round": false,
	"most-kills-life": false,
};

/** Store the value when it beats the map's record of that kind (true if it did). */
export async function improveRecord(
	input: {
		at: Date;
		kind: RecordKind;
		map: string;
		steamId?: string | null;
		value: number;
	},
	session: ClientSession | null
): Promise<boolean> {
	const mapName = mapKey(input.map);
	const current = await MapRecordModel.findOne(
		{ kind: input.kind, mapName },
		{ value: 1 },
		opts(session)
	).lean<{ value: number }>();
	if (current) {
		const better = LOWER_IS_BETTER[input.kind]
			? input.value < current.value
			: input.value > current.value;
		if (!better) {
			return false;
		}
	}
	await MapRecordModel.updateOne(
		{ kind: input.kind, mapName },
		{
			$set: {
				at: input.at,
				steamId: input.steamId ?? null,
				value: input.value,
			},
		},
		{ ...opts(session), upsert: true }
	);
	return true;
}

export interface MapRecordRow {
	at: Date;
	kind: string;
	steamId: string | null;
	value: number;
}

/** Every record of the map, in a fixed order of kinds. */
export async function readRecords(map: string): Promise<MapRecordRow[]> {
	const rows = await MapRecordModel.find({ mapName: mapKey(map) })
		.select("at kind steamId value")
		.lean<MapRecordRow[]>();
	const order = Object.keys(LOWER_IS_BETTER);
	return rows.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}
