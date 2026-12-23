// What a save of a mission pool changed, in words (titantf/titan#1488): the
// version list of the editor and the staff log show the same sentence.
import {
	type MissionPoolContent,
	type MissionPoolEntry,
	missionKey,
} from "@hype/contracts/staff-mission-pools";

const NAMES_SHOWN = 5;

const missions = (list: readonly MissionPoolEntry[]): string => {
	const shown = list
		.slice(0, NAMES_SHOWN)
		.map((entry) => entry.mission)
		.join(", ");
	const rest = list.length - NAMES_SHOWN;
	const names = rest > 0 ? `${shown} and ${rest} more` : shown;
	return list.length === 1 ? names : `${list.length} missions: ${names}`;
};

const part = (verb: string, list: readonly MissionPoolEntry[]): string =>
	list.length > 0 ? `${verb} ${missions(list)}` : "";

/** Empty when the two versions are the same. */
export function describeMissionPoolChange(
	before: MissionPoolContent,
	after: MissionPoolContent
): string {
	const keyOf = (entry: MissionPoolEntry) => missionKey(entry.mission);
	const old = new Map(before.entries.map((entry) => [keyOf(entry), entry]));
	const now = new Set(after.entries.map(keyOf));
	const both = after.entries.filter((entry) => old.has(keyOf(entry)));
	const switched = both.filter((e) => old.get(keyOf(e))?.on !== e.on);
	const order = before.entries.map(keyOf).filter((key) => now.has(key));
	return [
		before.name === after.name ? "" : `renamed to "${after.name}"`,
		before.description === after.description ? "" : "changed the description",
		part(
			"added",
			after.entries.filter((entry) => !old.has(keyOf(entry)))
		),
		part(
			"removed",
			before.entries.filter((entry) => !now.has(keyOf(entry)))
		),
		part(
			"switched on",
			switched.filter((entry) => entry.on)
		),
		part(
			"switched off",
			switched.filter((entry) => !entry.on)
		),
		part(
			"changed the weight of",
			both.filter((e) => old.get(keyOf(e))?.weight !== e.weight)
		),
		order.join("\n") === both.map(keyOf).join("\n") ? "" : "changed the order",
	]
		.filter(Boolean)
		.join("; ");
}
