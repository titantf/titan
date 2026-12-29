// The owner's activity overview (#242): every staff member side by side, what
// they did in the last 7 or 30 days, their last action, time on the servers
// and open follow-ups. Owners only (routes/admin/staff.ts). A fixed number of
// queries whatever the size of the team, each on an index that starts with
// the person ({userId, createdAt}, {steamId, createdAt}) or the log's status.
// Actions are the Team XP rows, the same as on one person's Staff profile
// (../admin-xp/staff-profile.ts): the log itself has no kind of action.
import { staffRoleQuery } from "@hype/auth";
import type { AdminXpSource } from "@hype/contracts/admin-xp";
import { plainPlayerName } from "@hype/contracts/colour-codes";
import {
	STAFF_ACTIVITY_TYPES,
	type StaffActivity,
	type StaffActivityCounts,
	type StaffActivityDays,
	type StaffActivityMember,
	type StaffActivityType,
} from "@hype/contracts/staff-activity";
import {
	AdminXpEventModel,
	type mongoose,
	ProfileModel,
	ServerDisconnectModel,
	ServerLogModel,
	type ServerLogStatus,
	UserModel,
} from "@hype/db";

import { ACTION_SOURCE, STAFF_ACTION_SOURCES } from "../admin-xp/staff-profile";
import { DAY_MS, dayOf } from "../core/zone-days";
import { ACTION_REQUIRED, RATED_LOG } from "./logs";

type ObjectId = mongoose.Types.ObjectId;

interface StaffUser {
	_id: ObjectId;
	image?: string | null;
	name: string;
	role: string;
	steamId?: string | null;
}

interface StaffProfile {
	/** The picture they show: their Steam picture or their Titan 3D avatar. */
	avatar?: string | null;
	name?: string | null;
	userId: ObjectId;
}

type Followups = StaffActivityMember["followups"];

interface Period {
	from: Date;
	now: Date;
}

const DAY_SECONDS = DAY_MS / 1000;
/** Written by the staff member, waiting for an owner. */
const SUBMITTED: ServerLogStatus = "submitted";

const TYPE_OF = new Map<AdminXpSource, StaffActivityType>();
for (const { id, sources } of STAFF_ACTIVITY_TYPES) {
	for (const source of sources) {
		TYPE_OF.set(source, id);
	}
}

const noActions = (): StaffActivityCounts => ({
	appeals: 0,
	bans: 0,
	content: 0,
	discord: 0,
	kicks: 0,
	mutes: 0,
	other: 0,
	tickets: 0,
	warnings: 0,
});

/** Actions in the period per person and kind. */
async function actionsOf(
	ids: ObjectId[],
	{ from, now }: Period
): Promise<Map<string, StaffActivityCounts>> {
	const rows = await AdminXpEventModel.aggregate<{
		_id: { source: AdminXpSource; userId: ObjectId };
		n: number;
	}>([
		{
			$match: {
				createdAt: { $gte: from, $lte: now },
				kind: "grant",
				source: { $in: STAFF_ACTION_SOURCES },
				userId: { $in: ids },
			},
		},
		{
			$group: {
				_id: { action: "$sourceId", source: ACTION_SOURCE, userId: "$userId" },
			},
		},
		{
			$group: {
				_id: { source: "$_id.source", userId: "$_id.userId" },
				n: { $sum: 1 },
			},
		},
	]);
	const counts = new Map<string, StaffActivityCounts>();
	for (const { _id, n } of rows) {
		const type = TYPE_OF.get(_id.source);
		if (type) {
			const id = String(_id.userId);
			const mine = counts.get(id) ?? noActions();
			mine[type] += n;
			counts.set(id, mine);
		}
	}
	return counts;
}

/**
 * The last action ever per person. The lookup reads one row per person from
 * the end of {userId, createdAt}, not every row they have.
 */
