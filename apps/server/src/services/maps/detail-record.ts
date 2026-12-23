// What staff and the capture rig keep for a map's page (GET /api/maps/:name):
// the record's description, Workshop id and overview placement, the
// approved pictures, and the FastDL download of a library map.
import type { MapDetail, MapShot } from "@hype/contracts/maps";
import { inCoverOrder } from "@hype/contracts/maps-cover";
import {
	MapEntryModel,
	SERVERS_CONFIG_KEY,
	ServersConfigModel,
} from "@hype/db";
import type { Types } from "mongoose";

import { mapDownloadUrl } from "../servers/format";
import { mapKey } from "./keys";
import { thumbnailShot } from "./list";
import {
	approvedShots,
	type KnownMap,
	type ShotRow,
	toShot,
} from "./list-sources";

export type RecordParts = Pick<
	MapDetail,
	"description" | "downloadUrl" | "overview" | "shots" | "workshopId"
>;

/** The parts of a map record the page reads. */
export interface EntryExtras {
	coverId?: Types.ObjectId | null;
	description?: string | null;
	overview?: {
		posX: number;
		posY: number;
		rotate?: boolean | null;
		scale: number;
		shotId: Types.ObjectId;
	} | null;
	workshopId?: string | null;
}

const textOrNull = (value: string | null | undefined) => value?.trim() || null;

/**
 * The record parts from the record, the approved pictures (newest first),
 * the library row and the FastDL base. The overview needs its picture to be
 * approved; the library thumbnail stands in only while no picture is. The
 * pictures come in cover order, so the page opens on the one its card shows.
 */
export function recordParts(input: {
	entry: EntryExtras | null;
	fastDlBaseUrl: string;
	library: boolean;
	map: KnownMap;
	shots: readonly ShotRow[];
}): RecordParts {
	const { entry, map, shots } = input;
	const placed = entry?.overview;
	const overviewRow = placed
		? shots.find((s) => s._id.equals(placed.shotId))
		: undefined;
	const thumbnail = thumbnailShot(map);
	const pictures: MapShot[] = inCoverOrder(
		shots.map(toShot),
		entry?.coverId ? String(entry.coverId) : null
	);
	return {
		description: textOrNull(entry?.description),
		downloadUrl: input.library
			? mapDownloadUrl(input.fastDlBaseUrl, map.name)
			: null,
		overview:
			placed && overviewRow
				? {
						posX: placed.posX,
						posY: placed.posY,
						rotate: Boolean(placed.rotate),
						scale: placed.scale,
						shot: toShot(overviewRow),
					}
				: null,
		shots: pictures.length === 0 && thumbnail ? [thumbnail] : pictures,
		workshopId: textOrNull(entry?.workshopId),
	};
}

/** Loads the record parts of `map`; `library` when staff added it there. */
export async function loadRecordParts(
	map: KnownMap,
	library: boolean
): Promise<RecordParts> {
	const key = mapKey(map.name);
	const [entry, shots, config] = await Promise.all([
		MapEntryModel.findOne(
			{ name: key },
			{ coverId: 1, description: 1, overview: 1, workshopId: 1 }
		).lean<EntryExtras>(),
		approvedShots([key]),
		ServersConfigModel.findOne(
			{ key: SERVERS_CONFIG_KEY },
			{ fastDlBaseUrl: 1 }
		).lean<{ fastDlBaseUrl?: string | null }>(),
	]);
	return recordParts({
		entry,
		fastDlBaseUrl: config?.fastDlBaseUrl ?? "",
		library,
		map,
		shots: shots.get(key) ?? [],
	});
}
