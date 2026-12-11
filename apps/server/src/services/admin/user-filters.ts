// Filters, sort orders and chip counts of the staff players list.
import { STAFF_ROLE_PATTERN } from "@hype/auth";
import type { AdminUserCounts } from "@hype/contracts/admin";
import type { AdminUserSort } from "@hype/contracts/staff-people";
import type { mongoose } from "@hype/db";
import { ProfileModel, UserModel } from "@hype/db";

import { staffPerkUserIds } from "../commerce/staff-perk";

export interface UserFilters {
	banned?: boolean;
	/** Active Titan Plus, staff perk excluded. */
	plus?: boolean;
	role?: string;
	/** Any staff role (ignored when `role` is given). */
	staff?: boolean;
}

interface IdRow {
	_id: mongoose.Types.ObjectId;
}

/**
 * Sort orders. Built from pairs because key order is the sort order. Each one
 * is an index of Profile, so a page never sorts the whole collection.
 */
const SORTS: Record<AdminUserSort, [string, 1 | -1][]> = {
	joined: [
		["joinedAt", -1],
		["_id", -1],
	],
	name: [
		["name", 1],
		["_id", 1],
	],
	// The "joined" index read backwards.
	oldest: [
		["joinedAt", 1],
		["_id", 1],
	],
	seen: [
		["lastSeenWebAt", -1],
		["_id", -1],
	],
};

export const userSort = (
	sort: AdminUserSort = "seen"
): Record<string, 1 | -1> => Object.fromEntries(SORTS[sort]);

/** Collation of the index behind the name sort: "adam" next to "Adam". */
export const NAME_SORT_COLLATION = { locale: "en", strength: 2 } as const;

/**
 * Role / ban / staff filters as a condition on `Profile.userId`, so every
 * search pages over a profile index instead of joining every matching user to
 * its profile and sorting the joined set.
 *
 * - Narrow filters (a staff role, any staff, banned) match few users: `$in`
 *   their ids (role index / partial `banned` index).
 * - Broad filters (role "user", not banned) match almost everyone: `$nin` the
 *   small complement (staff, banned users).
 */
/** The User query of a narrowing role or ban filter (the ids it keeps). */
function narrowUserFilter(
	role: string | undefined,
	banned: boolean | undefined
): Record<string, unknown> {
	const filter: Record<string, unknown> = {};
	if (role === "staff") {
		filter.role = { $regex: STAFF_ROLE_PATTERN };
	} else if (role) {
		// Accounts created before the admin plugin have no role field.
		filter.role = role === "user" ? { $in: ["user", null] } : role;
	}
	if (banned !== undefined) {
		filter.banned = banned ? true : { $ne: true };
	}
	return filter;
}

async function roleAndBanCondition(
	input: UserFilters
): Promise<{ $in: unknown[] } | { $nin: unknown[] } | null> {
	const { banned } = input;
	const role = input.role ?? (input.staff ? "staff" : undefined);
	if (!role && banned === undefined) {
		return null;
	}
	const narrow = banned === true || Boolean(role && role !== "user");
	if (narrow) {
		const ids = await UserModel.find(narrowUserFilter(role, banned), {
			_id: 1,
		}).lean<IdRow[]>();
		return { $in: ids.map((u) => u._id) };
	}
	const excluded = await Promise.all([
		role === "user"
			? UserModel.find({ role: { $nin: ["user", null] } }, { _id: 1 }).lean<
					IdRow[]
				>()
			: [],
		banned === false ? UserModel.find({ banned: true }, { _id: 1 }).lean() : [],
	]);
	return { $nin: excluded.flat().map((u) => u._id) };
}

/**
 * Profile filter for the role / ban / staff / Titan Plus filters. `plus`
 * keeps players whose Titan Plus runs now and drops staff who only have it as
 * a staff perk (services/commerce/staff-perk.ts).
 */
export async function userFilter(
	input: UserFilters,
	now = new Date()
): Promise<Record<string, unknown>> {
	const [condition, perk] = await Promise.all([
		roleAndBanCondition(input),
		input.plus ? staffPerkUserIds(now) : null,
	]);
	if (!perk) {
		return condition ? { userId: condition } : {};
	}
	const plusUntil = { $gt: now };
	if (condition && "$in" in condition) {
		return {
			plusUntil,
			userId: { $in: condition.$in.filter((id) => !perk.has(String(id))) },
		};
	}
	return {
		plusUntil,
		userId: { $nin: [...(condition?.$nin ?? []), ...perk] },
	};
}

/** Totals for the filter chips: cheap index counts, no scan of the players. */
export async function userCounts(now = new Date()): Promise<AdminUserCounts> {
	const perk = await staffPerkUserIds(now);
	const [all, banned, staff, plus] = await Promise.all([
		ProfileModel.estimatedDocumentCount(),
		UserModel.countDocuments({ banned: true }),
		UserModel.countDocuments({ role: { $regex: STAFF_ROLE_PATTERN } }),
		ProfileModel.countDocuments({
			plusUntil: { $gt: now },
			userId: { $nin: [...perk] },
		}),
	]);
	return { all, banned, plus, staff };
}