async function lastActionsOf(ids: ObjectId[]): Promise<Map<string, Date>> {
	const rows = await UserModel.aggregate<{
		_id: ObjectId;
		last: { createdAt: Date }[];
	}>([
		{ $match: { _id: { $in: ids } } },
		{ $project: { _id: 1 } },
		{
			$lookup: {
				as: "last",
				foreignField: "userId",
				from: AdminXpEventModel.collection.name,
				localField: "_id",
				pipeline: [
					{ $match: { kind: "grant", source: { $in: STAFF_ACTION_SOURCES } } },
					{ $sort: { createdAt: -1 } },
					{ $limit: 1 },
					{ $project: { _id: 0, createdAt: 1 } },
				],
			},
		},
	]);
	return new Map(
		rows.flatMap(({ _id, last: [row] }) =>
			row ? [[String(_id), row.createdAt] as const] : []
		)
	);
}

/** Hours on the game servers in the period per SteamID, one decimal. */
async function hoursOf(
	steamIds: string[],
	{ from, now }: Period
): Promise<Map<string, number>> {
	const rows = await ServerDisconnectModel.aggregate<{
		_id: string;
		seconds: number;
	}>([
		{
			$match: {
				createdAt: { $gte: from, $lte: now },
				steamId: { $in: steamIds },
			},
		},
		{
			$group: {
				_id: { day: dayOf("$createdAt", "UTC"), steamId: "$steamId" },
				seconds: { $sum: "$sessionTime" },
			},
		},
		{
			$group: {
				_id: "$_id.steamId",
				// A day has 86,400 seconds: overlapping or bad rows never show more.
				seconds: { $sum: { $min: ["$seconds", DAY_SECONDS] } },
			},
		},
	]);
	return new Map(
		rows.map((r) => [r._id, Math.round((r.seconds / 3600) * 10) / 10])
	);
}

/** Open follow-ups per person, however old: they stay open until answered. */
async function followupsOf(ids: ObjectId[]): Promise<Map<string, Followups>> {
	const rows = await ServerLogModel.aggregate<{
		_id: ObjectId;
		review: number;
		waiting: number;
	}>([
		{
			$match: {
				actorId: { $in: ids },
				message: { $not: RATED_LOG },
				status: { $in: [...ACTION_REQUIRED, SUBMITTED] },
			},
		},
		{
			$group: {
				_id: "$actorId",
				review: { $sum: { $cond: [{ $eq: ["$status", SUBMITTED] }, 1, 0] } },
				waiting: { $sum: { $cond: [{ $eq: ["$status", SUBMITTED] }, 0, 1] } },
			},
		},
	]);
	return new Map(
		rows.map(({ _id, review, waiting }) => [String(_id), { review, waiting }])
	);
}

/** Everyone with a staff role by name, with what they did in the last `days`. */
export async function staffActivity(
	days: StaffActivityDays,
	now = new Date()
): Promise<StaffActivity> {
	const users = await UserModel.find(
		{ role: staffRoleQuery() },
		{ image: 1, name: 1, role: 1, steamId: 1 }
	)
		.sort({ name: 1 })
		.lean<StaffUser[]>();
	const ids = users.map((u) => u._id);
	const period = { from: new Date(now.getTime() - days * DAY_MS), now };
	const [profiles, actions, last, hours, followups] = await Promise.all([
		ProfileModel.find(
			{ userId: { $in: ids } },
			{ avatar: 1, name: 1, userId: 1 }
		).lean<StaffProfile[]>(),
		actionsOf(ids, period),
		lastActionsOf(ids),
		hoursOf(
			users.flatMap((u) => u.steamId || []),
			period
		),
		followupsOf(ids),
	]);
	const profileOf = new Map(profiles.map((p) => [String(p.userId), p]));
	const items = users.map((user): StaffActivityMember => {
		const id = String(user._id);
		const profile = profileOf.get(id);
		const mine = actions.get(id) ?? noActions();
		return {
			actions: mine,
			followups: followups.get(id) ?? { review: 0, waiting: 0 },
			hours: user.steamId ? (hours.get(user.steamId) ?? 0) : null,
			id,
			image: profile?.avatar || user.image || null,
			lastActionAt: last.get(id)?.toISOString() ?? null,
			name:
				plainPlayerName(profile?.name || user.name) || user.steamId || "Staff",
			role: user.role,
			steamId: user.steamId ?? "",
			total: Object.values(mine).reduce((sum, n) => sum + n, 0),
		};
	});
	return { days, items };
}
