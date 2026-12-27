// What the mission pool routines share (titantf/titan#1488): errors, and the
// stored version of every save. The reads: ./lookup.
import { MISSION_POOL_VERSIONS_KEPT } from "@hype/contracts/staff-mission-pools";
import { MissionPoolVersionModel, type mongoose } from "@hype/db";

import { notFound } from "../../../lib/errors";
import { type MissionPoolDoc, missionContentOf } from "./lookup";

export const MISSION_POOL_NAME_TAKEN = {
	code: "MISSION_POOL_NAME_TAKEN",
	description: "Another mission pool has this name (case is ignored)",
	status: 409,
};
export const MISSION_POOL_CHANGED = {
	code: "MISSION_POOL_CHANGED",
	description: "Somebody saved this pool after `revision` was read",
	status: 409,
};
/** The same code: the page loads the pool again for both. */
export const MISSION_POOL_PLACES_CHANGED = {
	code: MISSION_POOL_CHANGED.code,
	description: "The pool no longer plays at the places in `was`",
	status: 409,
};
export const MISSION_POOL_IN_USE = {
	code: "MISSION_POOL_IN_USE",
	description: "The pool still plays on a server, a template or everywhere",
	status: 409,
};

export const missionPoolGone = () => notFound("Mission pool not found");

export const MISSION_NAME_TAKEN = {
	code: "MISSION_NAME_TAKEN",
	description:
		"A mission that ships with the servers, or somebody else's, has this name",
	status: 409,
};

/** Store the saved state as a version; drop the oldest over the limit. */
export async function keepMissionPoolVersion(
	doc: MissionPoolDoc,
	change: string,
	session: mongoose.ClientSession
): Promise<void> {
	const { description, entries, name } = missionContentOf(doc);
	await MissionPoolVersionModel.create(
		[
			{
				change: change.slice(0, 500),
				description,
				entries,
				name,
				poolId: doc._id,
				revision: doc.revision,
			},
		],
		{ session }
	);
	await MissionPoolVersionModel.deleteMany(
		{
			poolId: doc._id,
			revision: { $lte: doc.revision - MISSION_POOL_VERSIONS_KEPT },
		},
		{ session }
	);
}
