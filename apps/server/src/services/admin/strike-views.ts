// What people see of strikes (#221). Staff see a player's strikes on the
// admin page; strikes of a staff member, also the ones from when they were
// staff, only show to staff above that role. Players see their own strikes
// without staff names or evidence.
import {
	hasRole,
	highestRole,
	outranks,
	type Role,
} from "@hype/auth/lib/roles";
import type {
	OwnStrike,
	OwnStrikesResponse,
	Strike,
	StrikesResponse,
} from "@hype/contracts/strikes";
import { type mongoose, type StrikeDoc, StrikeModel } from "@hype/db";
import { isAllServers } from "@hype/db/lib/server-scope";

import { loadPeople, type PersonSummary } from "../support/people";
import { staffScopeOf } from "./ban-scope";
import type { StaffActor } from "./logs";
import { mayRemoveStrike } from "./strike-remove";
import { getStrikeSettings } from "./strike-settings";

type Id = string | mongoose.Types.ObjectId;
type Row = StrikeDoc & { _id: mongoose.Types.ObjectId };

/** Newest strikes shown: far more than anyone gets before a ban. */
const LIST_LIMIT = 100;

const base = (row: Row): OwnStrike => ({
	createdAt: row.createdAt.toISOString(),
	id: String(row._id),
	reason: row.reason,
	removedAt: row.removedAt?.toISOString() ?? null,
	serverName: row.serverName ?? null,
	source: row.source,
});

const personOf = (
	people: Map<string, PersonSummary>,
	id: Id | null | undefined
): Strike["givenBy"] => {
	if (!id) {
		return null;
	}
	const p = people.get(String(id));
	return {
		avatar: p?.avatar || null,
		id: String(id),
		name: p?.name ?? "Unknown",
		steamId: p?.steamId || null,
	};
};

/** GET /api/admin/users/:id/strikes */
export async function listStrikes(
	viewer: StaffActor & { role: Role },
	target: { _id: unknown; role?: string; steamId?: string }
): Promise<StrikesResponse> {
	const userId = String(target._id);
	const roleNow = highestRole(target.role);
	const self = userId === String(viewer.id);
	const [settings, rows, scope] = await Promise.all([
		getStrikeSettings(),
		StrikeModel.find({ userId })
			.sort({ createdAt: -1, _id: -1 })
			.limit(LIST_LIMIT)
			.lean<Row[]>(),
		staffScopeOf(viewer),
	]);
	const above = !self && outranks(viewer.role, roleNow);
	const seen = above
		? rows.filter((r) => outranks(viewer.role, r.targetRole))
		: [];
	const people = await loadPeople(
		seen.flatMap((r) =>
			[r.givenById, r.removedById, r.confirmedById].flatMap((id) =>
				id ? [String(id)] : []
			)
		)
	);
	const everywhere = isAllServers(scope);
	return {
		active: seen.filter((r) => !r.removedAt).length,
		autoBan: settings.autoBan,
		canGive: above && !hasRole(roleNow, "root") && Boolean(target.steamId),
		// Staff of the same or a higher role: say so, whether they have any or not.
		hidden: above
			? seen.length < rows.length
			: hasRole(roleNow, "mod") || rows.length > 0,
		items: seen.map((r) => ({
			...base(r),
			autoBanned: (r.autoBanIds ?? []).length > 0,
			canConfirm: everywhere && r.confirm === "waiting" && !r.removedAt,
			canRemove: !r.removedAt && mayRemoveStrike(viewer, r, roleNow),
			confirm: r.confirm ?? null,
			confirmedBy: personOf(people, r.confirmedById),
			confirmReason: r.confirmReason ?? null,
			evidence: r.evidence ?? null,
			givenBy: personOf(people, r.givenById),
			removedBy: personOf(people, r.removedById),
			removeReason: r.removeReason ?? null,
			reviewId: r.reviewId ? String(r.reviewId) : null,
		})),
		limit: settings.limit,
	};
}

/** GET /api/me/strikes */
export async function ownStrikes(userId: Id): Promise<OwnStrikesResponse> {
	const [settings, rows] = await Promise.all([
		getStrikeSettings(),
		StrikeModel.find({ userId })
			.sort({ createdAt: -1, _id: -1 })
			.limit(LIST_LIMIT)
			.lean<Row[]>(),
	]);
	return {
		active: rows.filter((r) => !r.removedAt).length,
		items: rows.map(base),
		limit: settings.limit,
	};
}
