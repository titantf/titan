// What the account export looks for in each collection. One side of an "or"
// without an index makes the database read the whole collection, and the export
// of a player with a lot of history ran out of time on that (#4579).
import { ownKeys } from "../../admin/account-moves/own-keys";
import { EXPORT_OWN_ROWS } from "./export-rules";
import {
	type CollectionPlan,
	idValues,
	partyFilter,
	type Subject,
} from "./policy";

type Filter = Record<string, unknown>;

/** Everything of the player's the export reads in one collection. */
export function exportFilter(
	plan: CollectionPlan,
	subject: Subject
): Filter | null {
	if (plan.collection === "user") {
		return { _id: subject.userId };
	}
	if (plan.collection === "item_history") {
		// `fromUserId` has no index of its own. Whoever it names is on the list
		// of the row's players too, and that list has one.
		return { fromUserId: idValues(subject), userIds: subject.userId };
	}
	const own = EXPORT_OWN_ROWS[plan.collection];
	if (own) {
		return { $or: own.map((path) => ({ [path]: idValues(subject) })) };
	}
	const party = partyFilter(plan, subject)?.$or as Filter[] | undefined;
	const or = [...ownKeys(plan, subject), ...(party ?? [])];
	return or.length > 0 ? { $or: or } : null;
}
