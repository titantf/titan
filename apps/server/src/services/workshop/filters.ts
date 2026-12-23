// Workshop lookup filters (item / map / mission types; legacy workshop_filter).
// Item types are the shop's own categories (#1344): the one shared list the
// site shop and the game's Browse Shop read, so every live category can be
// submitted and a new one shows up here on its own. Missions have the
// difficulties of the mission pools (#1531). Map types are staff-made rows.
import {
	MISSION_TIER_LABELS,
	MISSION_TIERS,
} from "@hype/contracts/staff-map-pools";
import type { WorkshopFilters } from "@hype/contracts/workshop";
import { WORKSHOP_ITEM_CATEGORIES } from "@hype/contracts/workshop-destinations";
import {
	WorkshopFilterModel,
	type WorkshopFilterType,
	WorkshopSubmissionModel,
} from "@hype/db";

import {
	duplicateError,
	isDuplicateKey,
	notFoundError,
	toObjectId,
} from "./common";

/** The maps that have a mission here, by name. */
async function missionMaps(): Promise<string[]> {
	const maps: unknown[] = await WorkshopSubmissionModel.distinct(
		"mission.map",
		{ deleted: { $ne: true }, type: "Mission" }
	);
	return maps
		.filter((map): map is string => typeof map === "string" && map !== "")
		.sort((a, b) => a.localeCompare(b));
}

/** GET /filters — sidebar + form selects (legacy workshop_filter). */
export async function listFilters(): Promise<WorkshopFilters> {
	const [rows, maps] = await Promise.all([
		WorkshopFilterModel.find({ type: "map" }).sort({ name: 1 }).lean(),
		missionMaps(),
	]);
	return {
		item: WORKSHOP_ITEM_CATEGORIES.map((name) => ({ id: null, name })),
		map: rows.map((r) => ({ id: String(r._id), name: r.name })),
		mission: MISSION_TIERS.map((tier) => ({
			id: tier,
			name: MISSION_TIER_LABELS[tier],
		})),
		missionMaps: maps,
	};
}

export async function addFilter(type: WorkshopFilterType, name: string) {
	try {
		const doc = await WorkshopFilterModel.create({ name: name.trim(), type });
		return { id: String(doc._id) };
	} catch (error) {
		if (isDuplicateKey(error)) {
			throw duplicateError("Filter already exists", error);
		}
		throw error;
	}
}

export async function removeFilter(id: string) {
	const res = await WorkshopFilterModel.deleteOne({ _id: toObjectId(id) });
	if (res.deletedCount === 0) {
		throw notFoundError("Filter");
	}
	return { ok: true };
}
