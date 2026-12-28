import type { StaffMap } from "@hype/contracts/staff-maps-commands";

type MapFields = Pick<StaffMap, "map" | "thumbnailUrl">;

/**
 * What an edit of a map sends: only the fields that differ from what the
 * dialog opened with, since somebody else may have saved the others. Null when
 * there is nothing to save.
 */
export function mapEdit(
	opened: MapFields,
	next: MapFields
): Partial<MapFields> | null {
	const edit: Partial<MapFields> = {};
	if (next.map !== opened.map) {
		edit.map = next.map;
	}
	if (next.thumbnailUrl !== opened.thumbnailUrl) {
		edit.thumbnailUrl = next.thumbnailUrl;
	}
	return Object.keys(edit).length > 0 ? edit : null;
}
