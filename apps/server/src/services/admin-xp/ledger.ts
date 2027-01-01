// Admin XP ledger writes (#1164): grant XP for a staff action and take it
// back when the action is overturned. Rules in ./rules.ts.
//
// - Only current staff earn. Actions on yourself, on bots (no SteamID) or on
//   other staff pay nothing and leave no row.
// - Every other action leaves a row (0 XP when the same-target rule or a cap
//   cut it), keyed `source:sourceId:grant`, so a replay never pays twice.
// - A take-back is a negative row keyed `source:sourceId:revoke`; the grant
//   gets `revokedAt`.
// - Every grant and take-back that moves XP writes a staff audit line
//   (/admin/logs), except backfill rows (one summary line per run instead).
// - One that changes the rank syncs the staff member's rank title (#945,
//   ../titles/admin-rank-titles.ts) once it commits; backfill rows leave
//   that to the 15-minute role title job.
// - One that changes the level raises the staff member's game `profile` rev
//   once it commits, so the game servers refetch `profile.adminBadge` and a
//   connected admin's level follows the board without a reconnect (#1202);
//   the backfill raises it once per staff member after its run.
//
// Hooks call the `…Safely` forms after their own transaction commits: an XP
// failure is logged and never undoes or blocks the moderation action.
import { hasRole } from "@hype/auth";
import {
	ADMIN_XP_BASE,
	ADMIN_XP_SAME_TARGET_MS,
	type AdminXpSource,
	adminLevelForXp,
} from "@hype/contracts/admin-xp";
import { AdminXpEventModel, mongoose, UserModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { isSteamId64 } from "@hype/db/lib/steamid";
import { ambientSession } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { logStaffAction } from "../admin/logs";
import { bumpRevs, revFromDate } from "../game/core/revs";
import { adminRankTitleKeyForXp } from "../titles/admin-rank-titles";
import { syncRoleTitlesSoon } from "../titles/role-sync-soon";
import { adminXpPay, cutNote, utcDayStart } from "./rules";

type Id = string | mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

const DAY_MS = 86_400_000;
const REASON_MAX = 300;

export const adminXpKey = (
	source: AdminXpSource,
	sourceId: string,
	kind: "grant" | "revoke"
) => `${source}:${sourceId}:${kind}`;

export interface AdminXpTarget {
	steamId?: string | null;
	userId?: Id | null;
}

export interface AdminXpGrantInput {
	/** When the action happened (default now). */
	at?: Date;
	backfill?: boolean;
	/** What was done, e.g. `banned "Name"`. */
	reason: string;
	session?: Session;
	source: AdminXpSource;
	sourceId: string;
	/** Who the action was on; omit for actions without one (events, server time). */
	target?: AdminXpTarget | null;
	/** The staff member who earns. */
	userId: Id;
	/** "Website" or the game server's name. */
	where?: string;
}

export type AdminXpGrantStatus =
	"granted" | "duplicate" | "not_staff" | "self" | "bot" | "staff_target";

export interface AdminXpGrantResult {
	status: AdminXpGrantStatus;
	xp: number;
}

interface UserDoc {
	_id: mongoose.Types.ObjectId;
	name?: string | null;
	role?: string | null;
	steamId?: string | null;
}

const toOid = (id: Id) =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

const clip = (text: string) => text.slice(0, REASON_MAX);

async function findUser(
	query: Record<string, unknown>,
	session?: Session
): Promise<UserDoc | null> {
	return await UserModel.findOne(query, { name: 1, role: 1, steamId: 1 })
		.session(session ?? null)
		.lean<UserDoc>();
}

const staffActor = (staff: UserDoc) => ({
	id: staff._id,
	name: staff.name || staff.steamId || String(staff._id),
	steamId: staff.steamId ?? null,
});

type TargetCheck =
	{ key: string | null; ok: true } | { ok: false; status: AdminXpGrantStatus };

/** The target rules: not yourself, not a bot, not staff. */
async function checkTarget(
	staff: UserDoc,
	target: AdminXpTarget | null | undefined,
	session?: Session
): Promise<TargetCheck> {
	if (!target) {
		return { key: null, ok: true };
	}
	const steamId = target.steamId ?? null;
	const userId = target.userId ? String(target.userId) : null;
	if (!(userId || (steamId && isSteamId64(steamId)))) {
		return { ok: false, status: "bot" };
	}
	if (userId === String(staff._id) || (steamId && steamId === staff.steamId)) {
		return { ok: false, status: "self" };
	}
	const user = await findUser(
		userId ? { _id: toOid(userId) } : { steamId },
		session
	);
	if (user && String(user._id) === String(staff._id)) {
		return { ok: false, status: "self" };
	}
	if (user && hasRole(user.role, "mod")) {
		return { ok: false, status: "staff_target" };
	}
	return { key: user ? String(user._id) : steamId, ok: true };
}

interface DayRow {
	_id: string;
	count: number;
	xp: number;
}

/** What the staff member's grants paid on `at`'s UTC day, per source. */
async function dayTotals(
	userId: mongoose.Types.ObjectId,
	at: Date,
	session?: Session
): Promise<DayRow[]> {
	const start = utcDayStart(at);
	return await AdminXpEventModel.aggregate<DayRow>([
		{
			$match: {
				createdAt: { $gte: start, $lt: new Date(start.getTime() + DAY_MS) },
				kind: "grant",
				userId,
			},
		},
		{ $group: { _id: "$source", count: { $sum: 1 }, xp: { $sum: "$xp" } } },
	]).session(session ?? null);
}

/**
 * An earlier paid grant on the same target within 24 h before `at` (the
 * window runs from the action that paid, so repeats never extend it). One
 * that was taken back does not stop the same action done again the right way,
 * only other kinds: an appeal against your own ban pays nothing.
 */
async function hadSameTarget(
	userId: mongoose.Types.ObjectId,
	{
		at,
		source,
		target,
	}: { at: Date; source: AdminXpSource; target: string | null },
	session?: Session
): Promise<boolean> {
	if (!target) {
		return false;
	}
	const found = await AdminXpEventModel.exists({
		$or: [{ revokedAt: null }, { source: { $ne: source } }],
		createdAt: {
			$gt: new Date(at.getTime() - ADMIN_XP_SAME_TARGET_MS),
			$lte: at,
		},
		kind: "grant",
		target,
		userId,
		xp: { $gt: 0 },
	}).session(session ?? null);
	return Boolean(found);
}

/**
 * Raise the game `profile` rev of these staff, so the game servers refetch
 * `profile.adminBadge` (#1202). Never throws: a failure is logged, and the
 * next connect reads the new level anyway.
 */
export async function refreshGameAdminLevels(
	steamIds: Iterable<string | null | undefined>,
	now: Date = new Date()
): Promise<void> {
	const rev = revFromDate(now);
	const unique = [...new Set([...steamIds].filter(Boolean))] as string[];
	await Promise.all(
		unique.map((steamId) =>
			bumpRevs(steamId, ["profile"], rev).catch((error: unknown) => {
				logEvent("warn", { action: "admin_xp.game_rev_bump_failed" }, error);
			})
		)
	);
}

/** `refreshGameAdminLevels` for one staff member once the write commits. */
function refreshGameAdminLevelSoon(
	steamId: string | null | undefined,
	session?: Session
): void {
	if (!steamId) {
		return;
	}
	const run = () => {
		refreshGameAdminLevels([steamId]).catch(() => undefined);
	};
	const tx = session?.inTransaction() ? session : ambientSession();
	if (tx) {
		tx.once("ended", run);
		return;
	}
	run();
}

/**
 * After a write moved `userId`'s XP by `delta`: when that changed their rank
 * title (or brought or ended it), sync their role titles once the write
 * commits; when it changed their level, tell the game servers. Never throws:
 * the 15-minute job catches up on titles, the next connect on the level.
 */
async function syncRankTitleIfMoved(
	userId: mongoose.Types.ObjectId,
	delta: number,
	session?: Session,
	steamId?: string | null
): Promise<void> {
	try {
		const [row] = await AdminXpEventModel.aggregate<{ xp: number }>([
			{ $match: { userId } },
			{ $group: { _id: null, xp: { $sum: "$xp" } } },
		]).session(session ?? null);
		const xp = row?.xp ?? 0;
		if (adminRankTitleKeyForXp(xp) !== adminRankTitleKeyForXp(xp - delta)) {
			syncRoleTitlesSoon(userId, session);
		}
		if (adminLevelForXp(xp) !== adminLevelForXp(xp - delta)) {
			refreshGameAdminLevelSoon(steamId, session);
		}
	} catch (error) {
		logEvent(
			"warn",
			{ action: "admin_xp.rank_title_check_failed", userId: String(userId) },
			error
		);
	}
}

/**
 * Grant XP for one staff action. Idempotent on `source:sourceId`. Throws on
 * database errors; hooks use `grantAdminXpSafely`.
 */
export async function grantAdminXp(
	input: AdminXpGrantInput
): Promise<AdminXpGrantResult> {
	const { session, source } = input;
	const at = input.at ?? new Date();
	const key = adminXpKey(source, input.sourceId, "grant");
	if (await AdminXpEventModel.exists({ key }).session(session ?? null)) {
		return { status: "duplicate", xp: 0 };
	}
	const staff = await findUser({ _id: toOid(input.userId) }, session);
	if (!(staff && hasRole(staff.role, "mod"))) {
		return { status: "not_staff", xp: 0 };
	}
	const target = await checkTarget(staff, input.target, session);
	if (!target.ok) {
		return { status: target.status, xp: 0 };
	}
	const [days, sameTarget] = await Promise.all([
		dayTotals(staff._id, at, session),
		hadSameTarget(staff._id, { at, source, target: target.key }, session),
	]);
	const mine = days.find((d) => d._id === source);
	const pay = adminXpPay(source, {
		sameTarget,
		sourceCount: mine?.count ?? 0,
		sourceXp: mine?.xp ?? 0,
		totalXp: days.reduce((sum, d) => sum + d.xp, 0),
	});
	const where = input.where || "Website";
	const reason = clip(`${input.reason}${cutNote(pay.cut)}`);
	try {
		await AdminXpEventModel.create(
			[
				{
					backfill: input.backfill ?? false,
					baseXp: ADMIN_XP_BASE[source],
					createdAt: at,
					key,
					kind: "grant",
					reason,
					source,
					sourceId: input.sourceId,
					target: target.key,
					userId: staff._id,
					where,
					xp: pay.xp,
				},
			],
			{ session }
		);
	} catch (error) {
		if (!session && isDuplicateKeyError(error)) {
			return { status: "duplicate", xp: 0 };
		}
		throw error;
	}
	if (pay.xp > 0 && !input.backfill) {
		await logStaffAction(
			staffActor(staff),
			`earned ${pay.xp} team XP: ${reason}`,
			{ hostname: where, session }
		);
		await syncRankTitleIfMoved(staff._id, pay.xp, session, staff.steamId);
	}
	return { status: "granted", xp: pay.xp };
}

export interface AdminXpTakeBackInput {
	at?: Date;
	backfill?: boolean;
	/** Why it was taken back, e.g. `ban lifted on appeal`. */
	reason: string;
	session?: Session;
	source: AdminXpSource;
	sourceId: string;
}

/**
 * Take back the XP of one granted action (a negative row). Returns the XP
 * taken back: 0 when nothing was paid, it was already taken back, or there
 * was no grant.
 */
export async function takeBackAdminXp(
	input: AdminXpTakeBackInput
): Promise<number> {
	const { session, source, sourceId } = input;
	const at = input.at ?? new Date();
	const grant = await AdminXpEventModel.findOne({
		key: adminXpKey(source, sourceId, "grant"),
	})
		.session(session ?? null)
		.lean();
	if (!grant || grant.revokedAt || grant.xp <= 0) {
		return 0;
	}
	const reason = clip(input.reason);
	try {
		await AdminXpEventModel.create(
			[
				{
					backfill: input.backfill ?? false,
					baseXp: 0,
					createdAt: at,
					key: adminXpKey(source, sourceId, "revoke"),
					kind: "revoke",
					reason,
					source,
					sourceId,
					target: grant.target ?? null,
					userId: grant.userId,
					where: grant.where,
					xp: -grant.xp,
				},
			],
			{ session }
		);
	} catch (error) {
		if (!session && isDuplicateKeyError(error)) {
			return 0;
		}
		throw error;
	}
	await AdminXpEventModel.updateOne(
		{ _id: grant._id },
		{ $set: { revokedAt: at } },
		{ session }
	);
	if (!input.backfill) {
		const staff = await findUser({ _id: grant.userId }, session);
		if (staff) {
			await logStaffAction(
				staffActor(staff),
				`lost ${grant.xp} team XP: ${reason} (${source} ${sourceId})`,
				{ session }
			);
		}
		await syncRankTitleIfMoved(
			grant.userId,
			-grant.xp,
			session,
			staff?.steamId
		);
	}
	return grant.xp;
}

/** `grantAdminXp` for hooks: never throws (failures are logged). */
export async function grantAdminXpSafely(
	input: Omit<AdminXpGrantInput, "session">
): Promise<AdminXpGrantResult | null> {
	try {
		return await grantAdminXp(input);
	} catch (error) {
		logEvent(
			"warn",
			{
				action: "admin_xp.grant_failed",
				source: input.source,
				sourceId: input.sourceId,
			},
			error
		);
		return null;
	}
}

/** `takeBackAdminXp` for hooks: never throws (failures are logged). */
export async function takeBackAdminXpSafely(
	input: Omit<AdminXpTakeBackInput, "session">
): Promise<number> {
	try {
		return await takeBackAdminXp(input);
	} catch (error) {
		logEvent(
			"warn",
			{
				action: "admin_xp.take_back_failed",
				source: input.source,
				sourceId: input.sourceId,
			},
			error
		);
		return 0;
	}
}
