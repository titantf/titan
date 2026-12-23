// The pictures of the Machine Attacks packs (#1557): each episode's pack shows
// a real in-game picture of its own map, and its Hard pack a different one of
// the same map. Read from the map database, so a new picture of a map shows
// here too. The menu pictures of the map library are no source: a pack whose
// map has no picture left keeps its group's.

import { MapEntryModel, MapShotModel } from "@hype/db";
import { MVM_CHALLENGE_PACKS } from "@hype/game-contract";
import type { Types } from "mongoose";

import { mapKey } from "../maps/keys";
import { cached } from "../stats/cache";

/** Every Machine Attacks map starts with it. */
const MA_MAPS = /^mvm_ma_/i;
const ART_TTL_MS = 60_000;

export interface PackShot {
	id: string;
	mapName: string;
	url: string;
}

/** The first two different pictures of a map, its chosen cover first. */
function twoPictures(
	shots: readonly PackShot[],
	covers: ReadonlySet<string>
): string[] {
	const first = shots.find((s) => covers.has(s.id)) ?? shots[0];
	if (!first) {
		return [];
	}
	const others = shots.filter((s) => s.url !== first.url);
	// Two versions of a map can have the same view, so the same version first.
	const second =
		others.find((s) => mapKey(s.mapName) === mapKey(first.mapName)) ??
		others[0];
	return second ? [first.url, second.url] : [first.url];
}

/**
 * Picture URL by `ChallengeSet.seasonKey`. `shots` are the approved pictures,
 * newest first; `covers` the ids of the chosen map covers.
 */
export function pickPackArt(
	shots: readonly PackShot[],
	covers: ReadonlySet<string>
): Map<string, string> {
	const out = new Map<string, string>();
	for (const [id, mission] of Object.entries(MVM_CHALLENGE_PACKS.ma.missions)) {
		const own = shots.filter((s) =>
			mission.maps.some((map) => mapKey(s.mapName).startsWith(map))
		);
		const [normal, hard] = twoPictures(own, covers);
		if (normal) {
			out.set(`ma-${id}`, normal);
		}
		if (hard) {
			out.set(`ma-${id}-hard`, hard);
		}
	}
	return out;
}

async function loadPackArt(): Promise<Map<string, string>> {
	const [entries, shots] = await Promise.all([
		MapEntryModel.find(
			{ coverId: { $ne: null }, name: MA_MAPS },
			{ coverId: 1 }
		).lean<{ coverId: Types.ObjectId }[]>(),
		MapShotModel.find(
			// An overview is a drawing from above, not a view of the game.
			{
				kind: { $ne: "overview" },
				mapName: MA_MAPS,
				status: "approved",
				url: { $gt: "" },
			},
			{ mapName: 1, url: 1 }
		)
			.sort({ takenAt: -1 })
			.lean<{ _id: Types.ObjectId; mapName: string; url: string }[]>(),
	]);
	return pickPackArt(
		shots.map((s) => ({ id: String(s._id), mapName: s.mapName, url: s.url })),
		new Set(entries.map((e) => String(e.coverId)))
	);
}

// Under the map list's prefix, so clearing that list clears these too.
export const packArt = () =>
	cached("maps:list:pack-art", ART_TTL_MS, loadPackArt);
