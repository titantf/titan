// Workshop lookup filters (item / map / mission types; legacy workshop_filter).
import type { WorkshopFilterType } from "@hype/db";
import { WORKSHOP_FILTER_TYPES, WorkshopFilterModel } from "@hype/db";

import {
	duplicateError,
	isDuplicateKey,
	notFoundError,
	toObjectId,
} from "./common";

/** Default lookup values used when the workshop_filter collection is empty. */
const DEFAULT_FILTERS: Record<WorkshopFilterType, string[]> = {
	item: [
		"Battle Call",
		"Death Cry",
		"Medic Cry",
		"Name Tag",
		"Chat Dye",
		"Name Dye",
		"Ubercharge Reaction",
		"Taunt Reaction",
		"Dispenser Theme",
		// Round End Music, and the eight text kinds of the Item Designer.
		"REM",
		"Prefix Divider",
		"Hud Title",
		"Join Message",
		"Leave Message",
		"Join Team Message",
		"Death Card",
		"Spectator Tag",
		"Dead Tag",
		"Others",
	],
	map: [],
	mission: [],
};

/** GET /filters — sidebar + form selects (legacy workshop_filter). */
export async function listFilters() {
	const rows = await WorkshopFilterModel.find({}).sort({ name: 1 }).lean();
	const out = {} as Record<
		WorkshopFilterType,
		{ id: string | null; name: string }[]
	>;
	for (const type of WORKSHOP_FILTER_TYPES) {
		const typed = rows.filter((r) => r.type === type);
		out[type] =
			typed.length > 0
				? typed.map((r) => ({ id: String(r._id), name: r.name }))
				: DEFAULT_FILTERS[type].map((name) => ({ id: null, name }));
	}
	return out;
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
