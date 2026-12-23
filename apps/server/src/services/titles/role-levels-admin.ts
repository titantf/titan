// Role levels in the admin portal (#1431): staff see what was counted for each
// role, and set or take away a level by hand with a reason. A hand-set level
// is a minimum: the count can still raise it and never lowers it, so taking it
// away leaves the level the player earned. Every change is in the staff log,
// the player's title follows it (./role-sync-soon.ts), and so does the game.
import { contributorLevelFor } from "@hype/contracts/contributor-levels";
import { donorLevelFor } from "@hype/contracts/donor-levels";
import { DomainError } from "@hype/contracts/errors";
import {
	LEVEL_ROLES,
	type LevelRole,
	ROLE_LEVELS,
	roleLevelName,
	roleLevelOf,
} from "@hype/contracts/role-levels";
import type { AdminRoleLevels } from "@hype/contracts/role-levels-admin";
import { AccountModel, mongoose, RoleLevelModel, UserModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { donorTotals } from "./donor-level-titles";
import { refreshGameTitles } from "./game-tag";
import { countedLevels } from "./role-levels";
import { syncRoleTitlesSoon } from "./role-sync-soon";

type ObjectId = mongoose.Types.ObjectId;

/** Who is being changed: `label` names them in the staff log. */
export interface LevelTarget {
	id: string;
	label: string;
	steamId?: string;
}

interface LevelRow {
	level: number;
	reason: string;
	role: LevelRole;
	setAt: Date;
	setBy: ObjectId;
}

async function countedFor(id: ObjectId): Promise<Record<LevelRole, number>> {
	const key = String(id);
	const [github, totals, counted] = await Promise.all([
		AccountModel.findOne(
			{ providerId: "github", userId: id },
			{ githubCompletedIssues: 1, githubMergedPrs: 1 }
		).lean<{
			githubCompletedIssues?: number;
			githubMergedPrs?: number;
		} | null>(),
		donorTotals([id]),
		countedLevels([id]),
	]);
	return {
		contributor:
			contributorLevelFor({
				completedIssues: github?.githubCompletedIssues,
				mergedPrs: github?.githubMergedPrs,
			})?.level ?? 0,
		donor: donorLevelFor(totals.get(key))?.level ?? 0,
		hero: counted.hero.get(key) ?? 0,
		twitch: counted.twitch.get(key) ?? 0,
		youtube: counted.youtube.get(key) ?? 0,
	};
}

/** Every role with levels, as the admin player page shows it. */
export async function adminRoleLevelsOf(
	userId: string
): Promise<AdminRoleLevels> {
	const id = new mongoose.Types.ObjectId(userId);
	const [counted, rows] = await Promise.all([
		countedFor(id),
		RoleLevelModel.find({ userId: id }).lean<LevelRow[]>(),
	]);
	const staff = await UserModel.find(
		{ _id: { $in: rows.map((row) => row.setBy) } },
		{ name: 1 }
	).lean<{ _id: ObjectId; name?: string }[]>();
	const names = new Map(staff.map((user) => [String(user._id), user.name]));
	return {
		roles: LEVEL_ROLES.map((role) => {
			const row = rows.find((r) => r.role === role);
			const setBy = String(row?.setBy);
			return {
				byHand: row
					? {
							level: row.level,
							reason: row.reason,
							setAt: row.setAt.toISOString(),
							setBy: { id: setBy, name: names.get(setBy) || "Unknown" },
						}
					: null,
				counted: counted[role],
				level: roleLevelOf(counted[role], row?.level),
				role,
			};
		}),
	};
}

/** Set the least level a player has in a role. */
export async function setRoleLevel(input: {
	by: StaffActor;
	level: number;
	reason: string;
	role: LevelRole;
	target: LevelTarget;
}): Promise<void> {
	const { by, level, reason, role, target } = input;
	await withTransaction(async (session) => {
		const before = await RoleLevelModel.findOneAndUpdate(
			{ role, userId: new mongoose.Types.ObjectId(target.id) },
			{
				$set: {
					level,
					reason,
					setAt: new Date(),
					setBy: new mongoose.Types.ObjectId(by.id),
				},
			},
			{ returnDocument: "before", session, upsert: true }
		).lean<LevelRow | null>();
		const was = before ? ` (was ${before.level})` : "";
		await logStaffAction(
			by,
			`set the ${ROLE_LEVELS[role].label} level of ${target.label} to ${level}, ${roleLevelName(role, level)}${was} (${reason})`,
			{ session }
		);
		syncRoleTitlesSoon(target.id, session);
	});
	await refreshGameTitles([target.steamId]);
}

/** Take the hand-set level away; what the player earned stays. */
export async function clearRoleLevel(input: {
	by: StaffActor;
	reason: string;
	role: LevelRole;
	target: LevelTarget;
}): Promise<void> {
	const { by, reason, role, target } = input;
	const { label } = ROLE_LEVELS[role];
	await withTransaction(async (session) => {
		const before = await RoleLevelModel.findOneAndDelete(
			{ role, userId: new mongoose.Types.ObjectId(target.id) },
			{ session }
		).lean<LevelRow | null>();
		if (!before) {
			throw new DomainError(
				404,
				"ROLE_LEVEL_NOT_SET",
				`Staff did not set a ${label} level for this player.`
			);
		}
		await logStaffAction(
			by,
			`took away the ${label} level of ${target.label} (was ${before.level}, ${roleLevelName(role, before.level)}) (${reason})`,
			{ session }
		);
		syncRoleTitlesSoon(target.id, session);
	});
	await refreshGameTitles([target.steamId]);
}
